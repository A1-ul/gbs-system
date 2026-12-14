'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const prisma = require('../../core/database/prisma.client');
const { getCachedReadOnlyStore, isTenantLockedOut, isPermanentlyDeleted } = require('../../core/database/persistentStore');
const { SUPPORTED_GBS_PRODUCTS } = require('../../rcce');

const DATA_DIR = path.resolve(__dirname, '../../../data');
const PRODUCT_ACCOUNTS_FILE = path.join(DATA_DIR, 'login_background_product_accounts.json');

const PRODUCT_CATALOG = new Map(
  SUPPORTED_GBS_PRODUCTS.map((p) => [
    p.id,
    {
      id: p.id,
      name: p.name,
      adapterType: p.id === 'GBS_SCHOOL' ? 'SHARED_CORE' : 'ISOLATED_PRODUCT_ADAPTER'
    }
  ])
);

const CUSTOM_PRODUCT_ADAPTERS = new Map();
// Primary O(1) structures for 10,000+ account scale
const REGISTERED_EXTERNAL_ACCOUNTS = new Map(); // `${pid}::${tid}` -> Map<ownerAccountKey, record>
const EXT_BY_OWNER = new Map(); // ownerAccountKey -> record
const EXT_IDENTIFIER_INDEX = new Map(); // `${pid}::${cleanIdentifier}` -> Set<ownerAccountKey>
const EXT_TENANT_CODE_INDEX = new Map(); // `${pid}::${TENANT_CODE}` -> number (tenantId)
let diskHydrated = false;

function normalizeProductId(rawProductId = 'GBS_SCHOOL') {
  const clean = String(rawProductId || 'GBS_SCHOOL').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (PRODUCT_CATALOG.has(clean)) return clean;
  if (clean.includes('HOSPITAL') || clean.includes('HEALTH') || clean.includes('CLINIC_SYSTEM')) return 'GBS_HOSPITAL';
  if (clean.includes('POLICE') || clean.includes('SECURITY_FORCE')) return 'GBS_POLICE';
  if (clean.includes('EXAM')) return 'GBS_EXAM';
  if (clean.includes('NETWORK')) return 'GBS_NETWORK_SECURITY';
  if (clean.includes('REAL_ESTATE') || clean.includes('ESTATE') || clean.includes('PROPERTY')) return 'GBS_REAL_ESTATE';
  if (clean.includes('COMPANY') || clean.includes('ENTERPRISE')) return 'GBS_COMPANY';
  return 'GBS_SCHOOL';
}

function registerProductAdapter(productId, adapterFn) {
  const pid = normalizeProductId(productId);
  if (typeof adapterFn !== 'function') {
    throw new Error('Product adapter must be a function.');
  }
  CUSTOM_PRODUCT_ADAPTERS.set(pid, adapterFn);
}

function buildOwnerAccountKey({ productId = 'GBS_SCHOOL', tenantId = 1, userId = null, email = null, username = null }) {
  const pid = normalizeProductId(productId);
  const tid = parseInt(tenantId, 10) || 1;
  const normEmail = String(email || '').trim().toLowerCase();
  if (normEmail) return `${pid}::${tid}::email:${normEmail}`;
  if (userId !== null && userId !== undefined && String(userId).trim() !== '') {
    return `${pid}::${tid}::uid:${String(userId).trim().toLowerCase()}`;
  }
  const normUser = String(username || '').trim().toLowerCase();
  return `${pid}::${tid}::user:${normUser || 'anonymous'}`;
}

function unindexExternalRecord(prev) {
  if (!prev || !prev.ownerAccountKey) return;
  const pid = normalizeProductId(prev.productId);
  const idents = [prev.email, prev.username, prev.staffId, String(prev.accountId || '').toLowerCase()].filter(Boolean);
  for (const idVal of idents) {
    const k = `${pid}::${idVal}`;
    const set = EXT_IDENTIFIER_INDEX.get(k);
    if (set) {
      set.delete(prev.ownerAccountKey);
      if (set.size === 0) EXT_IDENTIFIER_INDEX.delete(k);
    }
  }
}

function indexExternalRecord(record) {
  const pid = normalizeProductId(record.productId);
  const prev = EXT_BY_OWNER.get(record.ownerAccountKey);
  if (prev) unindexExternalRecord(prev);

  EXT_BY_OWNER.set(record.ownerAccountKey, record);
  if (record.tenantCode) {
    EXT_TENANT_CODE_INDEX.set(`${pid}::${String(record.tenantCode).toUpperCase()}`, Number(record.tenantId));
  }
  const idents = [record.email, record.username, record.staffId, String(record.accountId || '').toLowerCase()].filter(Boolean);
  for (const idVal of idents) {
    const k = `${pid}::${idVal}`;
    let set = EXT_IDENTIFIER_INDEX.get(k);
    if (!set) {
      set = new Set();
      EXT_IDENTIFIER_INDEX.set(k, set);
    }
    set.add(record.ownerAccountKey);
  }
}

function hydrateExternalAccountsFromDisk(force = false) {
  if (diskHydrated && !force) return;
  diskHydrated = true;
  try {
    if (!fs.existsSync(PRODUCT_ACCOUNTS_FILE)) return;
    const parsed = JSON.parse(fs.readFileSync(PRODUCT_ACCOUNTS_FILE, 'utf8'));
    const list = Array.isArray(parsed?.accounts) ? parsed.accounts : [];
    for (const acc of list) {
      if (!acc?.productId || !acc?.ownerAccountKey) continue;
      const pid = normalizeProductId(acc.productId);
      const tid = parseInt(acc.tenantId, 10) || 1;
      const bucketKey = `${pid}::${tid}`;
      if (!REGISTERED_EXTERNAL_ACCOUNTS.has(bucketKey)) {
        REGISTERED_EXTERNAL_ACCOUNTS.set(bucketKey, new Map());
      }
      REGISTERED_EXTERNAL_ACCOUNTS.get(bucketKey).set(acc.ownerAccountKey, acc);
      indexExternalRecord(acc);
    }
  } catch { }
}

function flushExternalAccountsToDisk() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const allAccounts = Array.from(EXT_BY_OWNER.values());
    const payloadStr = JSON.stringify({ updatedAt: new Date().toISOString(), accounts: allAccounts });
    const tmpFile = `${PRODUCT_ACCOUNTS_FILE}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(tmpFile, payloadStr, 'utf8');
      fs.renameSync(tmpFile, PRODUCT_ACCOUNTS_FILE);
    } catch {
      try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch { }
      fs.writeFileSync(PRODUCT_ACCOUNTS_FILE, payloadStr, 'utf8');
    }
  } catch { }
}

function clearAdapterMemoryCache() {
  REGISTERED_EXTERNAL_ACCOUNTS.clear();
  EXT_BY_OWNER.clear();
  EXT_IDENTIFIER_INDEX.clear();
  EXT_TENANT_CODE_INDEX.clear();
  diskHydrated = false;
}

async function upsertProductAdapterAccountPersistent(input = {}, options = {}) {
  const rec = upsertProductAdapterAccount(input, { skipDiskFlush: Boolean(options.skipDiskFlush) });
  try {
    const online = typeof prisma.isPostgresOnline === 'function' ? await prisma.isPostgresOnline() : false;
    if (online) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO product_external_accounts
          ("id", "productId", "tenantId", "tenantCode", "accountId", "ownerAccountKey", "email", "username", "staffId", "role", "isActive", "isLocked", "personalisedLoginBackgroundEnabled", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), NOW())
         ON CONFLICT ("ownerAccountKey")
         DO UPDATE SET
           "tenantCode" = EXCLUDED."tenantCode",
           "accountId" = EXCLUDED."accountId",
           "email" = EXCLUDED."email",
           "username" = EXCLUDED."username",
           "staffId" = EXCLUDED."staffId",
           "role" = EXCLUDED."role",
           "isActive" = EXCLUDED."isActive",
           "isLocked" = EXCLUDED."isLocked",
           "personalisedLoginBackgroundEnabled" = EXCLUDED."personalisedLoginBackgroundEnabled",
           "updatedAt" = NOW()`,
        rec.id,
        rec.productId,
        rec.tenantId,
        rec.tenantCode,
        rec.accountId,
        rec.ownerAccountKey,
        rec.email,
        rec.username,
        rec.staffId,
        rec.role,
        rec.isActive,
        rec.isLocked,
        rec.personalisedLoginBackgroundEnabled
      ).catch(() => { });
    }
  } catch { }
  return rec;
}

function upsertProductAdapterAccount(
  {
    productId = 'GBS_HOSPITAL',
    tenantId = 1,
    tenantCode = '',
    accountId,
    email = '',
    username = '',
    staffId = '',
    role = 'STAFF',
    isActive = true,
    isLocked = false,
    personalisedLoginBackgroundEnabled = true
  },
  options = {}
) {
  hydrateExternalAccountsFromDisk();
  const pid = normalizeProductId(productId);
  const tid = parseInt(tenantId, 10) || 1;
  const cleanAccountId = String(accountId || email || username || staffId || '').trim();
  if (!cleanAccountId) {
    throw new Error('accountId is required to register a product account.');
  }
  const bucketKey = `${pid}::${tid}`;
  if (!REGISTERED_EXTERNAL_ACCOUNTS.has(bucketKey)) {
    REGISTERED_EXTERNAL_ACCOUNTS.set(bucketKey, new Map());
  }
  const bucket = REGISTERED_EXTERNAL_ACCOUNTS.get(bucketKey);
  const ownerAccountKey = buildOwnerAccountKey({
    productId: pid,
    tenantId: tid,
    userId: cleanAccountId,
    email,
    username
  });
  const existing = bucket.get(ownerAccountKey);
  const record = {
    id: existing?.id || `pea_${crypto.randomBytes(10).toString('hex')}`,
    productId: pid,
    tenantId: tid,
    tenantCode: String(tenantCode || `${pid}-${tid}`).trim().toUpperCase(),
    accountId: cleanAccountId,
    ownerAccountKey,
    email: email ? String(email).trim().toLowerCase() : null,
    username: username ? String(username).trim().toLowerCase() : null,
    staffId: staffId ? String(staffId).trim().toLowerCase() : null,
    role: String(role || 'STAFF').trim().toUpperCase(),
    isActive: isActive !== false,
    isLocked: Boolean(isLocked),
    personalisedLoginBackgroundEnabled: personalisedLoginBackgroundEnabled !== false,
    updatedAt: new Date().toISOString()
  };
  bucket.set(ownerAccountKey, record);
  indexExternalRecord(record);
  if (!options.skipDiskFlush) {
    flushExternalAccountsToDisk();
  }
  return record;
}

function parseNumericTenant(val) {
  if (val === undefined || val === null || val === '') return null;
  if (val === 'tnt_master_default') return 1;
  const n = parseInt(String(val).trim(), 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const BUILTIN_PREVIEW_DIRECTORY = [
  { id: 'usr_developer_master', tenantId: 1, tenantCode: 'GBS-MAIN', email: 'gabosei48@gmail.com', username: 'developer', role: 'DEVELOPER' },
  { id: 'usr_admin_master', tenantId: 1, tenantCode: 'GBS-MAIN', email: 'admin@gbs.com', username: 'superadmin', role: 'ADMIN' },
  { id: 'usr_teacher_master', tenantId: 1, tenantCode: 'GBS-MAIN', email: 'teacher@gbs.com', username: 'teacher1', role: 'TEACHER' },
  { id: 'usr_student_master', tenantId: 1, tenantCode: 'GBS-MAIN', email: 'student@gbs.com', username: 'student1', role: 'STUDENT' },
  { id: 'usr_parent_master', tenantId: 1, tenantCode: 'GBS-MAIN', email: 'parent@gbs.com', username: 'parent1', role: 'PARENT' },
  { id: 'usr_accountant_master', tenantId: 1, tenantCode: 'GBS-MAIN', email: 'accountant@gbs.com', username: 'finance1', role: 'ACCOUNTANT' },
  { id: 'usr_accountant_alt', tenantId: 1, tenantCode: 'GBS-MAIN', email: 'finance@gbs.com', username: 'accountant1', role: 'ACCOUNTANT' },
  { id: 'usr_staff_master', tenantId: 1, tenantCode: 'GBS-MAIN', email: 'staff@gbs.com', username: 'staff1', role: 'STAFF' },
  { id: 'usr_hr_master', tenantId: 1, tenantCode: 'GBS-MAIN', email: 'hr@gbs.com', username: 'hr1', role: 'HR' },
  { id: 'usr_alumni_master', tenantId: 1, tenantCode: 'GBS-MAIN', email: 'alumni@gbs.com', username: 'alumni1', role: 'ALUMNI' },
  { id: 'usr_secretary_master', tenantId: 1, tenantCode: 'GBS-MAIN', email: 'secretary@gbs.com', username: 'secretary1', role: 'SECRETARY' },
  { id: 'usr_clinic_doctor_master', tenantId: 1, tenantCode: 'GBS-MAIN', email: 'doctor@gbs.com', username: 'doctor1', role: 'CLINIC_DOCTOR' },
  { id: 'usr_clinic_nurse_master', tenantId: 1, tenantCode: 'GBS-MAIN', email: 'nurse@gbs.com', username: 'nurse1', role: 'CLINIC_NURSE' }
];

// O(1) Built-in identifier lookup map
const BUILTIN_BY_IDENTIFIER = new Map();
for (const b of BUILTIN_PREVIEW_DIRECTORY) {
  BUILTIN_BY_IDENTIFIER.set(b.email.toLowerCase(), b);
  BUILTIN_BY_IDENTIFIER.set(b.username.toLowerCase(), b);
}

async function resolveExplicitTenantContext({ productId = 'GBS_SCHOOL', tenantId = null, tenantCode = null }) {
  hydrateExternalAccountsFromDisk();
  const pid = normalizeProductId(productId);
  const numTid = parseNumericTenant(tenantId);
  const cleanCode = tenantCode ? String(tenantCode).trim().toUpperCase() : '';
  if (numTid) return numTid;
  if (!cleanCode) return null;

  // O(1) adapter tenantCode cache hit
  const indexedTid = EXT_TENANT_CODE_INDEX.get(`${pid}::${cleanCode}`);
  if (indexedTid) return indexedTid;

  if (pid === 'GBS_SCHOOL') {
    if (cleanCode === 'GBS-MAIN' || cleanCode === 'GBS-ACCRA-01') return 1;
    const store = getCachedReadOnlyStore();
    const inst = (store.institutions || []).find(
      (i) => String(i.tenantCode || i.code || '').trim().toUpperCase() === cleanCode
    );
    if (inst) return parseNumericTenant(inst.tenantId || inst.id);

    try {
      const dbTenant = await prisma.tenant.findFirst({ where: { code: cleanCode } }).catch(() => null);
      if (dbTenant?.id) return dbTenant.id;
    } catch { }
  }

  try {
    const online = typeof prisma.isPostgresOnline === 'function' ? await prisma.isPostgresOnline() : false;
    if (online) {
      const rows = await prisma.$queryRawUnsafe(
        'SELECT "tenantId" FROM product_external_accounts WHERE "productId" = $1 AND "tenantCode" = $2 LIMIT 1',
        pid,
        cleanCode
      ).catch(() => []);
      if (Array.isArray(rows) && rows[0]?.tenantId) {
        const resolved = Number(rows[0].tenantId);
        EXT_TENANT_CODE_INDEX.set(`${pid}::${cleanCode}`, resolved);
        return resolved;
      }
    }
  } catch { }

  return null;
}

/**
 * O(1) in-memory secondary index lookup + bounded PostgreSQL functional-index fallback.
 */
async function queryExternalAccounts({ productId, cleanId, explicitTenantId = null }) {
  hydrateExternalAccountsFromDisk();
  const pid = normalizeProductId(productId);
  const foundMap = new Map();

  // O(1) hash lookup instead of O(N) full scan across 10,000+ accounts
  const ownerKeys = EXT_IDENTIFIER_INDEX.get(`${pid}::${cleanId}`);
  if (ownerKeys && ownerKeys.size > 0) {
    for (const ok of ownerKeys) {
      const acc = EXT_BY_OWNER.get(ok);
      if (!acc || !acc.isActive || acc.isLocked) continue;
      if (explicitTenantId && Number(acc.tenantId) !== Number(explicitTenantId)) continue;
      foundMap.set(acc.ownerAccountKey, acc);
    }
  }

  // Only hit PostgreSQL when in-memory O(1) index had zero hits (e.g., synced on another worker node)
  if (foundMap.size === 0) {
    try {
      const online = typeof prisma.isPostgresOnline === 'function' ? await prisma.isPostgresOnline() : false;
      if (online) {
        const rows = await prisma.$queryRawUnsafe(
          `SELECT "id", "productId", "tenantId", "tenantCode", "accountId", "ownerAccountKey", "email", "username", "staffId", "role", "isActive", "isLocked", "personalisedLoginBackgroundEnabled"
           FROM product_external_accounts
           WHERE "productId" = $1
             AND "isActive" = true
             AND "isLocked" = false
             ${explicitTenantId ? 'AND "tenantId" = $3' : ''}
             AND (
               LOWER(COALESCE("email", '')) = $2
               OR LOWER(COALESCE("username", '')) = $2
               OR LOWER(COALESCE("staffId", '')) = $2
               OR LOWER("accountId") = $2
             )
           LIMIT 10`,
          ...(explicitTenantId ? [pid, cleanId, explicitTenantId] : [pid, cleanId])
        ).catch(() => []);
        for (const r of (Array.isArray(rows) ? rows : [])) {
          if (!foundMap.has(r.ownerAccountKey)) {
            foundMap.set(r.ownerAccountKey, r);
            indexExternalRecord(r);
          }
        }
      }
    } catch { }
  }

  return Array.from(foundMap.values());
}

async function resolveSchoolAccount({ identifier, explicitTenantId = null }) {
  const cleanId = String(identifier || '').trim().toLowerCase();
  if (!cleanId) return { status: 'NOT_FOUND' };

  const store = getCachedReadOnlyStore();
  const candidates = [];
  const seenKeys = new Set();

  const pushCandidate = (cand) => {
    if (!cand) return;
    const tid = parseNumericTenant(cand.tenantId) || 1;
    const ownerKey = cand.ownerAccountKey || buildOwnerAccountKey({
      productId: 'GBS_SCHOOL',
      tenantId: tid,
      userId: cand.userId ?? cand.id,
      email: cand.email,
      username: cand.username
    });
    if (seenKeys.has(ownerKey)) return;
    seenKeys.add(ownerKey);
    candidates.push({ ...cand, tenantId: tid, ownerAccountKey: ownerKey });
  };

  // 1. O(1) adapter-registered school accounts first
  const extSchool = await queryExternalAccounts({ productId: 'GBS_SCHOOL', cleanId, explicitTenantId });
  for (const acc of extSchool) {
    pushCandidate({
      productId: 'GBS_SCHOOL',
      tenantId: acc.tenantId,
      userId: acc.accountId,
      ownerAccountKey: acc.ownerAccountKey,
      email: acc.email,
      username: acc.username,
      role: acc.role,
      personalisedPref: acc.personalisedLoginBackgroundEnabled !== false
    });
  }

  // 2. Dynamic institutions & registered users
  const institutions = Array.isArray(store.institutions) ? store.institutions : [];
  const registeredUsers = Array.isArray(store.registeredUsers) ? store.registeredUsers : [];

  for (const dynUser of registeredUsers) {
    const uEmail = String(dynUser.email || '').trim().toLowerCase();
    const uUser = String(dynUser.username || '').trim().toLowerCase();
    const uStaffId = String(dynUser.staffId || dynUser.employeeId || '').trim().toLowerCase();
    const uStudentId = String(dynUser.admissionNumber || dynUser.studentId || '').trim().toLowerCase();
    if (uEmail !== cleanId && uUser !== cleanId && uStaffId !== cleanId && uStudentId !== cleanId) continue;

    const uTid = parseNumericTenant(dynUser.tenantId || dynUser.tenant?.id) || 1;
    if (explicitTenantId && uTid !== explicitTenantId) continue;

    const isDeleted =
      dynUser.isDeleted ||
      isPermanentlyDeleted(`User:${dynUser.id}`) ||
      isPermanentlyDeleted(dynUser.email) ||
      isTenantLockedOut({ id: uTid, code: dynUser.tenantCode, email: dynUser.email });
    if (isDeleted || dynUser.isActive === false || dynUser.isApproved === false) continue;

    pushCandidate({
      productId: 'GBS_SCHOOL',
      tenantId: uTid,
      userId: dynUser.id,
      email: uEmail,
      username: uUser,
      role: dynUser.role || 'STAFF',
      isApproved: true,
      personalisedPref: dynUser.personalisedLoginBackgroundEnabled !== false
    });
  }

  for (const inst of institutions) {
    const aEmail = String(inst.adminEmail || inst.officialEmail || '').trim().toLowerCase();
    const aUser = aEmail ? aEmail.split('@')[0] : '';
    const iCode = String(inst.tenantCode || '').trim().toLowerCase();
    if (aEmail !== cleanId && aUser !== cleanId && iCode !== cleanId) continue;

    const iTid = parseNumericTenant(inst.tenantId || inst.id) || 1;
    if (explicitTenantId && iTid !== explicitTenantId) continue;

    const st = String(inst.status || '').toUpperCase();
    if (inst.isDeleted || st === 'DELETED' || st === 'SUSPENDED' || inst.isApproved === false) continue;

    pushCandidate({
      productId: 'GBS_SCHOOL',
      tenantId: iTid,
      userId: `usr_hm_${inst.id}`,
      email: aEmail,
      username: aUser,
      role: 'ADMIN',
      isApproved: true,
      personalisedPref: true
    });
  }

  // 3. O(1) built-in directory lookup
  const builtinHit = BUILTIN_BY_IDENTIFIER.get(cleanId);
  if (builtinHit && (!explicitTenantId || builtinHit.tenantId === explicitTenantId)) {
    const isDev = builtinHit.role === 'DEVELOPER';
    if (isDev || (!isPermanentlyDeleted(builtinHit.email) && !isPermanentlyDeleted(`User:${builtinHit.id}`))) {
      pushCandidate({
        productId: 'GBS_SCHOOL',
        tenantId: builtinHit.tenantId,
        userId: builtinHit.id,
        email: builtinHit.email.toLowerCase(),
        username: builtinHit.username.toLowerCase(),
        role: builtinHit.role,
        isApproved: true,
        personalisedPref: true
      });
    }
  }

  // 4. PostgreSQL functional-indexed query (skip redundant DB hit when full email already uniquely matched in O(1) index)
  if (candidates.length === 0 || (!explicitTenantId && !cleanId.includes('@'))) {
    try {
      const pgOnline = typeof prisma.isPostgresOnline === 'function' ? await prisma.isPostgresOnline() : false;
      if (pgOnline) {
        const dbUsers = await prisma.$queryRawUnsafe(
          `SELECT
             u.id,
             u."tenantId",
             LOWER(u.email) AS email,
             LOWER(COALESCE(u.username, '')) AS username,
             u.role,
             u."personalisedLoginBackgroundEnabled" AS upref,
             t.status AS "tenantStatus",
             t."isDeleted" AS "tenantIsDeleted",
             t."allowPersonalisedLoginBackgrounds" AS tpref
           FROM users u
           INNER JOIN tenants t ON t.id = u."tenantId"
           LEFT JOIN user_registration_profiles p ON p."userId" = u.id
           WHERE u."isDeleted" = false
             AND u."isActive" = true
             AND u."isLocked" = false
             ${explicitTenantId ? 'AND u."tenantId" = $2' : ''}
             AND (
               LOWER(u.email) = $1
               OR LOWER(COALESCE(u.username, '')) = $1
               OR LOWER(COALESCE(p."employeeId", '')) = $1
               OR LOWER(COALESCE(p."linkedStudentId", '')) = $1
             )
           LIMIT 10`,
          ...(explicitTenantId ? [cleanId, explicitTenantId] : [cleanId])
        ).catch(() => []);

        for (const dbUser of (Array.isArray(dbUsers) ? dbUsers : [])) {
          if (dbUser.tenantIsDeleted || dbUser.tenantStatus === 'SUSPENDED') continue;
          if (isPermanentlyDeleted(`User:${dbUser.id}`) || isPermanentlyDeleted(dbUser.email)) continue;
          pushCandidate({
            productId: 'GBS_SCHOOL',
            tenantId: dbUser.tenantId,
            userId: dbUser.id,
            email: String(dbUser.email || '').toLowerCase(),
            username: String(dbUser.username || '').toLowerCase(),
            role: dbUser.role,
            personalisedPref: dbUser.upref !== false,
            tenantPolicyPref: dbUser.tpref !== false
          });
        }
      }
    } catch { }
  }

  if (candidates.length === 0) return { status: 'NOT_FOUND' };

  const distinctTenants = new Set(candidates.map((c) => Number(c.tenantId)));
  if (distinctTenants.size > 1 && !explicitTenantId) {
    return { status: 'AMBIGUOUS_TENANT', candidateCount: candidates.length };
  }

  return { status: 'RESOLVED', account: candidates[0] };
}

async function resolveProductAccount({ productId = 'GBS_SCHOOL', identifier, tenantId = null, tenantCode = null }) {
  const pid = normalizeProductId(productId);
  const explicitTenantId = await resolveExplicitTenantContext({ productId: pid, tenantId, tenantCode });

  if (CUSTOM_PRODUCT_ADAPTERS.has(pid)) {
    const customResult = await CUSTOM_PRODUCT_ADAPTERS.get(pid)({ productId: pid, identifier, explicitTenantId, tenantCode });
    if (customResult) return customResult;
  }

  if (pid === 'GBS_SCHOOL') {
    return resolveSchoolAccount({ identifier, explicitTenantId });
  }

  const cleanId = String(identifier || '').trim().toLowerCase();
  if (!cleanId) return { status: 'NOT_FOUND' };

  const matches = await queryExternalAccounts({ productId: pid, cleanId, explicitTenantId });
  if (matches.length === 0) return { status: 'NOT_FOUND' };

  const distinctTenants = new Set(matches.map((m) => Number(m.tenantId)));
  if (distinctTenants.size > 1 && !explicitTenantId) {
    return { status: 'AMBIGUOUS_TENANT', candidateCount: matches.length };
  }

  const acc = matches[0];
  return {
    status: 'RESOLVED',
    account: {
      productId: pid,
      tenantId: Number(acc.tenantId),
      userId: acc.accountId,
      ownerAccountKey: acc.ownerAccountKey,
      email: acc.email,
      username: acc.username,
      role: acc.role,
      personalisedPref: acc.personalisedLoginBackgroundEnabled !== false
    }
  };
}

function listRegisteredProductsSummary() {
  hydrateExternalAccountsFromDisk();
  const counts = {};
  const tenantSets = {};
  for (const p of PRODUCT_CATALOG.keys()) {
    counts[p] = 0;
    tenantSets[p] = new Set();
  }
  for (const [key, bucket] of REGISTERED_EXTERNAL_ACCOUNTS.entries()) {
    const [pid, tid] = key.split('::');
    if (counts[pid] !== undefined) {
      counts[pid] += bucket.size;
      if (bucket.size > 0) tenantSets[pid].add(tid);
    }
  }
  return Array.from(PRODUCT_CATALOG.values()).map((p) => ({
    ...p,
    adapterRegisteredAccounts: counts[p.id] || 0,
    adapterActiveTenants: tenantSets[p.id] ? tenantSets[p.id].size : 0
  }));
}

module.exports = {
  PRODUCT_ACCOUNTS_FILE,
  PRODUCT_CATALOG,
  normalizeProductId,
  registerProductAdapter,
  upsertProductAdapterAccount,
  upsertProductAdapterAccountPersistent,
  flushExternalAccountsToDisk,
  clearAdapterMemoryCache,
  buildOwnerAccountKey,
  resolveExplicitTenantContext,
  resolveProductAccount,
  listRegisteredProductsSummary
};

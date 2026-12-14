'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const prisma = require('../../core/database/prisma.client');
const envConfig = require('../../core/config/env.config');
const { getCachedReadOnlyStore, writePersistentStore } = require('../../core/database/persistentStore');
const { auditTracker } = require('../../rcce/auditTracker');
const { validateAndDecodeProfileImage } = require('./imageValidation.util');
const {
  PRODUCT_CATALOG,
  normalizeProductId,
  buildOwnerAccountKey,
  resolveProductAccount
} = require('./productAdapters');

const DATA_DIR = path.resolve(__dirname, '../../../data');
const PROFILE_IMAGES_DIR = path.join(DATA_DIR, 'profile_images');
const INDEX_FILE = path.join(DATA_DIR, 'login_background_index.json');
const MEDIA_TOKEN_TTL_MS = 15 * 60 * 1000; // 15-minute signed media access window

// Byte-budgeted & count-bounded true-LRU HD buffer cache (max 48 MB / 128 buffers)
const HD_BUFFER_LRU = new Map();
const MAX_LRU_ENTRIES = 128;
const MAX_LRU_BYTES = 48 * 1024 * 1024;
let lruCurrentBytes = 0;

// In-memory index cache (zero per-request disk reads on cache hit; stat-checked at most every 2s)
let _indexCache = null;
let _indexMtimeMs = -1;
let _indexSize = -1;
let _indexLastCheckedAt = 0;
const INDEX_STAT_RECHECK_MS = 2000;

// Short-TTL tenant policy cache (5s TTL, invalidated immediately on policy write)
const TENANT_POLICY_CACHE = new Map();
const TENANT_POLICY_TTL_MS = 5000;

// Short-TTL negative-lookup cache for confirmed no-photo accounts (prevents DB pool saturation under burst)
const NO_PHOTO_NEGATIVE_CACHE = new Map();
const NO_PHOTO_NEGATIVE_TTL_MS = 5000;
const MAX_NEGATIVE_CACHE_ENTRIES = 5000;

// Single-flight deduplication for concurrent media reads of the same image version
const IN_FLIGHT_MEDIA_LOADS = new Map();

const SERVICE_METRICS = {
  totalResolutions: 0,
  personalisedHits: 0,
  standardFallbacks: 0,
  mediaServed: 0,
  lruHits: 0,
  lruMisses: 0,
  singleFlightCoalesced: 0,
  storageErrors: 0,
  securityBlocks: 0,
  latencySamplesMs: []
};

function recordLatency(ms) {
  SERVICE_METRICS.latencySamplesMs.push(ms);
  if (SERVICE_METRICS.latencySamplesMs.length > 500) {
    SERVICE_METRICS.latencySamplesMs.shift();
  }
}

function getSignedMediaSecret() {
  return String(process.env.LOGIN_BG_MEDIA_SECRET || envConfig.jwt.secret || 'GBS_LOGIN_BG_SECRET_2026');
}

function ensureStorageDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(PROFILE_IMAGES_DIR)) fs.mkdirSync(PROFILE_IMAGES_DIR, { recursive: true });
}

function sanitizeSegment(seg, fallback = 'default') {
  const clean = String(seg || '').replace(/[^A-Za-z0-9_-]/g, '_').replace(/_{2,}/g, '_').slice(0, 64);
  return clean || fallback;
}

function safeResolveStoragePath(relPath) {
  const target = path.resolve(PROFILE_IMAGES_DIR, relPath);
  const rootWithSep = PROFILE_IMAGES_DIR.endsWith(path.sep) ? PROFILE_IMAGES_DIR : PROFILE_IMAGES_DIR + path.sep;
  if (!target.startsWith(rootWithSep)) {
    throw new Error('PATH_TRAVERSAL_BLOCKED');
  }
  return target;
}

function defaultIndexShape(parsed = {}) {
  return {
    globalEnabled: parsed?.globalEnabled !== false,
    tenantPolicies: parsed?.tenantPolicies && typeof parsed.tenantPolicies === 'object' ? parsed.tenantPolicies : {},
    userPreferences: parsed?.userPreferences && typeof parsed.userPreferences === 'object' ? parsed.userPreferences : {},
    imagesByOwner: parsed?.imagesByOwner && typeof parsed.imagesByOwner === 'object' ? parsed.imagesByOwner : {},
    imagesById: parsed?.imagesById && typeof parsed.imagesById === 'object' ? parsed.imagesById : {}
  };
}

function readIndexFile() {
  const now = Date.now();
  if (_indexCache) {
    if (now - _indexLastCheckedAt < INDEX_STAT_RECHECK_MS) {
      return _indexCache;
    }
    _indexLastCheckedAt = now;
    try {
      if (fs.existsSync(INDEX_FILE)) {
        const st = fs.statSync(INDEX_FILE);
        if (st.mtimeMs === _indexMtimeMs && st.size === _indexSize) {
          return _indexCache;
        }
      } else {
        return _indexCache;
      }
    } catch {
      return _indexCache;
    }
  }

  ensureStorageDirs();
  try {
    if (fs.existsSync(INDEX_FILE)) {
      const st = fs.statSync(INDEX_FILE);
      const parsed = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
      _indexCache = defaultIndexShape(parsed);
      _indexMtimeMs = st.mtimeMs;
      _indexSize = st.size;
      _indexLastCheckedAt = now;
      return _indexCache;
    }
  } catch { }
  _indexCache = defaultIndexShape();
  _indexMtimeMs = -1;
  _indexSize = -1;
  _indexLastCheckedAt = now;
  return _indexCache;
}

function invalidateIndexCache() {
  _indexCache = null;
  _indexMtimeMs = -1;
  _indexSize = -1;
  _indexLastCheckedAt = 0;
  TENANT_POLICY_CACHE.clear();
  NO_PHOTO_NEGATIVE_CACHE.clear();
}

function clearMediaLruCache() {
  HD_BUFFER_LRU.clear();
  lruCurrentBytes = 0;
}

function writeIndexFile(updater) {
  ensureStorageDirs();
  const curr = readIndexFile();
  const next = defaultIndexShape(typeof updater === 'function' ? updater(curr) : { ...curr, ...updater });
  const tmpFile = `${INDEX_FILE}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const payloadStr = JSON.stringify(next);
  try {
    fs.writeFileSync(tmpFile, payloadStr, 'utf8');
    fs.renameSync(tmpFile, INDEX_FILE);
  } catch {
    try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch { }
    fs.writeFileSync(INDEX_FILE, payloadStr, 'utf8');
  }
  try {
    const st = fs.statSync(INDEX_FILE);
    _indexCache = next;
    _indexMtimeMs = st.mtimeMs;
    _indexSize = st.size;
    _indexLastCheckedAt = Date.now();
  } catch {
    _indexCache = next;
    _indexLastCheckedAt = Date.now();
  }
  return next;
}

function getLruBuffer(cacheKey) {
  const entry = HD_BUFFER_LRU.get(cacheKey);
  if (!entry) return null;
  // True LRU promotion: move to most-recently-used tail
  HD_BUFFER_LRU.delete(cacheKey);
  HD_BUFFER_LRU.set(cacheKey, entry);
  SERVICE_METRICS.lruHits += 1;
  return entry;
}

function setLruBuffer(cacheKey, payload) {
  const bufLen = Buffer.isBuffer(payload?.buffer) ? payload.buffer.length : 0;
  if (bufLen > MAX_LRU_BYTES / 2) return; // Don't evict half the cache for one giant file

  if (HD_BUFFER_LRU.has(cacheKey)) {
    const prev = HD_BUFFER_LRU.get(cacheKey);
    lruCurrentBytes = Math.max(0, lruCurrentBytes - (prev?.buffer?.length || 0));
    HD_BUFFER_LRU.delete(cacheKey);
  }

  while (
    HD_BUFFER_LRU.size >= MAX_LRU_ENTRIES ||
    (lruCurrentBytes + bufLen > MAX_LRU_BYTES && HD_BUFFER_LRU.size > 0)
  ) {
    const oldestKey = HD_BUFFER_LRU.keys().next().value;
    if (oldestKey === undefined) break;
    const oldVal = HD_BUFFER_LRU.get(oldestKey);
    lruCurrentBytes = Math.max(0, lruCurrentBytes - (oldVal?.buffer?.length || 0));
    HD_BUFFER_LRU.delete(oldestKey);
  }

  HD_BUFFER_LRU.set(cacheKey, payload);
  lruCurrentBytes += bufLen;
}

function deleteLruByImageId(imageId) {
  const prefix = `${imageId}:`;
  for (const [k, v] of HD_BUFFER_LRU.entries()) {
    if (String(k).startsWith(prefix)) {
      lruCurrentBytes = Math.max(0, lruCurrentBytes - (v?.buffer?.length || 0));
      HD_BUFFER_LRU.delete(k);
    }
  }
}

function signMediaToken({ imageId, productId, tenantId, ownerAccountKey, imageVersion }) {
  const ownerDigest = crypto.createHash('sha256').update(String(ownerAccountKey || '')).digest('hex').slice(0, 16);
  const payloadObj = {
    iid: String(imageId),
    pid: normalizeProductId(productId),
    tid: Number(tenantId) || 1,
    od: ownerDigest,
    v: Number(imageVersion) || 1,
    exp: Date.now() + MEDIA_TOKEN_TTL_MS
  };
  const encoded = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSignedMediaSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyMediaToken(token) {
  const raw = String(token || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSignedMediaSecret()).update(encoded).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!decoded || !decoded.iid || !decoded.exp || Date.now() > Number(decoded.exp)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function buildOwnerDescriptorFromReqUser(user = {}, productIdOverride = null) {
  const pid = normalizeProductId(productIdOverride || user.productId || 'GBS_SCHOOL');
  const tid = parseInt(user.tenantId || user.tenant?.id || 1, 10) || 1;
  const ownerAccountKey = buildOwnerAccountKey({
    productId: pid,
    tenantId: tid,
    userId: user.id,
    email: user.email,
    username: user.username
  });
  const numericUserId = Number.isInteger(Number(user.id)) && Number(user.id) > 0 ? Number(user.id) : null;
  return {
    productId: pid,
    tenantId: tid,
    ownerAccountKey,
    userId: numericUserId,
    rawUserId: user.id ? String(user.id) : null,
    email: user.email ? String(user.email).trim().toLowerCase() : null,
    role: String(user.role || 'USER').trim().toUpperCase()
  };
}

async function isTenantPolicyEnabled(productId, tenantId) {
  const pid = normalizeProductId(productId);
  const tid = parseInt(tenantId, 10) || 1;
  const idx = readIndexFile();
  if (idx.globalEnabled === false) return false;

  const policyKey = `${pid}::${tid}`;
  if (idx.tenantPolicies[policyKey] !== undefined) {
    return idx.tenantPolicies[policyKey] !== false;
  }

  const cached = TENANT_POLICY_CACHE.get(policyKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.enabled;
  }

  let enabled = true;
  if (pid === 'GBS_SCHOOL') {
    try {
      const online = typeof prisma.isPostgresOnline === 'function' ? await prisma.isPostgresOnline() : false;
      if (online) {
        const rows = await prisma.$queryRawUnsafe(
          'SELECT "allowPersonalisedLoginBackgrounds" FROM tenants WHERE id = $1 LIMIT 1',
          tid
        ).catch(() => []);
        if (Array.isArray(rows) && rows[0] && rows[0].allowPersonalisedLoginBackgrounds !== undefined) {
          enabled = rows[0].allowPersonalisedLoginBackgrounds !== false;
        }
      }
    } catch { }
  }
  TENANT_POLICY_CACHE.set(policyKey, { enabled, expiresAt: Date.now() + TENANT_POLICY_TTL_MS });
  return enabled;
}

function isUserPrefEnabledFromIndex(ownerAccountKey, fallback = true) {
  const idx = readIndexFile();
  if (idx.userPreferences[ownerAccountKey] !== undefined) {
    return idx.userPreferences[ownerAccountKey] !== false;
  }
  return fallback !== false;
}

function getLegacyIdCardPhotoRecord(tenantId, email, rawUserId) {
  try {
    const store = getCachedReadOnlyStore();
    const photoMap = store.userIdCardPhotos && typeof store.userIdCardPhotos === 'object' ? store.userIdCardPhotos : {};
    const tid = parseInt(tenantId, 10) || 1;
    const candidates = [
      email ? `${tid}_${String(email).trim().toLowerCase()}` : null,
      rawUserId ? `${tid}_${String(rawUserId).trim().toLowerCase()}` : null
    ].filter(Boolean);
    for (const k of candidates) {
      if (photoMap[k]?.photoDataUrl) return photoMap[k];
    }
  } catch { }
  return null;
}

/**
 * Retrieves stored metadata & optionally HD binary bytes for an owner account.
 * Fast-path uses O(1) cached metadata + async non-blocking disk/LRU reads to eliminate event-loop stalls.
 */
async function getImageRecordByOwner({ productId, tenantId, ownerAccountKey, includeBinary = false, email = null, rawUserId = null }) {
  const pid = normalizeProductId(productId);
  const tid = parseInt(tenantId, 10) || 1;
  const idx = readIndexFile();
  const indexedMeta = idx.imagesByOwner[ownerAccountKey] || null;

  // Fast O(1) metadata path when present in hot index
  if (indexedMeta && !includeBinary) {
    return indexedMeta;
  }

  // Fast LRU + non-blocking async disk read when binary is requested & indexed
  if (indexedMeta && includeBinary) {
    const cacheKey = `${indexedMeta.id}:${indexedMeta.imageVersion}`;
    const hit = getLruBuffer(cacheKey);
    if (hit?.buffer) {
      return { ...indexedMeta, hdImageData: hit.buffer };
    }
    if (indexedMeta.storageRef) {
      try {
        const diskPath = safeResolveStoragePath(indexedMeta.storageRef);
        const buffer = await fsp.readFile(diskPath);
        setLruBuffer(cacheKey, { buffer, mimeType: indexedMeta.mimeType, sha256: indexedMeta.sha256 });
        return { ...indexedMeta, hdImageData: buffer };
      } catch { }
    }
  }

  // Short-TTL negative cache hit prevents repeated DB queries for confirmed no-photo accounts under burst
  if (!indexedMeta) {
    const negExp = NO_PHOTO_NEGATIVE_CACHE.get(ownerAccountKey);
    if (negExp && Date.now() < negExp) {
      return null;
    }
  }

  // PostgreSQL lookup fallback (covers multi-worker or freshly restarted Render containers)
  try {
    const online = typeof prisma.isPostgresOnline === 'function' ? await prisma.isPostgresOnline() : false;
    if (online) {
      const cols = includeBinary
        ? '"id", "productId", "tenantId", "ownerAccountKey", "userId", "imageVersion", "mimeType", "width", "height", "byteSize", "sha256", "isApproved", "hdImageData", "storageRef", "updatedAt"'
        : '"id", "productId", "tenantId", "ownerAccountKey", "userId", "imageVersion", "mimeType", "width", "height", "byteSize", "sha256", "isApproved", "storageRef", "updatedAt"';
      const rows = await prisma.$queryRawUnsafe(
        `SELECT ${cols} FROM user_profile_images WHERE "productId" = $1 AND "tenantId" = $2 AND "ownerAccountKey" = $3 LIMIT 1`,
        pid,
        tid,
        ownerAccountKey
      ).catch(() => []);
      if (Array.isArray(rows) && rows[0]) {
        const r = rows[0];
        if (includeBinary && r.hdImageData) {
          const buf = Buffer.from(r.hdImageData);
          setLruBuffer(`${r.id}:${r.imageVersion}`, { buffer: buf, mimeType: r.mimeType, sha256: r.sha256 });
          return { ...r, hdImageData: buf };
        }
        if (!includeBinary) return r;
      }
    }
  } catch {
    SERVICE_METRICS.storageErrors += 1;
  }

  // Legacy ID card photo auto-bridge on first access
  if (pid === 'GBS_SCHOOL' && (email || rawUserId)) {
    const legacy = getLegacyIdCardPhotoRecord(tid, email, rawUserId);
    if (legacy?.photoDataUrl) {
      const decoded = validateAndDecodeProfileImage(legacy.photoDataUrl);
      if (decoded.valid) {
        const saved = await saveUserPhotoRecord({
          productId: pid,
          tenantId: tid,
          ownerAccountKey,
          userId: Number.isInteger(Number(rawUserId)) ? Number(rawUserId) : null,
          rawUserId,
          email,
          validatedImage: decoded,
          syncIdCard: false,
          auditAction: null
        }).catch(() => null);
        if (saved) {
          return includeBinary ? { ...saved, hdImageData: decoded.buffer } : saved;
        }
      }
    }
  }

  // Record short-TTL negative cache entry (immediately invalidated on upload)
  if (NO_PHOTO_NEGATIVE_CACHE.size >= MAX_NEGATIVE_CACHE_ENTRIES) {
    const firstKey = NO_PHOTO_NEGATIVE_CACHE.keys().next().value;
    if (firstKey !== undefined) NO_PHOTO_NEGATIVE_CACHE.delete(firstKey);
  }
  NO_PHOTO_NEGATIVE_CACHE.set(ownerAccountKey, Date.now() + NO_PHOTO_NEGATIVE_TTL_MS);
  return null;
}

/**
 * Fetches HD media by imageId + expectedVersion with byte-budgeted LRU + single-flight coalescing + async I/O.
 */
async function getImageById({ imageId, expectedVersion = null }) {
  const idx = readIndexFile();
  const indexed = idx.imagesById[imageId] || null;
  if (indexed && expectedVersion && Number(indexed.imageVersion) !== Number(expectedVersion)) {
    return null;
  }

  const cacheKey = `${imageId}:${expectedVersion || indexed?.imageVersion || 'latest'}`;
  const lruHit = getLruBuffer(cacheKey);
  if (lruHit?.buffer && indexed) {
    return { ...indexed, hdImageData: lruHit.buffer };
  }

  // Single-flight deduplication under high-concurrency burst for the same image
  if (IN_FLIGHT_MEDIA_LOADS.has(cacheKey)) {
    SERVICE_METRICS.singleFlightCoalesced += 1;
    return IN_FLIGHT_MEDIA_LOADS.get(cacheKey);
  }

  SERVICE_METRICS.lruMisses += 1;
  const loadPromise = (async () => {
    try {
      // 1. Non-blocking async disk read if indexed locally
      if (indexed?.storageRef) {
        try {
          const fullPath = safeResolveStoragePath(indexed.storageRef);
          const buffer = await fsp.readFile(fullPath);
          setLruBuffer(`${indexed.id}:${indexed.imageVersion}`, {
            buffer,
            mimeType: indexed.mimeType,
            sha256: indexed.sha256
          });
          return { ...indexed, hdImageData: buffer };
        } catch { }
      }

      // 2. PostgreSQL authoritative binary fetch (handles Render container restart seamlessly)
      const online = typeof prisma.isPostgresOnline === 'function' ? await prisma.isPostgresOnline() : false;
      if (online) {
        const rows = await prisma.$queryRawUnsafe(
          'SELECT "id", "productId", "tenantId", "ownerAccountKey", "userId", "imageVersion", "mimeType", "width", "height", "byteSize", "sha256", "isApproved", "hdImageData", "storageRef", "updatedAt" FROM user_profile_images WHERE "id" = $1 LIMIT 1',
          String(imageId)
        ).catch(() => []);
        if (Array.isArray(rows) && rows[0]) {
          const row = rows[0];
          if (expectedVersion && Number(row.imageVersion) !== Number(expectedVersion)) {
            return null;
          }
          let buf = row.hdImageData ? Buffer.from(row.hdImageData) : null;
          if (!buf && row.storageRef) {
            try {
              const p = safeResolveStoragePath(row.storageRef);
              buf = await fsp.readFile(p);
            } catch { }
          }
          if (buf) {
            setLruBuffer(`${row.id}:${row.imageVersion}`, {
              buffer: buf,
              mimeType: row.mimeType,
              sha256: row.sha256
            });
            return { ...row, hdImageData: buf };
          }
        }
      }
      return null;
    } catch {
      SERVICE_METRICS.storageErrors += 1;
      return null;
    } finally {
      IN_FLIGHT_MEDIA_LOADS.delete(cacheKey);
    }
  })();

  IN_FLIGHT_MEDIA_LOADS.set(cacheKey, loadPromise);
  return loadPromise;
}

async function saveUserPhotoRecord({
  productId = 'GBS_SCHOOL',
  tenantId = 1,
  ownerAccountKey,
  userId = null,
  rawUserId = null,
  email = null,
  role = 'USER',
  validatedImage,
  syncIdCard = true,
  auditAction = 'AUTO',
  ipAddress = '127.0.0.1',
  userAgent = 'GBS-Client',
  requestId = null
}) {
  const pid = normalizeProductId(productId);
  const tid = parseInt(tenantId, 10) || 1;
  const idxSnapshot = readIndexFile();
  const prevMeta = idxSnapshot.imagesByOwner[ownerAccountKey] || null;
  const isReplacement = Boolean(prevMeta);

  const imageId = prevMeta?.id || `pimg_${crypto.randomBytes(12).toString('hex')}`;
  const nextVersion = prevMeta ? Number(prevMeta.imageVersion || 1) + 1 : 1;
  const relDir = path.join(sanitizeSegment(pid), sanitizeSegment(String(tid)));
  const relPath = path.join(relDir, `${sanitizeSegment(imageId)}_v${nextVersion}.${validatedImage.ext}`);

  ensureStorageDirs();
  const fullPath = safeResolveStoragePath(relPath);
  await fsp.mkdir(path.dirname(fullPath), { recursive: true });
  await fsp.writeFile(fullPath, validatedImage.buffer);

  if (prevMeta?.storageRef && prevMeta.storageRef !== relPath) {
    try {
      const oldFullPath = safeResolveStoragePath(prevMeta.storageRef);
      await fsp.unlink(oldFullPath).catch(() => { });
    } catch { }
  }
  NO_PHOTO_NEGATIVE_CACHE.delete(ownerAccountKey);
  deleteLruByImageId(imageId);

  const nowIso = new Date().toISOString();
  const metaRecord = {
    id: imageId,
    productId: pid,
    tenantId: tid,
    ownerAccountKey,
    userId: Number.isInteger(Number(userId)) && Number(userId) > 0 ? Number(userId) : null,
    imageVersion: nextVersion,
    mimeType: validatedImage.mimeType,
    width: validatedImage.width,
    height: validatedImage.height,
    byteSize: validatedImage.byteSize,
    sha256: validatedImage.sha256,
    isApproved: true,
    storageRef: relPath,
    updatedAt: nowIso
  };

  writeIndexFile((curr) => ({
    ...curr,
    imagesByOwner: { ...curr.imagesByOwner, [ownerAccountKey]: metaRecord },
    imagesById: { ...curr.imagesById, [imageId]: metaRecord }
  }));

  setLruBuffer(`${imageId}:${nextVersion}`, {
    buffer: validatedImage.buffer,
    mimeType: validatedImage.mimeType,
    sha256: validatedImage.sha256
  });

  try {
    const online = typeof prisma.isPostgresOnline === 'function' ? await prisma.isPostgresOnline() : false;
    if (online) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO user_profile_images ("id", "productId", "tenantId", "ownerAccountKey", "userId", "imageVersion", "mimeType", "width", "height", "byteSize", "sha256", "isApproved", "hdImageData", "storageRef", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true, $12, $13, NOW(), NOW())
         ON CONFLICT ("productId", "tenantId", "ownerAccountKey")
         DO UPDATE SET
           "id" = EXCLUDED."id",
           "userId" = COALESCE(EXCLUDED."userId", user_profile_images."userId"),
           "imageVersion" = EXCLUDED."imageVersion",
           "mimeType" = EXCLUDED."mimeType",
           "width" = EXCLUDED."width",
           "height" = EXCLUDED."height",
           "byteSize" = EXCLUDED."byteSize",
           "sha256" = EXCLUDED."sha256",
           "isApproved" = true,
           "hdImageData" = EXCLUDED."hdImageData",
           "storageRef" = EXCLUDED."storageRef",
           "updatedAt" = NOW()`,
        imageId,
        pid,
        tid,
        ownerAccountKey,
        metaRecord.userId,
        nextVersion,
        validatedImage.mimeType,
        validatedImage.width,
        validatedImage.height,
        validatedImage.byteSize,
        validatedImage.sha256,
        validatedImage.buffer,
        relPath
      );

      if (metaRecord.userId) {
        await prisma.$executeRawUnsafe(
          `UPDATE users SET "profileImageId" = $1, "imageVersion" = $2, "profileImageUpdatedAt" = NOW() WHERE id = $3 AND "tenantId" = $4`,
          imageId,
          nextVersion,
          metaRecord.userId,
          tid
        ).catch(() => { });
      }
    }
  } catch (pgErr) {
    SERVICE_METRICS.storageErrors += 1;
    console.warn('⚠️ [LOGIN-BG] PostgreSQL image write notice:', pgErr.message);
  }

  if (syncIdCard && pid === 'GBS_SCHOOL' && role !== 'DEVELOPER') {
    const idKey = `${tid}_${String(email || rawUserId || '').trim().toLowerCase()}`;
    if (idKey !== `${tid}_`) {
      const dataUrl = `data:${validatedImage.mimeType};base64,${validatedImage.buffer.toString('base64')}`;
      writePersistentStore((curr) => {
        const existing = curr.userIdCardPhotos && typeof curr.userIdCardPhotos === 'object' ? { ...curr.userIdCardPhotos } : {};
        existing[idKey] = {
          tenantId: tid,
          userId: rawUserId || userId,
          email: email || null,
          role,
          imageId,
          imageVersion: nextVersion,
          photoDataUrl: dataUrl,
          updatedAt: nowIso
        };
        return { ...curr, userIdCardPhotos: existing };
      });
    }
  }

  const effectiveAudit = auditAction === 'AUTO' ? (isReplacement ? 'PROFILE_IMAGE_REPLACE' : 'PROFILE_IMAGE_UPLOAD') : auditAction;
  if (effectiveAudit) {
    await auditTracker.logActivity({
      userId: metaRecord.userId,
      userRole: role,
      tenantId: tid,
      action: effectiveAudit,
      module: 'LOGIN_BACKGROUND',
      affectedRecord: `${pid}:${imageId}:v${nextVersion}`,
      outcome: 'SUCCESS',
      details: `${pid} image saved (${validatedImage.width}x${validatedImage.height} ${validatedImage.mimeType}, v${nextVersion})`,
      ipAddress,
      userAgent,
      requestId
    });
  }

  return metaRecord;
}

async function removeUserPhotoRecord({
  productId = 'GBS_SCHOOL',
  tenantId = 1,
  ownerAccountKey,
  userId = null,
  rawUserId = null,
  email = null,
  role = 'USER',
  ipAddress = '127.0.0.1',
  userAgent = 'GBS-Client',
  requestId = null
}) {
  const pid = normalizeProductId(productId);
  const tid = parseInt(tenantId, 10) || 1;
  const idx = readIndexFile();
  const prevMeta = idx.imagesByOwner[ownerAccountKey] || null;

  if (prevMeta) {
    deleteLruByImageId(prevMeta.id);
    if (prevMeta.storageRef) {
      try {
        const fullPath = safeResolveStoragePath(prevMeta.storageRef);
        await fsp.unlink(fullPath).catch(() => { });
      } catch { }
    }
    writeIndexFile((curr) => {
      const nextByOwner = { ...curr.imagesByOwner };
      const nextById = { ...curr.imagesById };
      delete nextByOwner[ownerAccountKey];
      delete nextById[prevMeta.id];
      return { ...curr, imagesByOwner: nextByOwner, imagesById: nextById };
    });
  }

  try {
    const online = typeof prisma.isPostgresOnline === 'function' ? await prisma.isPostgresOnline() : false;
    if (online) {
      await prisma.$executeRawUnsafe(
        'DELETE FROM user_profile_images WHERE "productId" = $1 AND "tenantId" = $2 AND "ownerAccountKey" = $3',
        pid,
        tid,
        ownerAccountKey
      ).catch(() => { });
      const numUid = Number.isInteger(Number(userId)) && Number(userId) > 0 ? Number(userId) : null;
      if (numUid) {
        await prisma.$executeRawUnsafe(
          'UPDATE users SET "profileImageId" = NULL, "imageVersion" = COALESCE("imageVersion", 1) + 1, "profileImageUpdatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2',
          numUid,
          tid
        ).catch(() => { });
      }
    }
  } catch {
    SERVICE_METRICS.storageErrors += 1;
  }

  if (pid === 'GBS_SCHOOL') {
    const idKey = `${tid}_${String(email || rawUserId || '').trim().toLowerCase()}`;
    writePersistentStore((curr) => {
      if (!curr.userIdCardPhotos || !curr.userIdCardPhotos[idKey]) return curr;
      const nextMap = { ...curr.userIdCardPhotos };
      delete nextMap[idKey];
      return { ...curr, userIdCardPhotos: nextMap };
    });
  }

  await auditTracker.logActivity({
    userId: Number.isInteger(Number(userId)) ? Number(userId) : null,
    userRole: role,
    tenantId: tid,
    action: 'PROFILE_IMAGE_REMOVE',
    module: 'LOGIN_BACKGROUND',
    affectedRecord: prevMeta ? `${pid}:${prevMeta.id}` : `${pid}:none`,
    outcome: 'SUCCESS',
    details: 'User removed personalised login background photo; standard GBS HD fallback restored.',
    ipAddress,
    userAgent,
    requestId
  });

  return { removed: Boolean(prevMeta), fallbackMode: 'STANDARD' };
}

async function resolvePreAuthLoginBackground({
  identifier,
  productId = 'GBS_SCHOOL',
  tenantId = null,
  tenantCode = null
}) {
  const startedAt = Date.now();
  const pid = normalizeProductId(productId);
  SERVICE_METRICS.totalResolutions += 1;

  const standardPayload = (extra = {}) => {
    SERVICE_METRICS.standardFallbacks += 1;
    recordLatency(Date.now() - startedAt);
    return {
      mode: 'STANDARD',
      productId: pid,
      mediaUrl: null,
      imageVersion: 0,
      requiresTenantContext: Boolean(extra.requiresTenantContext),
      isHdFallback: true
    };
  };

  try {
    const cleanId = String(identifier || '').trim();
    if (!cleanId || cleanId.length < 2) {
      return standardPayload();
    }

    const idx = readIndexFile();
    if (idx.globalEnabled === false) {
      return standardPayload();
    }

    const resolution = await resolveProductAccount({
      productId: pid,
      identifier: cleanId,
      tenantId,
      tenantCode
    });

    if (resolution.status === 'AMBIGUOUS_TENANT') {
      SERVICE_METRICS.securityBlocks += 1;
      return standardPayload({ requiresTenantContext: true });
    }

    if (resolution.status !== 'RESOLVED' || !resolution.account) {
      return standardPayload();
    }

    const acc = resolution.account;
    const orgPolicyOk = acc.tenantPolicyPref === false
      ? false
      : await isTenantPolicyEnabled(pid, acc.tenantId);
    if (!orgPolicyOk) {
      return standardPayload();
    }

    const userPrefOk = isUserPrefEnabledFromIndex(acc.ownerAccountKey, acc.personalisedPref !== false);
    if (!userPrefOk) {
      return standardPayload();
    }

    const imageMeta = await getImageRecordByOwner({
      productId: pid,
      tenantId: acc.tenantId,
      ownerAccountKey: acc.ownerAccountKey,
      includeBinary: false,
      email: acc.email,
      rawUserId: acc.userId
    });

    if (!imageMeta || !imageMeta.isApproved) {
      return standardPayload();
    }

    const token = signMediaToken({
      imageId: imageMeta.id,
      productId: pid,
      tenantId: acc.tenantId,
      ownerAccountKey: acc.ownerAccountKey,
      imageVersion: imageMeta.imageVersion
    });

    SERVICE_METRICS.personalisedHits += 1;
    recordLatency(Date.now() - startedAt);
    return {
      mode: 'PERSONALISED',
      productId: pid,
      mediaUrl: `/api/v1/auth/login-background/media/${token}?v=${imageMeta.imageVersion}`,
      imageVersion: imageMeta.imageVersion,
      mimeType: imageMeta.mimeType,
      width: imageMeta.width,
      height: imageMeta.height,
      requiresTenantContext: false,
      isHdFallback: false
    };
  } catch (err) {
    SERVICE_METRICS.storageErrors += 1;
    recordLatency(Date.now() - startedAt);
    await auditTracker.logActivity({
      userRole: 'SYSTEM',
      action: 'IMAGE_SERVICE_ERROR',
      module: 'LOGIN_BACKGROUND',
      outcome: 'FAILED',
      details: err?.message || 'Unexpected resolver error'
    }).catch(() => { });
    return {
      mode: 'STANDARD',
      productId: pid,
      mediaUrl: null,
      imageVersion: 0,
      requiresTenantContext: false,
      isHdFallback: true
    };
  }
}

async function setUserPersonalisationPreference(ownerDesc, enabled, auditCtx = {}) {
  const prefBool = Boolean(enabled);
  writeIndexFile((curr) => ({
    ...curr,
    userPreferences: {
      ...curr.userPreferences,
      [ownerDesc.ownerAccountKey]: prefBool
    }
  }));

  if (ownerDesc.userId) {
    try {
      const online = typeof prisma.isPostgresOnline === 'function' ? await prisma.isPostgresOnline() : false;
      if (online) {
        await prisma.$executeRawUnsafe(
          'UPDATE users SET "personalisedLoginBackgroundEnabled" = $1 WHERE id = $2 AND "tenantId" = $3',
          prefBool,
          ownerDesc.userId,
          ownerDesc.tenantId
        ).catch(() => { });
      }
    } catch { }
  }

  await auditTracker.logActivity({
    userId: ownerDesc.userId,
    userRole: ownerDesc.role,
    tenantId: ownerDesc.tenantId,
    action: 'LOGIN_BACKGROUND_PREF_CHANGE',
    module: 'LOGIN_BACKGROUND',
    affectedRecord: `${ownerDesc.productId}:${ownerDesc.ownerAccountKey}`,
    outcome: 'SUCCESS',
    details: `Personalised login background preference set to ${prefBool ? 'ENABLED' : 'DISABLED'}.`,
    ipAddress: auditCtx.ipAddress,
    userAgent: auditCtx.userAgent,
    requestId: auditCtx.requestId
  });

  return prefBool;
}

async function setTenantBackgroundPolicy({ productId = 'GBS_SCHOOL', tenantId = 1, enabled, actor = {} }) {
  const pid = normalizeProductId(productId);
  const tid = parseInt(tenantId, 10) || 1;
  const allow = Boolean(enabled);
  const policyKey = `${pid}::${tid}`;

  TENANT_POLICY_CACHE.set(policyKey, { enabled: allow, expiresAt: Date.now() + TENANT_POLICY_TTL_MS });
  writeIndexFile((curr) => ({
    ...curr,
    tenantPolicies: {
      ...curr.tenantPolicies,
      [policyKey]: allow
    }
  }));

  if (pid === 'GBS_SCHOOL') {
    try {
      const online = typeof prisma.isPostgresOnline === 'function' ? await prisma.isPostgresOnline() : false;
      if (online) {
        await prisma.$executeRawUnsafe(
          'UPDATE tenants SET "allowPersonalisedLoginBackgrounds" = $1 WHERE id = $2',
          allow,
          tid
        ).catch(() => { });
      }
    } catch { }
  }

  await auditTracker.logActivity({
    userId: actor.id && Number.isInteger(Number(actor.id)) ? Number(actor.id) : null,
    userRole: actor.role || 'ADMIN',
    tenantId: tid,
    action: 'TENANT_LOGIN_BACKGROUND_POLICY_UPDATE',
    module: 'LOGIN_BACKGROUND',
    affectedRecord: policyKey,
    outcome: 'SUCCESS',
    details: `Organisation policy updated to ${allow ? 'ENABLED' : 'DISABLED'}.`
  });

  return { productId: pid, tenantId: tid, allowPersonalisedLoginBackgrounds: allow };
}

async function getTenantPolicyAndStats({ productId = 'GBS_SCHOOL', tenantId = 1 }) {
  const pid = normalizeProductId(productId);
  const tid = parseInt(tenantId, 10) || 1;
  const enabled = await isTenantPolicyEnabled(pid, tid);
  const idx = readIndexFile();
  const activeTenantImages = Object.values(idx.imagesByOwner).filter(
    (img) => img.productId === pid && Number(img.tenantId) === tid
  ).length;
  return {
    productId: pid,
    tenantId: tid,
    allowPersonalisedLoginBackgrounds: enabled,
    globalEnabled: idx.globalEnabled !== false,
    activeTenantImages
  };
}

function getPlatformHealthTelemetry() {
  const idx = readIndexFile();
  const images = Object.values(idx.imagesByOwner || {});
  const samples = SERVICE_METRICS.latencySamplesMs;
  const sorted = [...samples].sort((a, b) => a - b);
  const avgLatencyMs = samples.length
    ? Number((samples.reduce((a, b) => a + b, 0) / samples.length).toFixed(2))
    : 0;
  const p95LatencyMs = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
  const maxLatencyMs = sorted.length ? sorted[sorted.length - 1] : 0;

  const byProduct = {};
  for (const p of PRODUCT_CATALOG.keys()) byProduct[p] = 0;
  for (const img of images) {
    byProduct[img.productId] = (byProduct[img.productId] || 0) + 1;
  }

  return {
    serviceStatus: SERVICE_METRICS.storageErrors > 25 ? 'DEGRADED' : 'HEALTHY',
    globalEnabled: idx.globalEnabled !== false,
    activeProfileImages: images.length,
    imagesByProduct: byProduct,
    lruCacheEntries: HD_BUFFER_LRU.size,
    lruCacheBytesUsed: lruCurrentBytes,
    lruCacheMaxBytes: MAX_LRU_BYTES,
    lruHits: SERVICE_METRICS.lruHits,
    lruMisses: SERVICE_METRICS.lruMisses,
    singleFlightCoalesced: SERVICE_METRICS.singleFlightCoalesced,
    totalResolutions: SERVICE_METRICS.totalResolutions,
    personalisedHits: SERVICE_METRICS.personalisedHits,
    standardFallbacks: SERVICE_METRICS.standardFallbacks,
    mediaServed: SERVICE_METRICS.mediaServed,
    storageErrors: SERVICE_METRICS.storageErrors,
    securityBlocks: SERVICE_METRICS.securityBlocks,
    avgResolutionLatencyMs: avgLatencyMs,
    p95ResolutionLatencyMs: p95LatencyMs,
    maxResolutionLatencyMs: maxLatencyMs
  };
}

function setGlobalPlatformEnabled(enabled) {
  const next = writeIndexFile((curr) => ({ ...curr, globalEnabled: Boolean(enabled) }));
  return { globalEnabled: next.globalEnabled !== false };
}

module.exports = {
  PROFILE_IMAGES_DIR,
  SERVICE_METRICS,
  invalidateIndexCache,
  clearMediaLruCache,
  signMediaToken,
  verifyMediaToken,
  buildOwnerDescriptorFromReqUser,
  isTenantPolicyEnabled,
  isUserPrefEnabledFromIndex,
  getImageRecordByOwner,
  getImageById,
  saveUserPhotoRecord,
  removeUserPhotoRecord,
  resolvePreAuthLoginBackground,
  setUserPersonalisationPreference,
  setTenantBackgroundPolicy,
  getTenantPolicyAndStats,
  getPlatformHealthTelemetry,
  setGlobalPlatformEnabled
};

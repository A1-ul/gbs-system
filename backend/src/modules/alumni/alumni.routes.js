'use strict';

const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const prisma = require('../../core/database/prisma.client');
const { readPersistentStore, writePersistentStore } = require('../../core/database/persistentStore');
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');
const { resolveTenantId } = require('../../utils/resolveTenantId');
const { AppError } = require('../../middleware/error.middleware');

const ALUMNI_PORTAL_ROLES = [
  'ALUMNI', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'
];
const EXECUTIVE_ROLES = ['ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'];
const ALLOWED_DELIVERY_CHANNELS = [
  'OFFICIAL_DIGITAL_SEAL',
  'SEALED_HARDCOPY_COURIER',
  'REGISTRAR_DIRECT_DISPATCH',
  'CAMPUS_PICKUP'
];
const ALLOWED_TRANSCRIPT_STATUSES = [
  'SUBMITTED_TO_REGISTRAR',
  'PROCESSING',
  'VERIFIED_SEALED',
  'DISPATCHED',
  'REJECTED'
];
const ALLOWED_REUNION_CATEGORIES = [
  'BATCH_REUNION',
  'MENTORSHIP',
  'HEADMASTER_TOWNHALL',
  'GLOBAL_HOMECOMING'
];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parsePositiveIntStrict(val) {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  if (!/^\d+$/.test(s)) return null;
  const n = parseInt(s, 10);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

async function resolveAlumniActor(tid, reqUser) {
  const email = String(reqUser?.email || '').trim().toLowerCase();
  const fullName = `${reqUser?.firstName || ''} ${reqUser?.lastName || ''}`.trim() || email || 'Graduated Scholar';
  let dbUserId = parsePositiveIntStrict(reqUser?.id);

  if (!dbUserId && email) {
    try {
      const matched = await prisma.user.findFirst({
        where: {
          tenantId: tid,
          email: { equals: email, mode: 'insensitive' },
          isDeleted: false
        },
        select: { id: true }
      });
      if (matched?.id) dbUserId = Number(matched.id);
    } catch { }
  }

  const actorId = dbUserId || String(reqUser?.id || email || 'alumni_self').trim();
  const actorKey = String(actorId);
  return { actorId, actorKey, dbUserId, email, fullName };
}

function sameActorId(a, b) {
  if (a === undefined || a === null || b === undefined || b === null) return false;
  return String(a).trim() === String(b).trim();
}

function assertAlumniTenantScope(req) {
  const role = String(req.user?.role || '').toUpperCase();
  const userTid = parseInt(req.user?.tenantId, 10);
  if (role !== 'DEVELOPER' && userTid) {
    const requestedTid = parseInt(req.query?.tenantId ?? req.body?.tenantId ?? '', 10);
    if (!Number.isNaN(requestedTid) && requestedTid !== userTid) {
      throw new AppError('Cross-tenant alumni registry access is forbidden.', 403);
    }
    return userTid;
  }
  return resolveTenantId(req, 1);
}

function computeVerificationDigest(tenantId, indexNumber, fullName, graduationYear) {
  const raw = `GBS-ALUMNI-SEAL|T:${tenantId}|IDX:${String(indexNumber).toUpperCase()}|NAME:${String(fullName).toUpperCase()}|YR:${graduationYear}`;
  return `SHA256:${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24).toUpperCase()}`;
}

function buildUserIndexNumber(user, savedProfile, resolvedActorId = null) {
  if (savedProfile?.indexNumber) return String(savedProfile.indexNumber).trim();
  const yr = savedProfile?.graduationYear || (user?.createdAt ? new Date(user.createdAt).getFullYear() : new Date().getFullYear());
  const rawId = resolvedActorId ?? user?.id ?? 1;
  const numId = parsePositiveIntStrict(rawId);
  const idPad = numId
    ? String(numId).padStart(4, '0')
    : crypto.createHash('sha256').update(String(rawId)).digest('hex').slice(0, 4).toUpperCase();
  return `ALU-${yr}-${idPad}`;
}

async function loadTenantAlumniRecords(tid, currentUser = null, resolvedActor = null) {
  const store = readPersistentStore();
  const savedProfilesMap = store.alumniProfiles?.[String(tid)] || {};
  let dbAlumni = [];
  let tenantRecord = null;
  let headmasterRecord = null;

  try {
    const [alumniUsers, tenant, leaders] = await Promise.all([
      prisma.user.findMany({
        where: { tenantId: tid, role: 'ALUMNI', isDeleted: false },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          role: true,
          isActive: true,
          createdAt: true,
          registrationProfile: { select: { phone: true } }
        },
        orderBy: { id: 'asc' }
      }),
      prisma.tenant.findUnique({
        where: { id: tid },
        select: { id: true, name: true, code: true, domain: true }
      }),
      prisma.user.findMany({
        where: { tenantId: tid, isDeleted: false, role: { in: ['ADMIN', 'SUPER_ADMIN'] } },
        select: { id: true, firstName: true, lastName: true, role: true },
        orderBy: { id: 'asc' },
        take: 3
      })
    ]);
    if (Array.isArray(alumniUsers)) dbAlumni = alumniUsers;
    tenantRecord = tenant || null;
    headmasterRecord = leaders?.[0] || null;
  } catch {
    dbAlumni = [];
  }

  const byKey = new Map();
  for (const u of dbAlumni) {
    const key = String(u.id);
    const saved = savedProfilesMap[key] || {};
    const fullName = `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email;
    const graduationYear = String(saved.graduationYear || (u.createdAt ? new Date(u.createdAt).getFullYear() : new Date().getFullYear()));
    const indexNumber = buildUserIndexNumber(u, saved, u.id);
    byKey.set(key, {
      userId: Number(u.id),
      fullName,
      email: u.email,
      phone: saved.phone || u.registrationProfile?.phone || '',
      indexNumber,
      graduationYear,
      completionBatch: saved.completionBatch || `Class of ${graduationYear}`,
      degreeAwarded: saved.degreeAwarded || 'Graduated Institutional Certification',
      classification: saved.classification || 'Verified Alumnus',
      cumulativeGpa: saved.cumulativeGpa !== undefined && saved.cumulativeGpa !== null ? Number(saved.cumulativeGpa) : null,
      totalCreditsEarned: saved.totalCreditsEarned !== undefined && saved.totalCreditsEarned !== null ? Number(saved.totalCreditsEarned) : null,
      currentRole: saved.currentRole || 'Alumni Member',
      company: saved.company || '',
      city: saved.city || '',
      status: u.isActive !== false ? 'VERIFIED GRADUATE' : 'INACTIVE'
    });
  }

  // Merge any persisted alumni profiles for this tenant (skip corrupt "NaN" legacy keys)
  for (const [idKey, saved] of Object.entries(savedProfilesMap)) {
    const cleanKey = String(idKey || '').trim();
    if (!cleanKey || cleanKey === 'NaN' || cleanKey === 'undefined' || cleanKey === 'null') continue;
    if (byKey.has(cleanKey) || !saved || typeof saved !== 'object') continue;
    const parsedNum = parsePositiveIntStrict(cleanKey);
    const resolvedId = parsedNum ?? cleanKey;
    const yr = String(saved.graduationYear || new Date().getFullYear());
    const idx = buildUserIndexNumber({ id: resolvedId }, saved, resolvedId);
    byKey.set(cleanKey, {
      userId: resolvedId,
      fullName: saved.fullName || saved.email || `Alumnus #${cleanKey}`,
      email: saved.email || '',
      phone: saved.phone || '',
      indexNumber: idx,
      graduationYear: yr,
      completionBatch: saved.completionBatch || `Class of ${yr}`,
      degreeAwarded: saved.degreeAwarded || 'Institutional Graduation Record',
      classification: saved.classification || 'Verified Alumnus',
      cumulativeGpa: saved.cumulativeGpa !== undefined && saved.cumulativeGpa !== null ? Number(saved.cumulativeGpa) : null,
      totalCreditsEarned: saved.totalCreditsEarned !== undefined && saved.totalCreditsEarned !== null ? Number(saved.totalCreditsEarned) : null,
      currentRole: saved.currentRole || 'Alumni Member',
      company: saved.company || '',
      city: saved.city || '',
      status: 'VERIFIED GRADUATE'
    });
  }

  // Always include the authenticated ALUMNI user for this tenant if not already in Prisma
  if (currentUser && String(currentUser.role || '').toUpperCase() === 'ALUMNI') {
    const actor = resolvedActor || await resolveAlumniActor(tid, currentUser);
    if (!byKey.has(actor.actorKey)) {
      const saved = savedProfilesMap[actor.actorKey] || {};
      const yr = String(saved.graduationYear || new Date().getFullYear());
      byKey.set(actor.actorKey, {
        userId: actor.actorId,
        fullName: saved.fullName || actor.fullName,
        email: actor.email,
        phone: saved.phone || currentUser.phone || '',
        indexNumber: buildUserIndexNumber(currentUser, saved, actor.actorId),
        graduationYear: yr,
        completionBatch: saved.completionBatch || `Class of ${yr}`,
        degreeAwarded: saved.degreeAwarded || 'Institutional Graduation Record',
        classification: saved.classification || 'Verified Alumnus',
        cumulativeGpa: saved.cumulativeGpa !== undefined && saved.cumulativeGpa !== null ? Number(saved.cumulativeGpa) : null,
        totalCreditsEarned: saved.totalCreditsEarned !== undefined && saved.totalCreditsEarned !== null ? Number(saved.totalCreditsEarned) : null,
        currentRole: saved.currentRole || 'Alumni Member',
        company: saved.company || '',
        city: saved.city || '',
        status: 'VERIFIED GRADUATE'
      });
    }
  }

  const combined = Array.from(byKey.values());
  return { combined, tenantRecord, headmasterRecord, store };
}

router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);
router.use(restrictTo(...ALUMNI_PORTAL_ROLES));

// 1. GET /api/v1/alumni/workspace — Real tenant-scoped Alumni workspace snapshot
router.get('/workspace', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const actor = await resolveAlumniActor(tid, req.user);
    const role = String(req.user?.role || '').toUpperCase();
    const isExec = EXECUTIVE_ROLES.includes(role);

    const { combined, tenantRecord, headmasterRecord, store } = await loadTenantAlumniRecords(tid, req.user, actor);
    const savedProfile = store.alumniProfiles?.[String(tid)]?.[actor.actorKey] || {};

    let ownRecord = combined.find(
      (a) => sameActorId(a.userId, actor.actorId) || (actor.email && String(a.email || '').toLowerCase() === actor.email)
    ) || null;
    if (!ownRecord) {
      const yr = String(savedProfile.graduationYear || new Date().getFullYear());
      ownRecord = {
        userId: actor.actorId,
        fullName: savedProfile.fullName || actor.fullName,
        email: actor.email,
        phone: savedProfile.phone || req.user?.phone || '',
        indexNumber: buildUserIndexNumber(req.user, savedProfile, actor.actorId),
        graduationYear: yr,
        completionBatch: savedProfile.completionBatch || `Class of ${yr}`,
        degreeAwarded: savedProfile.degreeAwarded || 'Institutional Graduation Record',
        classification: savedProfile.classification || 'Verified Alumnus',
        cumulativeGpa: savedProfile.cumulativeGpa !== undefined && savedProfile.cumulativeGpa !== null ? Number(savedProfile.cumulativeGpa) : null,
        totalCreditsEarned: savedProfile.totalCreditsEarned !== undefined && savedProfile.totalCreditsEarned !== null ? Number(savedProfile.totalCreditsEarned) : null,
        currentRole: savedProfile.currentRole || 'Alumni Member',
        company: savedProfile.company || '',
        city: savedProfile.city || '',
        status: 'VERIFIED GRADUATE'
      };
    }

    // Real tenant transcripts if saved for this alumnus
    const allTranscriptsMap = store.alumniTranscripts?.[String(tid)] || {};
    const transcripts = Array.isArray(allTranscriptsMap[actor.actorKey]) ? allTranscriptsMap[actor.actorKey] : [];

    // Real cohort batch summaries computed from tenant alumni records
    const batchBuckets = {};
    const directorySource = combined.length > 0 ? combined : [ownRecord];
    for (const member of directorySource) {
      const yr = String(member.graduationYear || new Date().getFullYear());
      if (!batchBuckets[yr]) {
        batchBuckets[yr] = {
          year: yr,
          label: `${tenantRecord?.name || 'GBS School'} — Class of ${yr}`,
          totalGraduates: 0,
          honorsCount: 0,
          representative: member.fullName,
          members: []
        };
      }
      batchBuckets[yr].totalGraduates += 1;
      if (member.cumulativeGpa !== null && member.cumulativeGpa >= 3.6) {
        batchBuckets[yr].honorsCount += 1;
      }
      batchBuckets[yr].members.push({
        userId: member.userId,
        fullName: member.fullName,
        indexNumber: member.indexNumber,
        currentRole: member.currentRole,
        company: member.company,
        city: member.city
      });
    }
    const batches = Object.values(batchBuckets).sort((a, b) => Number(b.year) - Number(a.year));

    // Privacy-safe directory: strip private phone & email of OTHER alumni
    const directory = directorySource.map((m) => ({
      userId: m.userId,
      fullName: m.fullName,
      indexNumber: m.indexNumber,
      graduationYear: m.graduationYear,
      completionBatch: m.completionBatch,
      currentRole: m.currentRole,
      company: m.company,
      city: m.city,
      isSelf: sameActorId(m.userId, actor.actorId) || (actor.email && String(m.email || '').toLowerCase() === actor.email)
    }));

    const allRequests = Array.isArray(store.alumniTranscriptRequests?.[String(tid)])
      ? store.alumniTranscriptRequests[String(tid)]
      : [];
    const transcriptRequests = isExec
      ? allRequests
      : allRequests.filter(
        (r) => sameActorId(r.userId, actor.actorId) || (actor.email && String(r.requesterEmail || '').toLowerCase() === actor.email)
      );

    const allConnections = Array.isArray(store.alumniConnections?.[String(tid)])
      ? store.alumniConnections[String(tid)]
      : [];
    const connections = isExec
      ? allConnections
      : allConnections.filter(
        (c) => sameActorId(c.requesterId, actor.actorId) || sameActorId(c.targetAlumniId, actor.actorId)
      );

    const reunions = Array.isArray(store.alumniReunions?.[String(tid)])
      ? store.alumniReunions[String(tid)]
      : [];

    const headmasterName = headmasterRecord
      ? `${headmasterRecord.firstName || ''} ${headmasterRecord.lastName || ''}`.trim()
      : 'Office of the Headmaster / Registrar';

    const credentialSeal = computeVerificationDigest(tid, ownRecord.indexNumber, ownRecord.fullName, ownRecord.graduationYear);

    res.status(200).json({
      success: true,
      data: {
        profile: {
          ...ownRecord,
          credentialSeal
        },
        institution: {
          tenantId: tid,
          name: tenantRecord?.name || 'GBS School Management System',
          code: tenantRecord?.code || `TENANT-${tid}`,
          headmasterName
        },
        transcripts,
        batches,
        directory,
        transcriptRequests,
        connections,
        reunions
      }
    });
  } catch (err) {
    next(err);
  }
});

// 2. PATCH /api/v1/alumni/profile — Cross-device self profile update
router.patch('/profile', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const actor = await resolveAlumniActor(tid, req.user);
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    if (body.graduationYear !== undefined && body.graduationYear !== '') {
      const yrStr = String(body.graduationYear).trim();
      const yr = /^\d{4}$/.test(yrStr) ? parseInt(yrStr, 10) : NaN;
      if (Number.isNaN(yr) || yr < 1950 || yr > 2100) {
        return next(new AppError('Graduation year must be a valid four-digit year between 1950 and 2100.', 400));
      }
    }

    if (body.phone !== undefined && String(body.phone).trim() !== '') {
      const cleanPhone = String(body.phone).trim();
      if (!/^[+\d()\-\s]{7,25}$/.test(cleanPhone)) {
        return next(new AppError('Please enter a valid contact phone number (7–25 digits/symbols).', 400));
      }
    }

    const patch = {};
    if (body.currentRole !== undefined) patch.currentRole = String(body.currentRole).trim().slice(0, 120);
    if (body.company !== undefined) patch.company = String(body.company).trim().slice(0, 140);
    if (body.city !== undefined) patch.city = String(body.city).trim().slice(0, 100);
    if (body.phone !== undefined) patch.phone = String(body.phone).trim().slice(0, 40);
    if (body.degreeAwarded !== undefined) patch.degreeAwarded = String(body.degreeAwarded).trim().slice(0, 140);
    if (body.graduationYear !== undefined && body.graduationYear !== '') {
      patch.graduationYear = String(parseInt(String(body.graduationYear).trim(), 10));
      patch.completionBatch = String(body.completionBatch || `Class of ${patch.graduationYear}`).trim().slice(0, 60);
    } else if (body.completionBatch !== undefined) {
      patch.completionBatch = String(body.completionBatch).trim().slice(0, 60);
    }

    let updatedRecord = null;
    writePersistentStore((curr) => {
      const tMap = { ...(curr.alumniProfiles?.[String(tid)] || {}) };
      const existing = tMap[actor.actorKey] || {};
      updatedRecord = {
        ...existing,
        userId: actor.actorId,
        fullName: existing.fullName || actor.fullName,
        email: existing.email || actor.email,
        ...patch,
        updatedAt: new Date().toISOString()
      };
      tMap[actor.actorKey] = updatedRecord;
      return {
        ...curr,
        alumniProfiles: {
          ...(curr.alumniProfiles || {}),
          [String(tid)]: tMap
        }
      };
    });

    if (patch.phone !== undefined && actor.dbUserId) {
      try {
        await prisma.userRegistrationProfile.updateMany({
          where: { userId: actor.dbUserId },
          data: { phone: patch.phone || null }
        });
      } catch { }
    }

    try {
      await prisma.auditLog.create({
        data: {
          tenantId: tid,
          userId: actor.dbUserId || null,
          action: 'ALUMNI_PROFILE_UPDATED',
          module: 'ALUMNI',
          details: `Alumnus (${actor.actorKey}) updated professional & chapter profile.`
        }
      });
    } catch { }

    res.status(200).json({
      success: true,
      message: 'Alumni profile updated and synchronized across devices.',
      data: updatedRecord
    });
  } catch (err) {
    next(err);
  }
});

// 3. POST /api/v1/alumni/verify-credential — Honest cryptographic verification against real tenant alumni
router.post('/verify-credential', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const actor = await resolveAlumniActor(tid, req.user);
    const indexNumber = String(req.body?.indexNumber || '').trim();
    const graduationYear = req.body?.graduationYear ? String(req.body.graduationYear).trim() : '';

    if (!indexNumber || indexNumber.length < 3) {
      return next(new AppError('Please provide a valid Alumni Index Number to verify.', 400));
    }

    const { combined } = await loadTenantAlumniRecords(tid, req.user, actor);
    const normIdx = indexNumber.toUpperCase();
    const matched = combined.find((m) => {
      const idxMatch = String(m.indexNumber || '').toUpperCase() === normIdx;
      if (!idxMatch) return false;
      if (graduationYear && String(m.graduationYear) !== graduationYear) return false;
      return true;
    });

    if (!matched) {
      return res.status(404).json({
        success: false,
        status: 'NOT_FOUND',
        message: `No graduated record matching index "${indexNumber}"${graduationYear ? ` for year ${graduationYear}` : ''} exists in this institution's registry.`
      });
    }

    const verificationHash = computeVerificationDigest(tid, matched.indexNumber, matched.fullName, matched.graduationYear);

    res.status(200).json({
      success: true,
      data: {
        status: 'AUTHENTIC_VALIDATED',
        fullName: matched.fullName,
        indexNumber: matched.indexNumber,
        graduationYear: matched.graduationYear,
        completionBatch: matched.completionBatch,
        degreeAwarded: matched.degreeAwarded,
        classification: matched.classification,
        cgpa: matched.cumulativeGpa,
        verificationHash,
        verifiedAt: new Date().toISOString()
      }
    });
  } catch (err) {
    next(err);
  }
});

// 4. POST /api/v1/alumni/recover-credential — Privacy-hardened tenant-scoped credential lookup
router.post('/recover-credential', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const actor = await resolveAlumniActor(tid, req.user);
    const isExec = EXECUTIVE_ROLES.includes(String(req.user?.role || '').toUpperCase());
    const query = String(req.body?.query || '').trim().toLowerCase();
    if (!query || query.length < 3) {
      return next(new AppError('Please enter at least 3 characters of your registered full name or email address.', 400));
    }

    const { combined } = await loadTenantAlumniRecords(tid, req.user, actor);
    // Privacy Shield: non-executive ALUMNI callers may only recover their OWN credential
    // (blocks wildcard substring scraping of other graduates' index numbers)
    const searchPool = isExec
      ? combined
      : combined.filter(
        (m) => sameActorId(m.userId, actor.actorId) || (actor.email && String(m.email || '').toLowerCase() === actor.email)
      );

    const matched = searchPool.find(
      (m) =>
        String(m.fullName || '').toLowerCase().includes(query) ||
        String(m.email || '').toLowerCase() === query
    );

    if (!matched) {
      return res.status(404).json({
        success: false,
        message: isExec
          ? `No registered graduate matched "${req.body.query}".`
          : `No credential matching "${req.body.query}" was found for your registered alumni account. Please verify your name/email or contact the School Registrar.`
      });
    }

    res.status(200).json({
      success: true,
      data: {
        fullName: matched.fullName,
        indexNumber: matched.indexNumber,
        graduationYear: matched.graduationYear,
        completionBatch: matched.completionBatch,
        degreeAwarded: matched.degreeAwarded
      }
    });
  } catch (err) {
    next(err);
  }
});

// 5. GET, POST & PATCH /api/v1/alumni/transcript-requests — Sealed official transcript requests
router.get('/transcript-requests', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const actor = await resolveAlumniActor(tid, req.user);
    const isExec = EXECUTIVE_ROLES.includes(String(req.user?.role || '').toUpperCase());
    const store = readPersistentStore();
    const list = Array.isArray(store.alumniTranscriptRequests?.[String(tid)])
      ? store.alumniTranscriptRequests[String(tid)]
      : [];
    const scoped = isExec
      ? list
      : list.filter(
        (r) => sameActorId(r.userId, actor.actorId) || (actor.email && String(r.requesterEmail || '').toLowerCase() === actor.email)
      );
    res.status(200).json({ success: true, count: scoped.length, data: scoped });
  } catch (err) {
    next(err);
  }
});

router.post('/transcript-requests', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const actor = await resolveAlumniActor(tid, req.user);
    const recipientInstitution = String(req.body?.recipientInstitution || '').trim();
    const deliveryChannel = String(req.body?.deliveryChannel || 'OFFICIAL_DIGITAL_SEAL').trim().toUpperCase();
    const recipientEmail = String(req.body?.recipientEmail || '').trim();
    const purpose = String(req.body?.purpose || 'Academic / Employment Verification').trim().slice(0, 200);

    if (!recipientInstitution || recipientInstitution.length < 2) {
      return next(new AppError('Recipient institution or employer name is required (min 2 characters).', 400));
    }
    if (recipientEmail && !EMAIL_REGEX.test(recipientEmail)) {
      return next(new AppError('Please provide a valid recipient email address.', 400));
    }
    if (!ALLOWED_DELIVERY_CHANNELS.includes(deliveryChannel)) {
      return next(new AppError(`Invalid deliveryChannel. Allowed: ${ALLOWED_DELIVERY_CHANNELS.join(', ')}.`, 400));
    }

    const trackingCode = `TRQ-${new Date().getFullYear()}-${Date.now().toString().slice(-5)}${Math.floor(10 + Math.random() * 89)}`;
    const verificationDigest = `SHA256:${crypto
      .createHash('sha256')
      .update(`${tid}|${actor.actorKey}|${trackingCode}|${recipientInstitution}`)
      .digest('hex')
      .slice(0, 20)
      .toUpperCase()}`;

    const record = {
      id: `trq_${Date.now()}_${Math.floor(100 + Math.random() * 899)}`,
      tenantId: tid,
      userId: actor.actorId,
      requesterName: actor.fullName,
      requesterEmail: actor.email,
      trackingCode,
      recipientInstitution: recipientInstitution.slice(0, 180),
      recipientEmail,
      deliveryChannel,
      purpose,
      verificationDigest,
      status: 'SUBMITTED_TO_REGISTRAR',
      createdAt: new Date().toISOString()
    };

    writePersistentStore((curr) => {
      const existing = Array.isArray(curr.alumniTranscriptRequests?.[String(tid)])
        ? curr.alumniTranscriptRequests[String(tid)]
        : [];
      return {
        ...curr,
        alumniTranscriptRequests: {
          ...(curr.alumniTranscriptRequests || {}),
          [String(tid)]: [record, ...existing]
        }
      };
    });

    try {
      await prisma.auditLog.create({
        data: {
          tenantId: tid,
          userId: actor.dbUserId || null,
          action: 'ALUMNI_TRANSCRIPT_REQUESTED',
          module: 'ALUMNI',
          details: `Official transcript request ${trackingCode} submitted for ${recipientInstitution}.`
        }
      });
    } catch { }

    res.status(201).json({
      success: true,
      message: `Official sealed transcript request ${trackingCode} submitted to the Registrar.`,
      data: record
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/transcript-requests/:id', restrictTo(...EXECUTIVE_ROLES), async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const actor = await resolveAlumniActor(tid, req.user);
    const targetId = String(req.params.id || '').trim();
    const nextStatus = String(req.body?.status || '').trim().toUpperCase();
    const registrarNotes = req.body?.registrarNotes !== undefined ? String(req.body.registrarNotes).trim().slice(0, 300) : undefined;

    if (!ALLOWED_TRANSCRIPT_STATUSES.includes(nextStatus)) {
      return next(new AppError(`Invalid status. Allowed: ${ALLOWED_TRANSCRIPT_STATUSES.join(', ')}.`, 400));
    }

    const store = readPersistentStore();
    const existing = Array.isArray(store.alumniTranscriptRequests?.[String(tid)])
      ? store.alumniTranscriptRequests[String(tid)]
      : [];
    const idx = existing.findIndex((r) => String(r.id) === targetId || String(r.trackingCode) === targetId);
    if (idx < 0) {
      return next(new AppError('Transcript request was not found in this institution.', 404));
    }

    let updated = null;
    writePersistentStore((curr) => {
      const list = Array.isArray(curr.alumniTranscriptRequests?.[String(tid)])
        ? [...curr.alumniTranscriptRequests[String(tid)]]
        : [];
      const pos = list.findIndex((r) => String(r.id) === targetId || String(r.trackingCode) === targetId);
      if (pos >= 0) {
        updated = {
          ...list[pos],
          status: nextStatus,
          ...(registrarNotes !== undefined ? { registrarNotes } : {}),
          reviewedBy: actor.fullName,
          updatedAt: new Date().toISOString()
        };
        list[pos] = updated;
      }
      return {
        ...curr,
        alumniTranscriptRequests: {
          ...(curr.alumniTranscriptRequests || {}),
          [String(tid)]: list
        }
      };
    });

    try {
      await prisma.auditLog.create({
        data: {
          tenantId: tid,
          userId: actor.dbUserId || null,
          action: 'ALUMNI_TRANSCRIPT_STATUS_UPDATED',
          module: 'ALUMNI',
          details: `Transcript request ${updated?.trackingCode || targetId} updated to ${nextStatus} by ${actor.fullName}.`
        }
      });
    } catch { }

    res.status(200).json({
      success: true,
      message: `Transcript request ${updated?.trackingCode || targetId} updated to ${nextStatus}.`,
      data: updated
    });
  } catch (err) {
    next(err);
  }
});

// 6. GET, POST & PATCH /api/v1/alumni/connections — Peer Alumni Chapter Connections
router.get('/connections', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const actor = await resolveAlumniActor(tid, req.user);
    const isExec = EXECUTIVE_ROLES.includes(String(req.user?.role || '').toUpperCase());
    const store = readPersistentStore();
    const list = Array.isArray(store.alumniConnections?.[String(tid)])
      ? store.alumniConnections[String(tid)]
      : [];
    const scoped = isExec
      ? list
      : list.filter((c) => sameActorId(c.requesterId, actor.actorId) || sameActorId(c.targetAlumniId, actor.actorId));
    res.status(200).json({ success: true, count: scoped.length, data: scoped });
  } catch (err) {
    next(err);
  }
});

router.post('/connections', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const actor = await resolveAlumniActor(tid, req.user);
    const rawTarget = req.body?.targetAlumniId;
    const rawStr = rawTarget !== undefined && rawTarget !== null ? String(rawTarget).trim() : '';
    const note = String(req.body?.note || 'Connecting via the Alumni Network').trim().slice(0, 240);

    if (!rawStr || rawStr === 'NaN' || rawStr === '0' || rawStr.startsWith('-')) {
      return next(new AppError('Valid target alumnus ID is required.', 400));
    }
    const parsedNum = parsePositiveIntStrict(rawStr);
    const targetAlumniId = parsedNum ?? rawStr;

    if (sameActorId(targetAlumniId, actor.actorId)) {
      return next(new AppError('You cannot send an alumni connection request to yourself.', 400));
    }

    const { combined } = await loadTenantAlumniRecords(tid, req.user, actor);
    const target = combined.find((m) => sameActorId(m.userId, targetAlumniId));
    if (!target) {
      return next(new AppError('Target alumnus was not found in this institution directory.', 404));
    }
    if (actor.email && String(target.email || '').toLowerCase() === actor.email) {
      return next(new AppError('You cannot send an alumni connection request to yourself.', 400));
    }

    const store = readPersistentStore();
    const existingList = Array.isArray(store.alumniConnections?.[String(tid)])
      ? store.alumniConnections[String(tid)]
      : [];
    const duplicate = existingList.find(
      (c) =>
        c.status !== 'DECLINED' &&
        c.status !== 'CANCELLED' &&
        ((sameActorId(c.requesterId, actor.actorId) && sameActorId(c.targetAlumniId, target.userId)) ||
          (sameActorId(c.requesterId, target.userId) && sameActorId(c.targetAlumniId, actor.actorId)))
    );
    if (duplicate) {
      return next(new AppError(`A connection request with ${target.fullName} already exists (${duplicate.status}).`, 409));
    }

    const record = {
      id: `aconn_${Date.now()}_${Math.floor(100 + Math.random() * 899)}`,
      tenantId: tid,
      requesterId: actor.actorId,
      requesterName: actor.fullName,
      targetAlumniId: target.userId,
      targetName: target.fullName,
      targetBatch: target.completionBatch,
      note,
      status: 'PENDING',
      createdAt: new Date().toISOString()
    };

    writePersistentStore((curr) => {
      const list = Array.isArray(curr.alumniConnections?.[String(tid)])
        ? curr.alumniConnections[String(tid)]
        : [];
      return {
        ...curr,
        alumniConnections: {
          ...(curr.alumniConnections || {}),
          [String(tid)]: [record, ...list]
        }
      };
    });

    try {
      await prisma.auditLog.create({
        data: {
          tenantId: tid,
          userId: actor.dbUserId || null,
          action: 'ALUMNI_CONNECTION_REQUESTED',
          module: 'ALUMNI',
          details: `Alumnus (${actor.actorKey}) sent connection request to ${target.fullName} (${target.userId}).`
        }
      });
    } catch { }

    res.status(201).json({
      success: true,
      message: `Connection request sent to ${target.fullName}.`,
      data: record
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/connections/:id', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const actor = await resolveAlumniActor(tid, req.user);
    const isExec = EXECUTIVE_ROLES.includes(String(req.user?.role || '').toUpperCase());
    const targetId = String(req.params.id || '').trim();
    const nextStatus = String(req.body?.status || '').trim().toUpperCase();

    if (!['ACCEPTED', 'DECLINED', 'CANCELLED'].includes(nextStatus)) {
      return next(new AppError('Invalid connection status. Allowed: ACCEPTED, DECLINED, CANCELLED.', 400));
    }

    const store = readPersistentStore();
    const existingList = Array.isArray(store.alumniConnections?.[String(tid)])
      ? store.alumniConnections[String(tid)]
      : [];
    const current = existingList.find((c) => String(c.id) === targetId);
    if (!current) {
      return next(new AppError('Alumni connection request was not found.', 404));
    }

    const isRequester = sameActorId(current.requesterId, actor.actorId);
    const isRecipient = sameActorId(current.targetAlumniId, actor.actorId);
    if (!isExec) {
      if ((nextStatus === 'ACCEPTED' || nextStatus === 'DECLINED') && !isRecipient) {
        return next(new AppError('Only the invited alumnus may accept or decline this connection request.', 403));
      }
      if (nextStatus === 'CANCELLED' && !isRequester && !isRecipient) {
        return next(new AppError('You do not have permission to modify this alumni connection.', 403));
      }
    }

    let updated = null;
    writePersistentStore((curr) => {
      const list = Array.isArray(curr.alumniConnections?.[String(tid)])
        ? [...curr.alumniConnections[String(tid)]]
        : [];
      const pos = list.findIndex((c) => String(c.id) === targetId);
      if (pos >= 0) {
        updated = {
          ...list[pos],
          status: nextStatus,
          respondedBy: actor.fullName,
          updatedAt: new Date().toISOString()
        };
        list[pos] = updated;
      }
      return {
        ...curr,
        alumniConnections: {
          ...(curr.alumniConnections || {}),
          [String(tid)]: list
        }
      };
    });

    try {
      await prisma.auditLog.create({
        data: {
          tenantId: tid,
          userId: actor.dbUserId || null,
          action: 'ALUMNI_CONNECTION_UPDATED',
          module: 'ALUMNI',
          details: `Connection ${targetId} marked ${nextStatus} by ${actor.fullName}.`
        }
      });
    } catch { }

    res.status(200).json({
      success: true,
      message: `Alumni connection ${nextStatus.toLowerCase()}.`,
      data: updated
    });
  } catch (err) {
    next(err);
  }
});

// 7. GET, POST & DELETE /api/v1/alumni/reunions — Tenant-scoped Alumni Reunion & Mentorship Sessions
router.get('/reunions', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const store = readPersistentStore();
    const list = Array.isArray(store.alumniReunions?.[String(tid)])
      ? store.alumniReunions[String(tid)]
      : [];
    res.status(200).json({ success: true, count: list.length, data: list });
  } catch (err) {
    next(err);
  }
});

router.post('/reunions', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const actor = await resolveAlumniActor(tid, req.user);
    const topic = String(req.body?.topic || req.body?.title || '').trim();
    const startTimeRaw = req.body?.startTime;
    const category = String(req.body?.category || 'BATCH_REUNION').trim().toUpperCase();
    const durationRaw = req.body?.durationMinutes ?? req.body?.duration ?? 60;
    const durationMinutes = parseInt(String(durationRaw), 10);

    if (!topic || topic.length < 3) {
      return next(new AppError('Session topic is required (at least 3 characters).', 400));
    }
    const parsedStart = startTimeRaw ? new Date(startTimeRaw) : null;
    if (!parsedStart || Number.isNaN(parsedStart.getTime())) {
      return next(new AppError('Please provide a valid reunion start date and time.', 400));
    }
    if (!ALLOWED_REUNION_CATEGORIES.includes(category)) {
      return next(new AppError(`Invalid reunion category. Allowed: ${ALLOWED_REUNION_CATEGORIES.join(', ')}.`, 400));
    }
    if (Number.isNaN(durationMinutes) || durationMinutes < 15 || durationMinutes > 480) {
      return next(new AppError('Duration must be between 15 and 480 minutes.', 400));
    }

    const roomCode = `GBS-ALU-${Math.floor(100000 + Math.random() * 899999)}`;
    const record = {
      id: `areun_${Date.now()}_${Math.floor(100 + Math.random() * 899)}`,
      tenantId: tid,
      topic: topic.slice(0, 160),
      title: topic.slice(0, 160),
      category,
      startTime: parsedStart.toISOString(),
      durationMinutes,
      roomCode,
      meetingId: roomCode,
      hostUserId: actor.actorId,
      hostName: actor.fullName,
      status: 'SCHEDULED',
      createdAt: new Date().toISOString()
    };

    writePersistentStore((curr) => {
      const existing = Array.isArray(curr.alumniReunions?.[String(tid)])
        ? curr.alumniReunions[String(tid)]
        : [];
      return {
        ...curr,
        alumniReunions: {
          ...(curr.alumniReunions || {}),
          [String(tid)]: [record, ...existing].slice(0, 250)
        }
      };
    });

    try {
      await prisma.auditLog.create({
        data: {
          tenantId: tid,
          userId: actor.dbUserId || null,
          action: 'ALUMNI_REUNION_SCHEDULED',
          module: 'ALUMNI',
          details: `Scheduled alumni reunion "${record.topic}" (${record.category}, code ${record.roomCode}).`
        }
      });
    } catch { }

    res.status(201).json({
      success: true,
      message: `Alumni session "${record.topic}" scheduled (${record.roomCode}).`,
      data: record
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/reunions/:id', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const actor = await resolveAlumniActor(tid, req.user);
    const isExec = EXECUTIVE_ROLES.includes(String(req.user?.role || '').toUpperCase());
    const targetId = String(req.params.id || '').trim();

    const store = readPersistentStore();
    const list = Array.isArray(store.alumniReunions?.[String(tid)])
      ? store.alumniReunions[String(tid)]
      : [];
    const target = list.find((r) => String(r.id) === targetId);
    if (!target) {
      return next(new AppError('Alumni reunion session was not found.', 404));
    }
    if (!isExec && !sameActorId(target.hostUserId, actor.actorId)) {
      return next(new AppError('Only the session host or school leadership may cancel this reunion.', 403));
    }

    writePersistentStore((curr) => ({
      ...curr,
      alumniReunions: {
        ...(curr.alumniReunions || {}),
        [String(tid)]: (curr.alumniReunions?.[String(tid)] || []).filter((r) => String(r.id) !== targetId)
      }
    }));

    try {
      await prisma.auditLog.create({
        data: {
          tenantId: tid,
          userId: actor.dbUserId || null,
          action: 'ALUMNI_REUNION_CANCELLED',
          module: 'ALUMNI',
          details: `Cancelled alumni reunion "${target.topic}" (${target.id}).`
        }
      });
    } catch { }

    res.status(200).json({
      success: true,
      message: `Alumni reunion "${target.topic}" cancelled.`
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

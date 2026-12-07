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

function buildUserIndexNumber(user, savedProfile) {
  if (savedProfile?.indexNumber) return String(savedProfile.indexNumber).trim();
  const yr = savedProfile?.graduationYear || (user?.createdAt ? new Date(user.createdAt).getFullYear() : new Date().getFullYear());
  const idPad = String(user?.id || 1).padStart(4, '0');
  return `ALU-${yr}-${idPad}`;
}

async function loadTenantAlumniRecords(tid, currentUser = null) {
  const store = readPersistentStore();
  const savedProfilesMap = store.alumniProfiles?.[String(tid)] || {};
  let dbAlumni = [];
  let tenantRecord = null;
  let headmasterRecord = null;

  try {
    const [alumniUsers, tenant, leaders] = await Promise.all([
      prisma.user.findMany({
        where: { tenantId: tid, role: 'ALUMNI' },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          role: true,
          status: true,
          createdAt: true
        },
        orderBy: { id: 'asc' }
      }),
      prisma.tenant.findUnique({
        where: { id: tid },
        select: { id: true, name: true, code: true, subdomain: true }
      }),
      prisma.user.findMany({
        where: { tenantId: tid, role: { in: ['HEADMASTER', 'CHANCELLOR', 'PRINCIPAL', 'ADMIN', 'SUPER_ADMIN'] } },
        select: { id: true, firstName: true, lastName: true, role: true },
        take: 3
      })
    ]);
    if (Array.isArray(alumniUsers)) dbAlumni = alumniUsers;
    tenantRecord = tenant || null;
    headmasterRecord = leaders?.[0] || null;
  } catch {
    dbAlumni = [];
  }

  const byId = new Map();
  for (const u of dbAlumni) {
    const saved = savedProfilesMap[String(u.id)] || {};
    const fullName = `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email;
    const graduationYear = String(saved.graduationYear || (u.createdAt ? new Date(u.createdAt).getFullYear() : new Date().getFullYear()));
    const indexNumber = buildUserIndexNumber(u, saved);
    byId.set(Number(u.id), {
      userId: Number(u.id),
      fullName,
      email: u.email,
      phone: saved.phone || u.phone || '',
      indexNumber,
      graduationYear,
      completionBatch: saved.completionBatch || `Class of ${graduationYear}`,
      degreeAwarded: saved.degreeAwarded || 'Graduated Institutional Certification',
      classification: saved.classification || 'Verified Alumnus',
      cumulativeGpa: saved.cumulativeGpa !== undefined ? Number(saved.cumulativeGpa) : null,
      totalCreditsEarned: saved.totalCreditsEarned !== undefined ? Number(saved.totalCreditsEarned) : null,
      currentRole: saved.currentRole || 'Alumni Member',
      company: saved.company || '',
      city: saved.city || '',
      status: u.status === 'ACTIVE' ? 'VERIFIED GRADUATE' : String(u.status || 'VERIFIED GRADUATE')
    });
  }

  // Merge any persisted alumni profiles for this tenant (e.g., standby/local mode or cross-device profile saves)
  for (const [idKey, saved] of Object.entries(savedProfilesMap)) {
    const uid = Number(idKey);
    if (!uid || byId.has(uid) || !saved || typeof saved !== 'object') continue;
    const yr = String(saved.graduationYear || new Date().getFullYear());
    const idx = saved.indexNumber || `ALU-${yr}-${String(uid).padStart(4, '0')}`;
    byId.set(uid, {
      userId: uid,
      fullName: saved.fullName || saved.email || `Alumnus #${uid}`,
      email: saved.email || '',
      phone: saved.phone || '',
      indexNumber: idx,
      graduationYear: yr,
      completionBatch: saved.completionBatch || `Class of ${yr}`,
      degreeAwarded: saved.degreeAwarded || 'Institutional Graduation Record',
      classification: saved.classification || 'Verified Alumnus',
      cumulativeGpa: saved.cumulativeGpa !== undefined ? Number(saved.cumulativeGpa) : null,
      totalCreditsEarned: saved.totalCreditsEarned !== undefined ? Number(saved.totalCreditsEarned) : null,
      currentRole: saved.currentRole || 'Alumni Member',
      company: saved.company || '',
      city: saved.city || '',
      status: 'VERIFIED GRADUATE'
    });
  }

  // Always include the authenticated ALUMNI user for this tenant if not already in Prisma
  if (currentUser && String(currentUser.role || '').toUpperCase() === 'ALUMNI') {
    const uid = Number(currentUser.id);
    if (uid && !byId.has(uid)) {
      const saved = savedProfilesMap[String(uid)] || {};
      const fullName = `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.email || 'Graduated Scholar';
      const yr = String(saved.graduationYear || new Date().getFullYear());
      byId.set(uid, {
        userId: uid,
        fullName,
        email: currentUser.email || '',
        phone: saved.phone || currentUser.phone || '',
        indexNumber: buildUserIndexNumber(currentUser, saved),
        graduationYear: yr,
        completionBatch: saved.completionBatch || `Class of ${yr}`,
        degreeAwarded: saved.degreeAwarded || 'Institutional Graduation Record',
        classification: saved.classification || 'Verified Alumnus',
        cumulativeGpa: saved.cumulativeGpa !== undefined ? Number(saved.cumulativeGpa) : null,
        totalCreditsEarned: saved.totalCreditsEarned !== undefined ? Number(saved.totalCreditsEarned) : null,
        currentRole: saved.currentRole || 'Alumni Member',
        company: saved.company || '',
        city: saved.city || '',
        status: 'VERIFIED GRADUATE'
      });
    }
  }

  const combined = Array.from(byId.values());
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
    const uid = Number(req.user?.id);
    const role = String(req.user?.role || '').toUpperCase();
    const isExec = EXECUTIVE_ROLES.includes(role);

    const { combined, tenantRecord, headmasterRecord, store } = await loadTenantAlumniRecords(tid, req.user);
    const savedProfile = store.alumniProfiles?.[String(tid)]?.[String(uid)] || {};

    let ownRecord = combined.find((a) => Number(a.userId) === uid) || null;
    if (!ownRecord) {
      const fullName = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.email || 'Graduated Scholar';
      const yr = String(savedProfile.graduationYear || new Date().getFullYear());
      ownRecord = {
        userId: uid,
        fullName,
        email: req.user?.email || '',
        phone: savedProfile.phone || req.user?.phone || '',
        indexNumber: buildUserIndexNumber(req.user, savedProfile),
        graduationYear: yr,
        completionBatch: savedProfile.completionBatch || `Class of ${yr}`,
        degreeAwarded: savedProfile.degreeAwarded || 'Institutional Graduation Record',
        classification: savedProfile.classification || 'Verified Alumnus',
        cumulativeGpa: savedProfile.cumulativeGpa !== undefined ? Number(savedProfile.cumulativeGpa) : null,
        totalCreditsEarned: savedProfile.totalCreditsEarned !== undefined ? Number(savedProfile.totalCreditsEarned) : null,
        currentRole: savedProfile.currentRole || 'Alumni Member',
        company: savedProfile.company || '',
        city: savedProfile.city || '',
        status: 'VERIFIED GRADUATE'
      };
    }

    // Real tenant transcripts if saved for this alumnus
    const allTranscriptsMap = store.alumniTranscripts?.[String(tid)] || {};
    const transcripts = Array.isArray(allTranscriptsMap[String(uid)]) ? allTranscriptsMap[String(uid)] : [];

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
      isSelf: Number(m.userId) === uid
    }));

    const allRequests = Array.isArray(store.alumniTranscriptRequests?.[String(tid)])
      ? store.alumniTranscriptRequests[String(tid)]
      : [];
    const transcriptRequests = isExec
      ? allRequests
      : allRequests.filter((r) => Number(r.userId) === uid);

    const allConnections = Array.isArray(store.alumniConnections?.[String(tid)])
      ? store.alumniConnections[String(tid)]
      : [];
    const connections = isExec
      ? allConnections
      : allConnections.filter((c) => Number(c.requesterId) === uid || Number(c.targetAlumniId) === uid);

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
        connections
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
    const uid = Number(req.user?.id);
    const body = req.body || {};

    if (body.graduationYear !== undefined && body.graduationYear !== '') {
      const yr = parseInt(body.graduationYear, 10);
      if (Number.isNaN(yr) || yr < 1950 || yr > 2100) {
        return next(new AppError('Graduation year must be a valid four-digit year between 1950 and 2100.', 400));
      }
    }

    const patch = {};
    if (body.currentRole !== undefined) patch.currentRole = String(body.currentRole).trim().slice(0, 120);
    if (body.company !== undefined) patch.company = String(body.company).trim().slice(0, 140);
    if (body.city !== undefined) patch.city = String(body.city).trim().slice(0, 100);
    if (body.phone !== undefined) patch.phone = String(body.phone).trim().slice(0, 40);
    if (body.degreeAwarded !== undefined) patch.degreeAwarded = String(body.degreeAwarded).trim().slice(0, 140);
    if (body.graduationYear !== undefined && body.graduationYear !== '') {
      patch.graduationYear = String(parseInt(body.graduationYear, 10));
      patch.completionBatch = String(body.completionBatch || `Class of ${patch.graduationYear}`).trim().slice(0, 60);
    } else if (body.completionBatch !== undefined) {
      patch.completionBatch = String(body.completionBatch).trim().slice(0, 60);
    }

    let updatedRecord = null;
    const actorFullName = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.email || '';
    writePersistentStore((curr) => {
      const tMap = { ...(curr.alumniProfiles?.[String(tid)] || {}) };
      const existing = tMap[String(uid)] || {};
      updatedRecord = {
        ...existing,
        fullName: existing.fullName || actorFullName,
        email: existing.email || req.user?.email || '',
        ...patch,
        updatedAt: new Date().toISOString()
      };
      tMap[String(uid)] = updatedRecord;
      return {
        ...curr,
        alumniProfiles: {
          ...(curr.alumniProfiles || {}),
          [String(tid)]: tMap
        }
      };
    });

    if (patch.phone !== undefined && uid) {
      try {
        await prisma.user.update({
          where: { id: uid },
          data: { phone: patch.phone || null }
        });
      } catch { }
    }

    try {
      await prisma.auditLog.create({
        data: {
          tenantId: tid,
          userId: uid || null,
          action: 'ALUMNI_PROFILE_UPDATED',
          module: 'ALUMNI',
          details: `Alumnus #${uid} updated professional & chapter profile.`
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
    const indexNumber = String(req.body?.indexNumber || '').trim();
    const graduationYear = req.body?.graduationYear ? String(req.body.graduationYear).trim() : '';

    if (!indexNumber || indexNumber.length < 3) {
      return next(new AppError('Please provide a valid Alumni Index Number to verify.', 400));
    }

    const { combined } = await loadTenantAlumniRecords(tid, req.user);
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

// 4. POST /api/v1/alumni/recover-credential — Honest tenant-scoped credential lookup
router.post('/recover-credential', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const query = String(req.body?.query || '').trim().toLowerCase();
    if (!query || query.length < 3) {
      return next(new AppError('Please enter at least 3 characters of your registered full name or email address.', 400));
    }

    const { combined } = await loadTenantAlumniRecords(tid, req.user);
    const matched = combined.find(
      (m) =>
        String(m.fullName || '').toLowerCase().includes(query) ||
        String(m.email || '').toLowerCase() === query
    );

    if (!matched) {
      return res.status(404).json({
        success: false,
        message: `No registered graduate matched "${req.body.query}". Please verify your registered name or contact the School Registrar.`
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

// 5. GET & POST /api/v1/alumni/transcript-requests — Sealed official transcript requests
router.get('/transcript-requests', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const uid = Number(req.user?.id);
    const isExec = EXECUTIVE_ROLES.includes(String(req.user?.role || '').toUpperCase());
    const store = readPersistentStore();
    const list = Array.isArray(store.alumniTranscriptRequests?.[String(tid)])
      ? store.alumniTranscriptRequests[String(tid)]
      : [];
    const scoped = isExec ? list : list.filter((r) => Number(r.userId) === uid);
    res.status(200).json({ success: true, count: scoped.length, data: scoped });
  } catch (err) {
    next(err);
  }
});

router.post('/transcript-requests', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const uid = Number(req.user?.id);
    const recipientInstitution = String(req.body?.recipientInstitution || '').trim();
    const deliveryChannel = String(req.body?.deliveryChannel || 'OFFICIAL_DIGITAL_SEAL').trim().toUpperCase();
    const recipientEmail = String(req.body?.recipientEmail || '').trim();
    const purpose = String(req.body?.purpose || 'Academic / Employment Verification').trim();

    if (!recipientInstitution) {
      return next(new AppError('Recipient institution or employer name is required.', 400));
    }

    const actorName = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.email || 'Alumnus';
    const trackingCode = `TRQ-${new Date().getFullYear()}-${Date.now().toString().slice(-5)}${Math.floor(10 + Math.random() * 89)}`;
    const verificationDigest = `SHA256:${crypto
      .createHash('sha256')
      .update(`${tid}|${uid}|${trackingCode}|${recipientInstitution}`)
      .digest('hex')
      .slice(0, 20)
      .toUpperCase()}`;

    const record = {
      id: `trq_${Date.now()}`,
      tenantId: tid,
      userId: uid,
      requesterName: actorName,
      trackingCode,
      recipientInstitution,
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
          userId: uid || null,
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

// 6. GET & POST /api/v1/alumni/connections — Peer Alumni Chapter Connections
router.get('/connections', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const uid = Number(req.user?.id);
    const isExec = EXECUTIVE_ROLES.includes(String(req.user?.role || '').toUpperCase());
    const store = readPersistentStore();
    const list = Array.isArray(store.alumniConnections?.[String(tid)])
      ? store.alumniConnections[String(tid)]
      : [];
    const scoped = isExec
      ? list
      : list.filter((c) => Number(c.requesterId) === uid || Number(c.targetAlumniId) === uid);
    res.status(200).json({ success: true, count: scoped.length, data: scoped });
  } catch (err) {
    next(err);
  }
});

router.post('/connections', async (req, res, next) => {
  try {
    const tid = assertAlumniTenantScope(req);
    const uid = Number(req.user?.id);
    const targetAlumniId = parseInt(req.body?.targetAlumniId, 10);
    const note = String(req.body?.note || 'Connecting via the Alumni Network').trim().slice(0, 240);

    if (Number.isNaN(targetAlumniId) || targetAlumniId <= 0) {
      return next(new AppError('Valid target alumnus ID is required.', 400));
    }
    if (targetAlumniId === uid) {
      return next(new AppError('You cannot send an alumni connection request to yourself.', 400));
    }

    const { combined } = await loadTenantAlumniRecords(tid, req.user);
    const target = combined.find((m) => Number(m.userId) === targetAlumniId);
    if (!target) {
      return next(new AppError('Target alumnus was not found in this institution directory.', 404));
    }

    const store = readPersistentStore();
    const existingList = Array.isArray(store.alumniConnections?.[String(tid)])
      ? store.alumniConnections[String(tid)]
      : [];
    const duplicate = existingList.find(
      (c) =>
        (Number(c.requesterId) === uid && Number(c.targetAlumniId) === targetAlumniId) ||
        (Number(c.requesterId) === targetAlumniId && Number(c.targetAlumniId) === uid)
    );
    if (duplicate) {
      return next(new AppError(`A connection request with ${target.fullName} already exists (${duplicate.status}).`, 409));
    }

    const actorName = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.email || 'Alumnus';
    const record = {
      id: `aconn_${Date.now()}`,
      tenantId: tid,
      requesterId: uid,
      requesterName: actorName,
      targetAlumniId,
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
          userId: uid || null,
          action: 'ALUMNI_CONNECTION_REQUESTED',
          module: 'ALUMNI',
          details: `Alumnus #${uid} sent connection request to ${target.fullName} (#${targetAlumniId}).`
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

module.exports = router;

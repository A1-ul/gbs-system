'use strict';

const express = require('express');
const router = express.Router();
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');
const { readPersistentStore, writePersistentStore } = require('../../core/database/persistentStore');
const prisma = require('../../core/database/prisma.client');
const { AppError } = require('../../middleware/error.middleware');

const TEACHER_WRITE_ROLES = ['TEACHER', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'];
const SCHOOL_READ_ROLES = [...TEACHER_WRITE_ROLES, 'STUDENT', 'PARENT', 'SECRETARY', 'HR', 'ACCOUNTANT', 'STAFF'];
const PARENT_TEACHER_ROLES = [...TEACHER_WRITE_ROLES, 'PARENT'];

async function resolveParentLinkedIdentities(tenantId, user) {
  const tid = parseInt(tenantId, 10) || 1;
  const ids = new Set();
  const emails = new Set();
  const parentIds = new Set();
  const pid = parseInt(user?.id, 10);
  if (Number.isInteger(pid) && pid > 0) parentIds.add(pid);
  const uEmail = String(user?.email || '').trim().toLowerCase();
  if (uEmail) {
    try {
      const dbParents = await prisma.user.findMany({
        where: { tenantId: tid, email: { equals: uEmail, mode: 'insensitive' }, isDeleted: false },
        select: { id: true }
      });
      for (const p of dbParents) {
        if (Number.isInteger(Number(p.id)) && Number(p.id) > 0) parentIds.add(Number(p.id));
      }
    } catch { }
  }
  if (parentIds.size === 0) return { ids, emails };
  try {
    const links = await prisma.parentStudentLink.findMany({
      where: { tenantId: tid, parentId: { in: Array.from(parentIds) } },
      include: { student: { select: { id: true, email: true } } }
    });
    for (const l of links) {
      if (l.studentId) ids.add(String(l.studentId));
      if (l.student?.email) emails.add(String(l.student.email).trim().toLowerCase());
    }
  } catch { }
  return { ids, emails };
}

function getTenantBucket(store, tenantId) {
  const map = store && typeof store.teacherOpsByTenant === 'object' && store.teacherOpsByTenant
    ? store.teacherOpsByTenant
    : {};
  const key = String(tenantId || 1);
  const existing = map[key] && typeof map[key] === 'object' ? map[key] : {};
  return {
    profilesByUserId: existing.profilesByUserId && typeof existing.profilesByUserId === 'object' ? existing.profilesByUserId : {},
    manualWrittenExams: Array.isArray(existing.manualWrittenExams) ? existing.manualWrittenExams : [],
    publishedGrades: Array.isArray(existing.publishedGrades) ? existing.publishedGrades : [],
    submissionGrades: Array.isArray(existing.submissionGrades) ? existing.submissionGrades : [],
    transcriptRequests: Array.isArray(existing.transcriptRequests) ? existing.transcriptRequests : [],
    parentMessages: Array.isArray(existing.parentMessages) ? existing.parentMessages : [],
    archivedAssignments: Array.isArray(existing.archivedAssignments) ? existing.archivedAssignments : [],
    curriculumUpdates: Array.isArray(existing.curriculumUpdates) ? existing.curriculumUpdates : [],
    weeklyAttendanceArchives: Array.isArray(existing.weeklyAttendanceArchives) ? existing.weeklyAttendanceArchives : []
  };
}

function mutateTenantBucket(tenantId, mutator) {
  const key = String(tenantId || 1);
  let returnVal = null;
  writePersistentStore((curr) => {
    if (!curr.teacherOpsByTenant || typeof curr.teacherOpsByTenant !== 'object') {
      curr.teacherOpsByTenant = {};
    }
    const bucket = getTenantBucket(curr, key);
    returnVal = mutator(bucket, curr);
    curr.teacherOpsByTenant[key] = bucket;
    return curr;
  });
  return returnVal;
}

function emitTenantEvent(req, eventName, payload) {
  try {
    const io = req.app && typeof req.app.get === 'function' ? req.app.get('io') : null;
    if (io) {
      io.to(`tenant_${req.tenantId}`).emit(eventName, payload);
    }
  } catch { }
}

function resolveActorName(user) {
  if (!user) return 'Faculty Educator';
  const combined = `${user.firstName || ''} ${user.lastName || ''}`.trim();
  return combined || user.name || user.email || 'Faculty Educator';
}

router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

/* ============================================================================
   1. FACULTY PROFILE (CROSS-DEVICE PERSISTENCE + PRISMA SYNC)
============================================================================ */
router.get('/profile', restrictTo(...TEACHER_WRITE_ROLES), (req, res) => {
  const store = readPersistentStore();
  const bucket = getTenantBucket(store, req.tenantId);
  const uid = String(req.user?.id || req.user?.email || 'default');
  const saved = bucket.profilesByUserId[uid] || null;
  return res.status(200).json({
    status: 'success',
    data: {
      profile: saved || {
        fullName: resolveActorName(req.user),
        email: req.user?.email || '',
        phone: req.user?.phone || '',
        whatsapp: req.user?.phone || '',
        employeeId: req.user?.id ? `GBS-FAC-${req.user.id}` : '',
        position: req.user?.position || 'Faculty Educator',
        department: req.user?.department || 'Academic Faculty',
        qualifications: req.user?.highestQualification || '',
        officeLocation: '',
        officeHours: ''
      }
    }
  });
});

router.put('/profile', restrictTo(...TEACHER_WRITE_ROLES), async (req, res, next) => {
  const body = req.body || {};
  const uid = String(req.user?.id || req.user?.email || '');
  if (!uid) {
    return next(new AppError('Authenticated teacher identity is required to update profile.', 401));
  }
  const now = new Date().toISOString();
  const numericId = Number(req.user?.id);
  if (Number.isInteger(numericId) && numericId > 0) {
    try {
      const cleanFull = String(body.fullName || '').trim();
      const parts = cleanFull ? cleanFull.split(/\s+/) : [];
      if (parts.length > 0) {
        await prisma.user.update({
          where: { id: numericId },
          data: {
            firstName: parts[0],
            ...(parts.length > 1 ? { lastName: parts.slice(1).join(' ') } : {})
          }
        });
      }
      if (body.phone !== undefined && prisma.userRegistrationProfile) {
        await prisma.userRegistrationProfile.updateMany({
          where: { userId: numericId },
          data: { phone: String(body.phone || '').trim() }
        }).catch(() => { });
      }
    } catch { }
  }

  const savedProfile = {
    fullName: String(body.fullName || resolveActorName(req.user)).trim(),
    employeeId: String(body.employeeId || (req.user?.id ? `GBS-FAC-${req.user.id}` : '')).trim(),
    email: String(req.user?.email || body.email || '').trim(),
    phone: String(body.phone || '').trim(),
    whatsapp: String(body.whatsapp || body.phone || '').trim(),
    position: String(body.position || 'Faculty Educator').trim(),
    department: String(body.department || 'Academic Faculty').trim(),
    tier: String(body.tier || '').trim(),
    qualifications: String(body.qualifications || '').trim(),
    assignedClasses: Array.isArray(body.assignedClasses) ? body.assignedClasses : [],
    officeLocation: String(body.officeLocation || '').trim(),
    officeHours: String(body.officeHours || '').trim(),
    updatedAt: now
  };

  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.profilesByUserId[uid] = savedProfile;
  });

  return res.status(200).json({
    status: 'success',
    message: 'Faculty profile saved across all devices.',
    data: { profile: savedProfile }
  });
});

/* ============================================================================
   2. MANUAL WRITTEN EXAMS (NON-CBT — ZERO FABRICATED MARKS)
============================================================================ */
router.get('/manual-written-exams', restrictTo(...SCHOOL_READ_ROLES), async (req, res, next) => {
  try {
    const store = readPersistentStore();
    const bucket = getTenantBucket(store, req.tenantId);
    const role = String(req.user?.role || '').toUpperCase();
    if (role === 'STUDENT') {
      const uid = String(req.user?.id || '');
      const sid = String(req.user?.studentId || '');
      const uEmail = String(req.user?.email || '').trim().toLowerCase();
      const list = bucket.manualWrittenExams
        .filter((ex) => Boolean(ex.published))
        .map((ex) => {
          const ownEntries = (Array.isArray(ex.studentEntries) ? ex.studentEntries : []).filter((entry) => {
            const eid = String(entry?.studentId ?? '');
            const eMail = String(entry?.studentEmail || entry?.email || '').trim().toLowerCase();
            return (uid && eid === uid) || (sid && eid === sid) || (uEmail && eMail === uEmail);
          });
          return { ...ex, studentEntries: ownEntries };
        })
        .filter((ex) => ex.studentEntries.length > 0);
      return res.status(200).json({
        status: 'success',
        results: list.length,
        data: { records: list }
      });
    }
    if (role === 'PARENT') {
      const { ids, emails } = await resolveParentLinkedIdentities(req.tenantId, req.user);
      const list = bucket.manualWrittenExams
        .filter((ex) => Boolean(ex.published))
        .map((ex) => {
          const wardEntries = (Array.isArray(ex.studentEntries) ? ex.studentEntries : []).filter((entry) => {
            const eid = String(entry?.studentId ?? '');
            const eMail = String(entry?.studentEmail || entry?.email || '').trim().toLowerCase();
            return (eid && ids.has(eid)) || (eMail && emails.has(eMail));
          });
          return { ...ex, studentEntries: wardEntries };
        })
        .filter((ex) => ex.studentEntries.length > 0);
      return res.status(200).json({
        status: 'success',
        results: list.length,
        data: { records: list }
      });
    }
    return res.status(200).json({
      status: 'success',
      results: bucket.manualWrittenExams.length,
      data: { records: bucket.manualWrittenExams }
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/manual-written-exams', restrictTo(...TEACHER_WRITE_ROLES), (req, res, next) => {
  const body = req.body || {};
  const entries = Array.isArray(body.studentEntries) ? body.studentEntries : [];
  if (entries.length === 0) {
    return next(new AppError('At least one student entry is required to record written examination scores.', 400));
  }
  const scoredEntries = entries.filter((e) => e && e.rawMark !== null && e.rawMark !== undefined && e.rawMark !== '' && Number.isFinite(Number(e.rawMark)));
  if (Boolean(body.published) && scoredEntries.length === 0) {
    return next(new AppError('Enter at least one student mark before publishing written exam scores.', 400));
  }

  const now = new Date().toISOString();
  const record = {
    id: body.id || `MWRT-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    recordedBy: resolveActorName(req.user),
    recordedByUserId: req.user?.id || null,
    recordedAt: body.recordedAt || now,
    examMeta: body.examMeta || {},
    studentEntries: entries,
    published: Boolean(body.published),
    scoredCount: scoredEntries.length,
    unmarkedCount: entries.length - scoredEntries.length,
    totalStudents: entries.length,
    classAverage: scoredEntries.length > 0
      ? Math.round(scoredEntries.reduce((acc, s) => acc + Number(s.percentage || 0), 0) / scoredEntries.length)
      : null,
    updatedAt: now
  };

  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.manualWrittenExams = [record, ...bucket.manualWrittenExams.filter((r) => String(r.id) !== String(record.id))];
    if (record.published && scoredEntries.length > 0) {
      const pubGrades = scoredEntries.map((s) => ({
        id: `PUB-MWRT-${record.id}-${s.studentId}`,
        tenantId: req.tenantId,
        studentId: String(s.studentId),
        studentName: s.studentName,
        className: record.examMeta?.className || '',
        subjectName: record.examMeta?.subject || record.examMeta?.className || 'Written Exam',
        examTitle: record.examMeta?.title || 'Written Physical Examination',
        term: record.examMeta?.term || 'Current Term',
        teacherName: record.recordedBy,
        score: Number(s.percentage ?? s.rawMark),
        rawMark: Number(s.rawMark),
        maxMarks: Number(s.maxMarks || 100),
        grade: s.letterGrade || '',
        remarks: s.teacherRemarks || 'Marked on physical exam script.',
        publishedAt: now,
        status: 'RESULT_PUBLISHED'
      }));
      bucket.publishedGrades = [...pubGrades, ...bucket.publishedGrades].slice(0, 5000);
    }
  });

  emitTenantEvent(req, 'teacher:grades_published', { source: 'MANUAL_WRITTEN', recordId: record.id });
  return res.status(201).json({
    status: 'success',
    message: record.published
      ? `Written examination scores for ${scoredEntries.length} marked student(s) published across devices.`
      : `Written examination draft saved (${scoredEntries.length} marked, ${record.unmarkedCount} unmarked).`,
    data: { record }
  });
});

/* ============================================================================
   3. BATCH PUBLISHED GRADES (AI OMR SCANNER & CONTINUOUS ASSESSMENT)
============================================================================ */
router.get('/published-grades', restrictTo(...SCHOOL_READ_ROLES), async (req, res, next) => {
  try {
    const store = readPersistentStore();
    const bucket = getTenantBucket(store, req.tenantId);
    const role = String(req.user?.role || '').toUpperCase();
    const uid = String(req.user?.id || '');
    const sid = String(req.user?.studentId || '');
    const uEmail = String(req.user?.email || '').trim().toLowerCase();
    let list = bucket.publishedGrades;
    if (role === 'STUDENT') {
      list = bucket.publishedGrades.filter((g) => {
        const gid = String(g.studentId || '');
        const gEmail = String(g.studentEmail || g.email || '').trim().toLowerCase();
        return (uid && gid === uid) || (sid && gid === sid) || (uEmail && gEmail === uEmail);
      });
    } else if (role === 'PARENT') {
      const { ids, emails } = await resolveParentLinkedIdentities(req.tenantId, req.user);
      list = bucket.publishedGrades.filter((g) => {
        const gid = String(g.studentId || '');
        const gEmail = String(g.studentEmail || g.email || '').trim().toLowerCase();
        return (gid && ids.has(gid)) || (gEmail && emails.has(gEmail));
      });
    }
    return res.status(200).json({
      status: 'success',
      results: list.length,
      data: { grades: list }
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/published-grades', restrictTo(...TEACHER_WRITE_ROLES), (req, res, next) => {
  const grades = Array.isArray(req.body?.grades)
    ? req.body.grades
    : (req.body?.grade && typeof req.body.grade === 'object' ? [req.body.grade] : []);
  if (grades.length === 0) {
    return next(new AppError('At least one graded student entry is required to publish grades.', 400));
  }
  const now = new Date().toISOString();
  const teacherName = resolveActorName(req.user);
  const normalized = grades.map((g, idx) => ({
    ...g,
    id: g.id || `GRD-${Date.now()}-${idx}`,
    tenantId: req.tenantId,
    teacherName: g.teacherName || teacherName,
    teacherUserId: req.user?.id || null,
    publishedAt: g.publishedAt || now,
    status: 'RESULT_PUBLISHED'
  }));

  mutateTenantBucket(req.tenantId, (bucket) => {
    const incomingIds = new Set(normalized.map((g) => String(g.id)));
    bucket.publishedGrades = [
      ...normalized,
      ...bucket.publishedGrades.filter((existing) => !incomingIds.has(String(existing.id)))
    ].slice(0, 5000);
  });

  emitTenantEvent(req, 'teacher:grades_published', { source: 'BATCH_PUBLISH', count: normalized.length });
  return res.status(201).json({
    status: 'success',
    message: `Published ${normalized.length} graded student result(s) to server across all devices.`,
    data: { count: normalized.length, grades: normalized }
  });
});

/* ============================================================================
   4. HOMEWORK SUBMISSION GRADING LEDGER (FALLBACK FOR NON-NUMERIC SUBMISSIONS)
============================================================================ */
router.get('/submission-grades', restrictTo(...SCHOOL_READ_ROLES), async (req, res, next) => {
  try {
    const store = readPersistentStore();
    const bucket = getTenantBucket(store, req.tenantId);
    const role = String(req.user?.role || '').toUpperCase();
    const uid = String(req.user?.id || '');
    const sid = String(req.user?.studentId || '');
    const uEmail = String(req.user?.email || '').trim().toLowerCase();
    let list = bucket.submissionGrades;
    if (role === 'STUDENT') {
      list = bucket.submissionGrades.filter((s) => {
        const subSid = String(s?.studentId ?? '');
        const subEmail = String(s?.studentEmail || s?.email || '').trim().toLowerCase();
        return (uid && subSid === uid) || (sid && subSid === sid) || (uEmail && subEmail === uEmail);
      });
    } else if (role === 'PARENT') {
      const { ids, emails } = await resolveParentLinkedIdentities(req.tenantId, req.user);
      list = bucket.submissionGrades.filter((s) => {
        const subSid = String(s?.studentId ?? '');
        const subEmail = String(s?.studentEmail || s?.email || '').trim().toLowerCase();
        return (subSid && ids.has(subSid)) || (subEmail && emails.has(subEmail));
      });
    }
    return res.status(200).json({
      status: 'success',
      results: list.length,
      data: { submissions: list }
    });
  } catch (err) {
    return next(err);
  }
});

router.patch('/submission-grades/:id', restrictTo(...TEACHER_WRITE_ROLES), (req, res, next) => {
  const { id } = req.params;
  const score = Number(req.body?.score);
  if (!Number.isFinite(score) || score < 0) {
    return next(new AppError('A valid non-negative numeric score is required.', 400));
  }
  const now = new Date().toISOString();
  const graded = {
    ...(req.body?.fallbackSubmission && typeof req.body.fallbackSubmission === 'object' ? req.body.fallbackSubmission : {}),
    id: String(id),
    tenantId: req.tenantId,
    score,
    teacherRemarks: String(req.body?.teacherRemarks || req.body?.remarks || 'Verified and marked by course instructor.').trim(),
    gradedBy: resolveActorName(req.user),
    status: 'VERIFIED_AND_GRADED',
    verifiedAt: now,
    updatedAt: now
  };

  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.submissionGrades = [
      graded,
      ...bucket.submissionGrades.filter((s) => String(s.id) !== String(id))
    ];
  });

  emitTenantEvent(req, 'teacher:submission_graded', { submission: graded });
  return res.status(200).json({
    status: 'success',
    message: 'Student homework submission verified, graded, and persisted across devices.',
    data: { submission: graded }
  });
});

/* ============================================================================
   5. HEAD OF ACADEMICS TRANSCRIPT VETTING & RELEASE TO PARENT
============================================================================ */
router.get('/transcript-releases', restrictTo(...PARENT_TEACHER_ROLES), (req, res) => {
  const store = readPersistentStore();
  const tidKey = String(req.tenantId || 1);
  const bucket = getTenantBucket(store, req.tenantId);
  const parentReqs = Array.isArray(store?.parentOpsByTenant?.[tidKey]?.transcriptRequests)
    ? store.parentOpsByTenant[tidKey].transcriptRequests
    : [];
  const mergedMap = new Map();
  for (const r of [...bucket.transcriptRequests, ...parentReqs]) {
    if (!r) continue;
    const key = String(r.trackingNumber || r.id || '');
    if (!key) continue;
    const prev = mergedMap.get(key);
    if (!prev || (r.status === 'RELEASED_TO_PARENT' && prev.status !== 'RELEASED_TO_PARENT')) {
      mergedMap.set(key, r);
    }
  }
  const merged = Array.from(mergedMap.values()).sort(
    (a, b) => new Date(b.createdAt || b.requestedAt || 0).getTime() - new Date(a.createdAt || a.requestedAt || 0).getTime()
  );
  const role = String(req.user?.role || '').toUpperCase();
  const list = role === 'PARENT'
    ? merged.filter((t) =>
      String(t.parentUserId || '') === String(req.user?.id || '') ||
      (t.parentEmail && req.user?.email && String(t.parentEmail).toLowerCase() === String(req.user.email).toLowerCase())
    )
    : merged;
  return res.status(200).json({
    status: 'success',
    results: list.length,
    data: { requests: list }
  });
});

router.post('/transcript-releases', restrictTo(...PARENT_TEACHER_ROLES), (req, res, next) => {
  const body = req.body || {};
  const studentName = String(body.studentName || '').trim();
  if (!studentName) {
    return next(new AppError('Student name is required for transcript request.', 400));
  }
  const now = new Date().toISOString();
  const isParentCaller = String(req.user?.role || '').toUpperCase() === 'PARENT';
  const safeBody = { ...body };
  if (isParentCaller) {
    // STRICT ANTI-FORGERY: Parents cannot forge released status, verification seals, or Head of Academics sign-off
    delete safeBody.status;
    delete safeBody.releasedBy;
    delete safeBody.releasedAt;
    delete safeBody.verificationSeal;
  }
  const request = {
    ...safeBody,
    id: safeBody.id || `TRQ-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    studentName,
    parentUserId: req.user?.id || null,
    parentEmail: isParentCaller ? (req.user?.email || '') : (safeBody.parentEmail || req.user?.email || ''),
    status: isParentCaller ? 'PENDING_HEAD_OF_ACADEMICS_RELEASE' : (safeBody.status || 'PENDING_HEAD_OF_ACADEMICS_RELEASE'),
    createdAt: now,
    updatedAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.transcriptRequests = [request, ...bucket.transcriptRequests.filter((r) => String(r.id) !== String(request.id))];
  });
  return res.status(201).json({
    status: 'success',
    message: 'Transcript request recorded.',
    data: { request }
  });
});

router.patch('/transcript-releases/:id/release', restrictTo(...TEACHER_WRITE_ROLES), (req, res, next) => {
  const { id } = req.params;
  const now = new Date().toISOString();
  const actorName = resolveActorName(req.user);
  let released = null;

  mutateTenantBucket(req.tenantId, (bucket, curr) => {
    const tidKey = String(req.tenantId || 1);
    const idx = bucket.transcriptRequests.findIndex((r) => String(r.id) === String(id) || String(r.trackingNumber || '') === String(id));
    const pList = Array.isArray(curr?.parentOpsByTenant?.[tidKey]?.transcriptRequests)
      ? curr.parentOpsByTenant[tidKey].transcriptRequests
      : [];
    const pIdx = pList.findIndex((r) => String(r.id) === String(id) || String(r.trackingNumber || '') === String(id));
    const base = idx !== -1
      ? bucket.transcriptRequests[idx]
      : (pIdx !== -1
          ? pList[pIdx]
          : (req.body?.fallbackRequest ? { ...req.body.fallbackRequest, id: String(id), tenantId: req.tenantId } : null));
    if (!base) return;
    released = {
      ...base,
      status: 'RELEASED_TO_PARENT',
      releasedBy: `${actorName} (Head of Academics / Faculty)`,
      releasedAt: now,
      verificationSeal: `SEAL-ACAD-${Date.now().toString(36).toUpperCase()}`,
      updatedAt: now
    };
    if (idx !== -1) bucket.transcriptRequests[idx] = released;
    else bucket.transcriptRequests = [released, ...bucket.transcriptRequests];

    // Mirror release back into parentOpsByTenant so Parent Dashboard sees it immediately across devices
    if (!curr.parentOpsByTenant || typeof curr.parentOpsByTenant !== 'object') curr.parentOpsByTenant = {};
    const pBucket = curr.parentOpsByTenant[tidKey] && typeof curr.parentOpsByTenant[tidKey] === 'object'
      ? curr.parentOpsByTenant[tidKey]
      : { liveLocations: {}, transcriptRequests: [], archivedMeetingsByUser: {}, emergencyAlerts: [] };
    const existingPReqs = Array.isArray(pBucket.transcriptRequests) ? pBucket.transcriptRequests : [];
    const filteredPReqs = existingPReqs.filter(
      (r) => String(r.id) !== String(released.id) && (!released.trackingNumber || String(r.trackingNumber || '') !== String(released.trackingNumber))
    );
    curr.parentOpsByTenant[tidKey] = {
      ...pBucket,
      transcriptRequests: [released, ...filteredPReqs].slice(0, 500)
    };
  });

  if (!released) {
    return next(new AppError(`Transcript request ${id} not found for this institution.`, 404));
  }
  emitTenantEvent(req, 'teacher:transcript_released', { request: released });
  return res.status(200).json({
    status: 'success',
    message: 'Official academic transcript verified and released to Parent Portal across devices.',
    data: { request: released }
  });
});

/* ============================================================================
   6. PARENT <-> TEACHER DIRECT MESSAGES & REPLIES
============================================================================ */
router.get('/parent-messages', restrictTo(...PARENT_TEACHER_ROLES), (req, res) => {
  const store = readPersistentStore();
  const bucket = getTenantBucket(store, req.tenantId);
  const role = String(req.user?.role || '').toUpperCase();
  const list = role === 'PARENT'
    ? bucket.parentMessages.filter((m) =>
      String(m.parentUserId || '') === String(req.user?.id || '') ||
      (m.parentEmail && req.user?.email && String(m.parentEmail).toLowerCase() === String(req.user.email).toLowerCase())
    )
    : bucket.parentMessages;
  return res.status(200).json({
    status: 'success',
    results: list.length,
    data: { messages: list }
  });
});

router.post('/parent-messages', restrictTo(...PARENT_TEACHER_ROLES), (req, res, next) => {
  const body = req.body || {};
  const content = String(body.message || body.content || '').trim();
  if (!content) {
    return next(new AppError('Message content is required.', 400));
  }
  const now = new Date().toISOString();
  const isParentCaller = String(req.user?.role || '').toUpperCase() === 'PARENT';
  const safeBody = { ...body };
  if (isParentCaller) {
    // STRICT ANTI-FORGERY: Parents cannot forge faculty replies or replied status on creation
    delete safeBody.replies;
    delete safeBody.teacherReply;
    delete safeBody.repliedBy;
    delete safeBody.repliedAt;
    delete safeBody.status;
  }
  const msg = {
    ...safeBody,
    id: safeBody.id || `PMSG-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    parentUserId: req.user?.id || null,
    parentName: String((isParentCaller ? resolveActorName(req.user) : safeBody.parentName) || resolveActorName(req.user)).trim(),
    parentEmail: String((isParentCaller ? req.user?.email : safeBody.parentEmail) || req.user?.email || '').trim(),
    message: content,
    status: 'UNREAD',
    replies: isParentCaller ? [] : (Array.isArray(safeBody.replies) ? safeBody.replies : []),
    createdAt: now,
    updatedAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.parentMessages = [msg, ...bucket.parentMessages.filter((m) => String(m.id) !== String(msg.id))];
  });
  emitTenantEvent(req, 'teacher:parent_message_updated', { action: 'CREATED', message: msg });
  return res.status(201).json({
    status: 'success',
    message: 'Message delivered to faculty inbox.',
    data: { message: msg }
  });
});

router.patch('/parent-messages/:id/reply', restrictTo(...TEACHER_WRITE_ROLES), (req, res, next) => {
  const { id } = req.params;
  const replyText = String(req.body?.replyText || req.body?.reply || req.body?.message || '').trim();
  if (!replyText) {
    return next(new AppError('Reply message text is required.', 400));
  }
  const now = new Date().toISOString();
  const actorName = resolveActorName(req.user);
  let updated = null;

  mutateTenantBucket(req.tenantId, (bucket) => {
    const idx = bucket.parentMessages.findIndex((m) => String(m.id) === String(id));
    const base = idx !== -1
      ? bucket.parentMessages[idx]
      : (req.body?.fallbackMessage ? { ...req.body.fallbackMessage, id: String(id), tenantId: req.tenantId } : null);
    if (!base) return;
    const newReply = {
      id: `TREP-${Date.now().toString().slice(-6)}`,
      sender: 'TEACHER',
      senderName: actorName,
      text: replyText,
      repliedAt: now
    };
    updated = {
      ...base,
      status: 'REPLIED',
      teacherReply: replyText,
      repliedBy: actorName,
      repliedAt: now,
      replies: [...(Array.isArray(base.replies) ? base.replies : []), newReply],
      updatedAt: now
    };
    if (idx !== -1) bucket.parentMessages[idx] = updated;
    else bucket.parentMessages = [updated, ...bucket.parentMessages];
  });

  if (!updated) {
    return next(new AppError(`Parent message ${id} not found for this institution.`, 404));
  }
  emitTenantEvent(req, 'teacher:parent_message_updated', { action: 'REPLIED', message: updated });
  return res.status(200).json({
    status: 'success',
    message: 'Teacher reply persisted and synced to Parent Dashboard.',
    data: { message: updated }
  });
});

/* ============================================================================
   7. WORKSPACE STATE (ASSIGNMENT ARCHIVES, CURRICULUM UPDATES, ATTENDANCE ARCHIVES)
============================================================================ */
router.get('/workspace-state', restrictTo(...TEACHER_WRITE_ROLES), (req, res) => {
  const store = readPersistentStore();
  const bucket = getTenantBucket(store, req.tenantId);
  return res.status(200).json({
    status: 'success',
    data: {
      archivedAssignments: bucket.archivedAssignments,
      curriculumUpdates: bucket.curriculumUpdates,
      weeklyAttendanceArchives: bucket.weeklyAttendanceArchives,
      manualWrittenExams: bucket.manualWrittenExams,
      submissionGrades: bucket.submissionGrades
    }
  });
});

router.post('/assignment-archives', restrictTo(...TEACHER_WRITE_ROLES), (req, res, next) => {
  const items = Array.isArray(req.body?.assignments) ? req.body.assignments : (req.body?.assignment ? [req.body.assignment] : []);
  if (items.length === 0) {
    return next(new AppError('At least one assignment item is required to archive.', 400));
  }
  const now = new Date().toISOString();
  const stamped = items.map((a) => ({
    ...a,
    archivedBy: resolveActorName(req.user),
    archivedAt: a.archivedAt || now
  }));
  mutateTenantBucket(req.tenantId, (bucket) => {
    const ids = new Set(stamped.map((a) => String(a.id)));
    bucket.archivedAssignments = [
      ...stamped,
      ...bucket.archivedAssignments.filter((x) => !ids.has(String(x.id)))
    ];
  });
  return res.status(201).json({
    status: 'success',
    message: `Archived ${stamped.length} assignment(s) to server vault.`,
    data: { archived: stamped }
  });
});

router.delete('/assignment-archives/:id', restrictTo(...TEACHER_WRITE_ROLES), (req, res, next) => {
  const { id } = req.params;
  let removed = false;
  mutateTenantBucket(req.tenantId, (bucket) => {
    const before = bucket.archivedAssignments.length;
    bucket.archivedAssignments = bucket.archivedAssignments.filter((a) => String(a.id) !== String(id));
    removed = bucket.archivedAssignments.length < before;
  });
  if (!removed) {
    return next(new AppError(`Archived assignment '${id}' was not found in this institution's archive vault.`, 404));
  }
  return res.status(200).json({
    status: 'success',
    message: 'Assignment restored from archive vault.'
  });
});

router.post('/curriculum-updates', restrictTo(...TEACHER_WRITE_ROLES), (req, res, next) => {
  const body = req.body || {};
  if (!body.subjectName && !body.curriculumTitle && !body.blueprintId) {
    return next(new AppError('Curriculum update details are required.', 400));
  }
  const now = new Date().toISOString();
  const update = {
    ...body,
    id: body.id || `TCURR-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    updatedBy: resolveActorName(req.user),
    updatedAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.curriculumUpdates = [update, ...bucket.curriculumUpdates.slice(0, 199)];
  });
  return res.status(201).json({
    status: 'success',
    message: 'Curriculum update saved on server.',
    data: { update }
  });
});

router.post('/weekly-attendance-archives', restrictTo(...TEACHER_WRITE_ROLES), (req, res, next) => {
  const body = req.body || {};
  if (!body.id && !body.className && !body.weekLabel) {
    return next(new AppError('Weekly attendance archive payload is required.', 400));
  }
  const now = new Date().toISOString();
  const archive = {
    ...body,
    id: body.id || `TWK-${Date.now().toString().slice(-6)}`,
    tenantId: req.tenantId,
    archivedBy: resolveActorName(req.user),
    archivedAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.weeklyAttendanceArchives = [
      archive,
      ...bucket.weeklyAttendanceArchives.filter((a) => String(a.id) !== String(archive.id))
    ];
  });
  return res.status(201).json({
    status: 'success',
    message: 'Approved weekly attendance archived on server.',
    data: { archive }
  });
});

module.exports = router;

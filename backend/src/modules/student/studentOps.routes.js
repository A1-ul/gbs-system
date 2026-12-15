'use strict';

const express = require('express');
const router = express.Router();
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');
const { readPersistentStore, writePersistentStore } = require('../../core/database/persistentStore');
const prisma = require('../../core/database/prisma.client');
const { AppError } = require('../../middleware/error.middleware');

const STUDENT_OPS_ROLES = ['STUDENT', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'TEACHER', 'DEVELOPER'];

function getTenantBucket(store, tenantId) {
  const map = store && typeof store.studentOpsByTenant === 'object' && store.studentOpsByTenant
    ? store.studentOpsByTenant
    : {};
  const key = String(tenantId || 1);
  const existing = map[key] && typeof map[key] === 'object' ? map[key] : {};
  return {
    byStudentId: existing.byStudentId && typeof existing.byStudentId === 'object' ? existing.byStudentId : {},
    peerThreads: existing.peerThreads && typeof existing.peerThreads === 'object' ? existing.peerThreads : {},
    mentorshipRequests: Array.isArray(existing.mentorshipRequests) ? existing.mentorshipRequests : [],
    feeNoticeLogs: Array.isArray(existing.feeNoticeLogs) ? existing.feeNoticeLogs : [],
    publishedPastPapers: Array.isArray(existing.publishedPastPapers) ? existing.publishedPastPapers : [],
    reportWrapByTenant: existing.reportWrapByTenant || null
  };
}

function getStudentBucket(tenantBucket, userId) {
  const uid = String(userId || 'unknown');
  const prev = tenantBucket.byStudentId[uid] && typeof tenantBucket.byStudentId[uid] === 'object'
    ? tenantBucket.byStudentId[uid]
    : {};
  return {
    registeredCourses: Array.isArray(prev.registeredCourses) ? prev.registeredCourses : [],
    savedMeetings: Array.isArray(prev.savedMeetings) ? prev.savedMeetings : [],
    archivedPeerChats: Array.isArray(prev.archivedPeerChats) ? prev.archivedPeerChats : [],
    updatedAt: prev.updatedAt || null
  };
}

function mutateTenantBucket(tenantId, mutator) {
  const key = String(tenantId || 1);
  let returnVal = null;
  writePersistentStore((curr) => {
    if (!curr.studentOpsByTenant || typeof curr.studentOpsByTenant !== 'object') {
      curr.studentOpsByTenant = {};
    }
    const bucket = getTenantBucket(curr, key);
    returnVal = mutator(bucket, curr);
    curr.studentOpsByTenant[key] = bucket;
    return curr;
  });
  return returnVal;
}

function makePeerThreadKey(idA, idB) {
  const pair = [String(idA || '').trim(), String(idB || '').trim()].sort();
  return `${pair[0]}::${pair[1]}`;
}

function resolveActorName(user) {
  if (!user) return 'Enrolled Student';
  const combined = `${user.firstName || ''} ${user.lastName || ''}`.trim();
  return combined || user.name || user.email || 'Enrolled Student';
}

function emitTenantEvent(req, eventName, payload) {
  try {
    const io = req.app && typeof req.app.get === 'function' ? req.app.get('io') : null;
    if (io) {
      io.to(`tenant_${req.tenantId}`).emit(eventName, payload);
    }
  } catch { }
}

async function resolvePeerChatTarget(req, tid, rawPeerId, actionLabel = 'open a peer chat thread with') {
  const peerId = String(rawPeerId || '').trim();
  if (!peerId) {
    return { error: new AppError('peerId is required.', 400) };
  }
  const callerEmail = String(req.user?.email || '').trim().toLowerCase();
  const callerUsername = String(req.user?.username || '').trim().toLowerCase();
  const callerRoleLower = String(req.user?.role || '').trim().toLowerCase();
  const selfAliases = new Set(
    [
      String(req.user?.id || '').trim().toLowerCase(),
      String(req.user?.rawId || '').trim().toLowerCase(),
      String(req.user?.originalId || '').trim().toLowerCase(),
      String(req.user?.userId || '').trim().toLowerCase(),
      String(req.user?.studentId || '').trim().toLowerCase(),
      callerEmail,
      callerUsername,
      callerRoleLower ? `usr_${callerRoleLower}_master` : ''
    ].filter(Boolean)
  );
  const lowerPeer = peerId.toLowerCase();
  if (selfAliases.has(lowerPeer)) {
    return { error: new AppError(`Cannot ${actionLabel} yourself.`, 400) };
  }

  let numericPeerId = null;
  if (/^\d+$/.test(peerId)) {
    numericPeerId = parseInt(peerId, 10);
  } else {
    const codeMatch = peerId.match(/^GBS-STU-(\d+)-(\d+)$/i);
    if (codeMatch) {
      if (parseInt(codeMatch[1], 10) !== tid) {
        return { error: new AppError(`Peer user '${peerId}' was not found in your institution.`, 404) };
      }
      numericPeerId = parseInt(codeMatch[2], 10);
      if (selfAliases.has(String(numericPeerId))) {
        return { error: new AppError(`Cannot ${actionLabel} yourself.`, 400) };
      }
    }
  }

  let peerUser = null;
  if (numericPeerId !== null) {
    peerUser = await prisma.user.findFirst({
      where: { id: numericPeerId, tenantId: tid, isDeleted: false },
      select: { id: true, email: true }
    }).catch(() => null);
  } else {
    peerUser = await prisma.user.findFirst({
      where: {
        tenantId: tid,
        isDeleted: false,
        OR: [
          { username: { equals: peerId, mode: 'insensitive' } },
          { email: { equals: peerId, mode: 'insensitive' } }
        ]
      },
      select: { id: true, email: true }
    }).catch(() => null);
  }

  if (!peerUser) {
    return { error: new AppError(`Peer user '${peerId}' was not found in your institution.`, 404) };
  }
  if (
    selfAliases.has(String(peerUser.id)) ||
    (callerEmail && String(peerUser.email || '').trim().toLowerCase() === callerEmail)
  ) {
    return { error: new AppError(`Cannot ${actionLabel} yourself.`, 400) };
  }
  return { peerId: String(peerUser.id), peerUser };
}

router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

/* ============================================================================
   1. STUDENT WORKSPACE BOOTSTRAP (REAL ENROLLMENT, CLASSMATES, ALUMNI, PERSISTED STATE)
============================================================================ */
router.get('/workspace', restrictTo(...STUDENT_OPS_ROLES), async (req, res, next) => {
  try {
    const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    const uid = Number(req.user?.id);
    const callerEmail = String(req.user?.email || '').trim().toLowerCase();
    const store = readPersistentStore();
    const tenantBucket = getTenantBucket(store, tid);
    const stuBucket = getStudentBucket(tenantBucket, req.user?.id);

    let effectiveDbUserId = Number.isInteger(uid) && uid > 0 ? uid : null;
    if (callerEmail) {
      try {
        const dbSelf = await prisma.user.findFirst({
          where: { tenantId: tid, email: { equals: callerEmail, mode: 'insensitive' }, isDeleted: false },
          select: { id: true }
        });
        if (dbSelf?.id) effectiveDbUserId = dbSelf.id;
      } catch { }
    }

    let enrolledClassName = '';
    let enrolledClassCode = '';
    let enrolledClassId = null;
    let studentCode = req.user?.studentId || req.user?.admissionNumber || (Number.isInteger(effectiveDbUserId) ? `GBS-STU-${tid}-${effectiveDbUserId}` : 'GBS-STU');
    let classmates = [];
    let alumniDirectory = [];
    let subjects = [];

    if (Number.isInteger(effectiveDbUserId) && effectiveDbUserId > 0) {
      try {
        const enrollment = await prisma.classEnrollment.findFirst({
          where: { tenantId: tid, studentId: effectiveDbUserId, status: 'ACTIVE' },
          include: { class: true },
          orderBy: { id: 'desc' }
        });
        if (enrollment?.class) {
          enrolledClassName = enrollment.class.name || '';
          enrolledClassCode = enrollment.class.code || '';
          enrolledClassId = enrollment.class.id;
        }
      } catch { }
    }

    try {
      const dbStudents = await prisma.user.findMany({
        where: { tenantId: tid, role: 'STUDENT', isDeleted: false },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          studentEnrollments: {
            where: { status: 'ACTIVE' },
            include: { class: { select: { name: true, code: true } } },
            take: 1
          }
        },
        take: 120,
        orderBy: { id: 'asc' }
      });

      const photoMap = store.userIdCardPhotos && typeof store.userIdCardPhotos === 'object' ? store.userIdCardPhotos : {};
      classmates = dbStudents
        .filter((s) => {
          if (Number(s.id) === uid || (effectiveDbUserId && Number(s.id) === effectiveDbUserId)) return false;
          if (callerEmail && String(s.email || '').trim().toLowerCase() === callerEmail) return false;
          return true;
        })
        .map((s) => {
          const activeCls = s.studentEnrollments?.[0]?.class || null;
          const idxCode = `GBS-STU-${tid}-${s.id}`;
          return {
            id: String(s.id),
            userId: s.id,
            studentId: idxCode,
            indexNumber: idxCode,
            firstName: s.firstName || 'Student',
            lastName: s.lastName || '',
            currentClass: activeCls?.name || 'Enrolled Cohort',
            classCode: activeCls?.code || 'COHORT',
            // Strict student privacy: never expose fellow minors' personal phone numbers in peer directory
            registeredMobile: '',
            photo: photoMap[`${tid}_${s.id}`]?.photoDataUrl || null
          };
        });
    } catch { }

    try {
      const dbAlumni = await prisma.user.findMany({
        where: { tenantId: tid, role: 'ALUMNI', isDeleted: false },
        select: { id: true, firstName: true, lastName: true, createdAt: true },
        take: 60,
        orderBy: { id: 'desc' }
      });
      alumniDirectory = dbAlumni.map((a) => ({
        id: String(a.id),
        userId: a.id,
        name: `${a.firstName || ''} ${a.lastName || ''}`.trim() || 'Graduate Alumnus',
        // Privacy-safe directory: do not broadcast personal alumni emails to students
        graduatingYear: new Date(a.createdAt || Date.now()).getFullYear(),
        degree: 'Institutional Graduate',
        program: 'Verified Alumni Member',
        careerPlacement: 'GBS Alumni Network',
        alumniChapter: 'Institutional Alumni Chapter'
      }));
    } catch { }

    try {
      const dbSubjects = await prisma.subject.findMany({
        where: {
          class: { tenantId: tid },
          ...(enrolledClassId ? { classId: enrolledClassId } : {})
        },
        include: {
          class: { select: { id: true, name: true, code: true } }
        },
        take: 60,
        orderBy: { id: 'asc' }
      });
      subjects = dbSubjects.map((sub) => ({
        id: sub.id,
        code: sub.code || `SUB-${sub.id}`,
        title: sub.name || 'Academic Subject',
        credits: 3,
        instructor: 'Assigned Subject Faculty',
        schedule: sub.class?.name || 'Regular Term Timetable',
        hall: sub.class?.code || 'Assigned Classroom',
        type: 'Core Curriculum',
        materials: []
      }));
    } catch { }

    const photoMap = store.userIdCardPhotos && typeof store.userIdCardPhotos === 'object' ? store.userIdCardPhotos : {};
    const emailPhotoKey = `${tid}_${String(req.user?.email || '').trim().toLowerCase()}`;
    const idPhotoKey = `${tid}_${String(req.user?.id || '').trim()}`;
    const savedPhoto = photoMap[emailPhotoKey]?.photoDataUrl || photoMap[idPhotoKey]?.photoDataUrl || null;

    const myMentorshipRequests = tenantBucket.mentorshipRequests.filter(
      (r) => String(r.studentUserId || '') === String(req.user?.id || '')
    );

    return res.status(200).json({
      status: 'success',
      data: {
        studentId: req.user?.id,
        studentCode,
        fullName: resolveActorName(req.user),
        enrolledClassId,
        enrolledClassName,
        enrolledClassCode,
        savedPhoto,
        registeredCourses: stuBucket.registeredCourses,
        savedMeetings: stuBucket.savedMeetings,
        archivedPeerChats: stuBucket.archivedPeerChats,
        mentorshipRequests: myMentorshipRequests,
        enrolledPeers: classmates,
        alumniDirectory,
        availableCourses: subjects,
        publishedPastPapers: tenantBucket.publishedPastPapers,
        reportWrapInfo: tenantBucket.reportWrapByTenant
      }
    });
  } catch (err) {
    return next(err);
  }
});

/* ============================================================================
   2. SAVE REGISTERED COURSES (CROSS-DEVICE)
============================================================================ */
router.put('/registered-courses', restrictTo(...STUDENT_OPS_ROLES), (req, res, next) => {
  const courses = req.body?.courses;
  if (!Array.isArray(courses)) {
    return next(new AppError('courses array is required.', 400));
  }
  const clean = [...new Set(courses.map((c) => String(c || '').trim()).filter(Boolean))].slice(0, 30);
  const now = new Date().toISOString();
  mutateTenantBucket(req.tenantId, (bucket) => {
    const uid = String(req.user?.id || 'unknown');
    const prev = getStudentBucket(bucket, uid);
    bucket.byStudentId[uid] = { ...prev, registeredCourses: clean, updatedAt: now };
  });
  return res.status(200).json({
    status: 'success',
    message: 'Course registration saved across devices.',
    data: { registeredCourses: clean }
  });
});

/* ============================================================================
   3. SAVE LEARNING MEETING REFERENCES (CROSS-DEVICE)
============================================================================ */
router.put('/saved-meetings', restrictTo(...STUDENT_OPS_ROLES), (req, res, next) => {
  const meetings = req.body?.meetings;
  if (!Array.isArray(meetings)) {
    return next(new AppError('meetings array is required.', 400));
  }
  const clean = meetings.slice(0, 100);
  const now = new Date().toISOString();
  mutateTenantBucket(req.tenantId, (bucket) => {
    const uid = String(req.user?.id || 'unknown');
    const prev = getStudentBucket(bucket, uid);
    bucket.byStudentId[uid] = { ...prev, savedMeetings: clean, updatedAt: now };
  });
  return res.status(200).json({
    status: 'success',
    message: 'Saved learning references updated.',
    data: { savedMeetings: clean }
  });
});

/* ============================================================================
   4. REAL STUDENT-TO-STUDENT PEER CHAT (TENANT-SCOPED, NO SIMULATED BOT)
============================================================================ */
router.get('/peer-chats/:peerId', restrictTo(...STUDENT_OPS_ROLES), async (req, res, next) => {
  try {
    const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    const resolved = await resolvePeerChatTarget(req, tid, req.params.peerId, 'open a peer chat thread with');
    if (resolved.error) return next(resolved.error);
    const peerId = resolved.peerId;
    const store = readPersistentStore();
    const bucket = getTenantBucket(store, tid);
    const key = makePeerThreadKey(req.user?.id, peerId);
    const messages = Array.isArray(bucket.peerThreads[key]) ? bucket.peerThreads[key] : [];
    return res.status(200).json({
      status: 'success',
      results: messages.length,
      data: { threadKey: key, messages }
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/peer-chats/:peerId/messages', restrictTo(...STUDENT_OPS_ROLES), async (req, res, next) => {
  try {
    const text = String(req.body?.text || '').trim();
    const attachment = req.body?.attachment && typeof req.body.attachment === 'object' ? req.body.attachment : null;
    const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    const resolved = await resolvePeerChatTarget(req, tid, req.params.peerId, 'send a peer message to');
    if (resolved.error) return next(resolved.error);
    const peerId = resolved.peerId;
    if (!text && !attachment) {
      return next(new AppError('Message text or attachment is required.', 400));
    }

    const now = new Date();
    const msg = {
      id: `PCHAT-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
      tenantId: tid,
      senderUserId: String(req.user?.id || ''),
      senderName: resolveActorName(req.user),
      recipientUserId: peerId,
      text: text || (attachment ? `[Attached File: ${attachment.name || 'Document'}]` : ''),
      attachment: attachment ? {
        name: String(attachment.name || 'Attachment').slice(0, 180),
        type: String(attachment.type || '').slice(0, 80),
        size: attachment.size || null
      } : null,
      timestamp: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      createdAt: now.toISOString()
    };

    const key = makePeerThreadKey(req.user?.id, peerId);
    let threadMessages = [];
    mutateTenantBucket(tid, (bucket) => {
      const prev = Array.isArray(bucket.peerThreads[key]) ? bucket.peerThreads[key] : [];
      threadMessages = [...prev, msg].slice(-200);
      bucket.peerThreads[key] = threadMessages;
    });

    emitTenantEvent(req, 'student:peer_chat_message', { threadKey: key, message: msg });
    return res.status(201).json({
      status: 'success',
      message: 'Peer message sent and saved.',
      data: { message: msg, messages: threadMessages }
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/peer-chats/archive', restrictTo(...STUDENT_OPS_ROLES), (req, res, next) => {
  const body = req.body || {};
  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (messages.length === 0) {
    return next(new AppError('At least one message is required to archive a peer chat.', 400));
  }
  const now = new Date();
  const archiveItem = {
    id: body.id || `ARCH-CHAT-${Date.now()}`,
    peerName: String(body.peerName || 'Classmate').trim(),
    peerIndex: String(body.peerIndex || '').trim(),
    peerClass: String(body.peerClass || 'Class').trim(),
    peerPhone: String(body.peerPhone || '—').trim(),
    archivedAt: body.archivedAt || now.toLocaleString(),
    archivedAtIso: now.toISOString(),
    messageCount: messages.length,
    messages: messages.slice(-200)
  };
  let updatedArchives = [];
  mutateTenantBucket(req.tenantId, (bucket) => {
    const uid = String(req.user?.id || 'unknown');
    const prev = getStudentBucket(bucket, uid);
    updatedArchives = [archiveItem, ...prev.archivedPeerChats].slice(0, 50);
    bucket.byStudentId[uid] = { ...prev, archivedPeerChats: updatedArchives, updatedAt: now.toISOString() };
  });
  return res.status(201).json({
    status: 'success',
    message: 'Study chat archived across devices.',
    data: { archive: archiveItem, archivedPeerChats: updatedArchives }
  });
});

/* ============================================================================
   5. ALUMNI MENTORSHIP REQUESTS (REAL SERVER PERSISTENCE)
============================================================================ */
router.post('/mentorship-requests', restrictTo(...STUDENT_OPS_ROLES), (req, res, next) => {
  const body = req.body || {};
  const alumnusName = String(body.alumnusName || '').trim();
  const careerTrack = String(body.careerTrack || '').trim();
  const notes = String(body.notes || '').trim();
  if (!alumnusName) {
    return next(new AppError('Target alumnus name is required.', 400));
  }
  if (!notes && !careerTrack) {
    return next(new AppError('Please provide a career track or personal statement for your mentor.', 400));
  }
  const now = new Date().toISOString();
  const record = {
    id: `MNT-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
    tenantId: req.tenantId,
    studentUserId: req.user?.id || null,
    studentName: resolveActorName(req.user),
    studentEmail: req.user?.email || '',
    alumnusId: body.alumnusId || null,
    alumnusName,
    alumnusEmail: String(body.alumnusEmail || '').trim(),
    careerTrack: careerTrack || 'Academic & Career Guidance',
    notes,
    status: 'SUBMITTED',
    createdAt: now
  };
  mutateTenantBucket(req.tenantId, (bucket) => {
    bucket.mentorshipRequests = [record, ...bucket.mentorshipRequests].slice(0, 300);
  });
  emitTenantEvent(req, 'alumni:mentorship_requested', { request: record });
  return res.status(201).json({
    status: 'success',
    message: `Mentorship invitation recorded and routed to ${alumnusName}.`,
    data: { request: record }
  });
});

/* ============================================================================
   6. REAL PARENT FEE SETTLEMENT NOTIFICATION (PERSISTED TO COMMUNICATION & STORE)
============================================================================ */
router.post('/notify-parent-fees', restrictTo(...STUDENT_OPS_ROLES), async (req, res, next) => {
  try {
    const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    const rawAmount = req.body?.outstandingAmount ?? 0;
    const outstandingAmount = Number(rawAmount);
    if (!Number.isFinite(outstandingAmount) || outstandingAmount < 0) {
      return next(new AppError('outstandingAmount must be a valid non-negative number.', 400));
    }
    const currencyCode = String(req.body?.currencyCode || 'GHS').trim().toUpperCase();
    const stuName = resolveActorName(req.user);
    const now = new Date().toISOString();

    let linkedParents = [];
    if (Number.isInteger(Number(req.user?.id))) {
      try {
        const links = await prisma.parentStudentLink.findMany({
          where: { tenantId: tid, studentId: Number(req.user.id) },
          include: { parent: { select: { id: true, firstName: true, lastName: true, email: true } } }
        });
        linkedParents = links.map((l) => l.parent).filter(Boolean);
      } catch { }
    }

    const notice = {
      id: `FEENOTICE-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
      tenantId: tid,
      studentUserId: req.user?.id || null,
      studentName: stuName,
      outstandingAmount,
      currencyCode,
      linkedParentCount: linkedParents.length,
      linkedParentIds: linkedParents.map((p) => p.id),
      message: `${stuName} requested immediate fee settlement for outstanding balance of ${currencyCode} ${outstandingAmount.toFixed(2)} to unlock academic report card and course registration.`,
      status: 'DISPATCHED',
      createdAt: now
    };

    mutateTenantBucket(tid, (bucket, fullStore) => {
      bucket.feeNoticeLogs = [notice, ...bucket.feeNoticeLogs].slice(0, 300);
      if (!Array.isArray(fullStore.communicationMessages)) fullStore.communicationMessages = [];
      fullStore.communicationMessages = [
        {
          id: `msg_${Date.now()}_feenotice`,
          tenantId: tid,
          senderId: req.user?.id || 1,
          senderName: stuName,
          senderRole: 'STUDENT',
          recipientType: 'PARENT',
          recipientId: linkedParents[0]?.id || null,
          subject: 'Student Fee Settlement Request',
          content: notice.message,
          priority: 'HIGH',
          status: 'DELIVERED',
          createdAt: now
        },
        ...fullStore.communicationMessages
      ].slice(0, 1000);
    });

    emitTenantEvent(req, 'student:fee_settlement_requested', { notice });
    return res.status(201).json({
      status: 'success',
      message: linkedParents.length > 0
        ? `Fee settlement alert delivered to ${linkedParents.length} linked parent/guardian account(s) and recorded in the school ledger.`
        : 'Fee settlement request logged to your Parent & School Finance inbox.',
      data: { notice }
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;

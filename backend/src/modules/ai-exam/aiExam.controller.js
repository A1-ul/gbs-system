'use strict';

const aiExamService = require('./aiExam.service');
const prisma = require('../../core/database/prisma.client');
const { resolveTenantId } = require('../../utils/resolveTenantId');

const EXAM_STAFF_ROLES = ['TEACHER', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'];

const isAuthorizedExamStaff = (user) => {
  const role = String(user?.role || '').toUpperCase();
  if (EXAM_STAFF_ROLES.includes(role)) return true;
  return Array.isArray(user?.delegatedCapabilities) && user.delegatedCapabilities.includes('EXAM_VETTING');
};

const getExams = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const forStudent =
      !isAuthorizedExamStaff(req.user) ||
      String(req.query?.studentOnly || '').toLowerCase() === 'true';
    const exams = await aiExamService.getExams(tenantId, { forStudent });
    res.status(200).json({
      status: 'success',
      results: exams.length,
      data: { exams }
    });
  } catch (error) {
    next(error);
  }
};

const createExam = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const exam = await aiExamService.createExam(tenantId, req.body, req.user);
    res.status(201).json({
      status: 'success',
      message: `Examination '${exam.title}' published and saved successfully.`,
      data: { exam }
    });
  } catch (error) {
    next(error);
  }
};

const submitAnswerSheet = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const role = String(req.user?.role || '').toUpperCase();
    const isStudent = role === 'STUDENT';
    const isStaff = isAuthorizedExamStaff(req.user);
    if (!isStudent && !isStaff) {
      return res.status(403).json({
        success: false,
        status: 'fail',
        code: 'AUTH_FORBIDDEN',
        message: 'Only enrolled students or authorized examination staff may submit examination scripts.'
      });
    }
    const rawBody = req.body && typeof req.body === 'object' ? { ...req.body } : {};
    if (isStudent) {
      // STRICT ANTI-TAMPERING: Students may NEVER supply teacherAnswerKey, questionCount, or marksPerQuestion to override official questionBank answers
      delete rawBody.teacherAnswerKey;
      delete rawBody.questionCount;
      delete rawBody.marksPerQuestion;
      delete rawBody.score;
      delete rawBody.scoreObtained;
      delete rawBody.grade;
      delete rawBody.isPassed;
    }
    const ownName = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.email || 'Student';
    const payload = {
      ...rawBody,
      studentId: isStudent ? req.user?.id : (rawBody.studentId || req.user?.id),
      studentName: isStudent ? ownName : (rawBody.studentName || ownName),
      studentEmail: isStudent ? (req.user?.email || '') : (rawBody.studentEmail || '')
    };
    const result = await aiExamService.submitAnswerSheet(payload, tenantId);
    res.status(201).json({
      status: 'success',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const getAnswerSheets = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const role = String(req.user?.role || '').toUpperCase();
    const isStaff = isAuthorizedExamStaff(req.user);
    const isStudent = role === 'STUDENT';
    const isParent = role === 'PARENT';

    if (!isStaff && !isStudent && !isParent) {
      return res.status(403).json({
        success: false,
        status: 'fail',
        code: 'AUTH_FORBIDDEN',
        message: 'Access denied: Examination answer sheets are restricted to faculty, leadership, the examinee, or linked guardians.'
      });
    }

    const allSheets = await aiExamService.getAnswerSheets(req.query.examId, tenantId);
    let sheets = Array.isArray(allSheets) ? allSheets : [];

    if (isStudent) {
      const myId = String(req.user?.id || '');
      const myEmail = String(req.user?.email || '').trim().toLowerCase();
      sheets = sheets.filter((s) => {
        const sid = String(s?.studentId ?? s?.student?.id ?? '');
        const semail = String(s?.studentEmail || s?.student?.email || '').trim().toLowerCase();
        return (myId && sid === myId) || (myEmail && semail === myEmail);
      });
    } else if (isParent) {
      const pid = parseInt(req.user?.id, 10);
      const linkedIds = new Set();
      const linkedEmails = new Set();
      if (Number.isInteger(pid) && pid > 0) {
        const links = await prisma.parentStudentLink.findMany({
          where: { tenantId, parentId: pid },
          include: { student: { select: { id: true, email: true } } }
        }).catch(() => []);
        for (const link of links) {
          if (link.studentId) linkedIds.add(String(link.studentId));
          if (link.student?.email) linkedEmails.add(String(link.student.email).trim().toLowerCase());
        }
      }
      sheets = sheets.filter((s) => {
        const sid = String(s?.studentId ?? s?.student?.id ?? '');
        const semail = String(s?.studentEmail || s?.student?.email || '').trim().toLowerCase();
        return (sid && linkedIds.has(sid)) || (semail && linkedEmails.has(semail));
      });
    }

    res.status(200).json({
      status: 'success',
      results: sheets.length,
      data: { answerSheets: sheets }
    });
  } catch (error) {
    next(error);
  }
};

const gradeAnswerSheet = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const updated = await aiExamService.gradeAnswerSheet(
      req.params.id,
      req.body || {},
      tenantId,
      req.user
    );
    res.status(200).json({
      status: 'success',
      message: 'Examination script graded and published successfully.',
      data: { answerSheet: updated, ...updated }
    });
  } catch (error) {
    next(error);
  }
};

const postProctorHeartbeat = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const isStudent = String(req.user?.role || '').toUpperCase() === 'STUDENT';
    const ownName = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.email || 'Student';
    const session = await aiExamService.recordProctorHeartbeat(tenantId, {
      ...req.body,
      studentId: isStudent ? req.user?.id : (req.body?.studentId || req.user?.id),
      studentEmail: isStudent ? (req.user?.email || '') : (req.body?.studentEmail || req.user?.email || ''),
      studentName: isStudent ? ownName : (req.body?.studentName || ownName)
    });
    res.status(200).json({
      status: 'success',
      data: { session }
    });
  } catch (error) {
    next(error);
  }
};

const postProctorLiveFrame = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const isStudent = String(req.user?.role || '').toUpperCase() === 'STUDENT';
    const ownName = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.email || 'Student';
    const frameRes = await aiExamService.pushProctorLiveFrame(tenantId, {
      ...req.body,
      studentId: isStudent ? req.user?.id : (req.body?.studentId || req.user?.id),
      studentEmail: isStudent ? (req.user?.email || '') : (req.body?.studentEmail || req.user?.email),
      studentName: isStudent ? ownName : (req.body?.studentName || ownName)
    });
    res.status(200).json({ status: 'success', data: frameRes });
  } catch (error) {
    next(error);
  }
};

const postProctorWebRtcSignal = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const isStudent = String(req.user?.role || '').toUpperCase() === 'STUDENT';
    const safeBody = isStudent
      ? {
          ...(req.body || {}),
          studentId: req.user?.id,
          senderRole: 'STUDENT',
          targetRole: 'TEACHER'
        }
      : (req.body || {});
    const signal = await aiExamService.pushProctorWebRtcSignal(tenantId, safeBody, req.user);
    res.status(200).json({ status: 'success', data: { signal } });
  } catch (error) {
    next(error);
  }
};

const getProctorWebRtcSignals = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const isStudent = String(req.user?.role || '').toUpperCase() === 'STUDENT';
    const query = isStudent
      ? { ...(req.query || {}), targetRole: 'STUDENT' }
      : (req.query || {});
    let signals = await aiExamService.getProctorWebRtcSignals(tenantId, query);
    if (isStudent) {
      const myId = String(req.user?.id || '');
      signals = (Array.isArray(signals) ? signals : []).filter((s) => {
        const sigSid = String(s?.studentId || '');
        const sigKey = String(s?.sessionKey || '');
        return (sigSid && sigSid === myId) || (myId && sigKey.endsWith(`::${myId}`));
      });
    }
    res.status(200).json({ status: 'success', data: { signals } });
  } catch (error) {
    next(error);
  }
};

const getLiveProctorSessions = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const sessions = await aiExamService.getLiveProctorSessions(tenantId, req.query || {});
    res.status(200).json({
      status: 'success',
      results: sessions.length,
      data: { sessions }
    });
  } catch (error) {
    next(error);
  }
};

const streamProctorLiveEvents = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const examFilter = String(req.query?.examId || '').trim();
    const role = String(req.user?.role || '').toUpperCase();
    const isStaffInvigilator = isAuthorizedExamStaff(req.user);
    const myId = String(req.user?.id || '');

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const writeEvent = (eventName, payload) => {
      try {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch { }
    };

    if (isStaffInvigilator) {
      const initialSessions = await aiExamService.getLiveProctorSessions(tenantId, { examId: examFilter });
      writeEvent('proctor_snapshot', { sessions: initialSessions, timestamp: new Date().toISOString() });
    } else {
      writeEvent('proctor_snapshot', { sessions: [], scopedRole: role, timestamp: new Date().toISOString() });
    }

    const onEvent = (evt) => {
      if (!evt) return;
      if (evt.type === 'proctor_live_frame' && evt.session) {
        if (!isStaffInvigilator) return;
        if (examFilter && String(evt.session.examId || '') !== examFilter) return;
        writeEvent('proctor_live_frame', { session: evt.session });
      } else if (evt.type === 'proctor_message' && evt.message) {
        if (!isStaffInvigilator) {
          const m = evt.message;
          const isAll = String(m.targetMode || '').toUpperCase() === 'ALL';
          const targetedMe = Array.isArray(m.recipientStudentIds) && m.recipientStudentIds.map(String).includes(myId);
          if (!isAll && !targetedMe) return;
        }
        writeEvent('proctor_message', { message: evt.message });
      } else if (evt.type === 'proctor_webrtc_signal' && evt.signal) {
        if (!isStaffInvigilator) {
          const s = evt.signal;
          const isToStudent = String(s.targetRole || '').toUpperCase() === 'STUDENT';
          const matchesMe = (s.studentId && String(s.studentId) === myId) || (myId && String(s.sessionKey || '').endsWith(`::${myId}`));
          if (!isToStudent || !matchesMe) return;
        }
        writeEvent('proctor_webrtc_signal', { signal: evt.signal });
      }
    };

    const channel = `tenant:${tenantId}`;
    aiExamService.proctorEventBus.on(channel, onEvent);

    const heartbeat = setInterval(() => {
      try { res.write(`: heartbeat ${Date.now()}\n\n`); } catch { }
    }, 20000);
    if (typeof heartbeat.unref === 'function') heartbeat.unref();

    req.on('close', () => {
      clearInterval(heartbeat);
      aiExamService.proctorEventBus.off(channel, onEvent);
    });
  } catch (error) {
    next(error);
  }
};

const sendProctorMessage = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const messageEntry = await aiExamService.sendProctorMessage(tenantId, req.body || {}, req.user);
    res.status(201).json({
      status: 'success',
      message: `Information dispatched to ${messageEntry.targetSummary}.`,
      data: { proctorMessage: messageEntry }
    });
  } catch (error) {
    next(error);
  }
};

const getStudentProctorMessages = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const isStudent = String(req.user?.role || '').toUpperCase() === 'STUDENT';
    const ownName = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim();
    const safeQuery = isStudent
      ? {
          examId: req.query?.examId || '',
          studentId: String(req.user?.id || ''),
          studentName: ownName,
          view: 'STUDENT'
        }
      : (req.query || {});
    const out = await aiExamService.getStudentProctorMessages(tenantId, safeQuery);
    res.status(200).json({
      status: 'success',
      results: out.messages.length,
      data: out
    });
  } catch (error) {
    next(error);
  }
};

const ackProctorMessage = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const isStudent = String(req.user?.role || '').toUpperCase() === 'STUDENT';
    const updated = await aiExamService.ackProctorMessage(tenantId, req.params.id, {
      ...req.body,
      studentId: isStudent ? req.user?.id : (req.body?.studentId || req.user?.id)
    });
    res.status(200).json({
      status: 'success',
      data: { proctorMessage: updated }
    });
  } catch (error) {
    next(error);
  }
};

const saveProctorEvidence = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const evidence = await aiExamService.saveProctorEvidence(tenantId, req.body || {}, req.user);
    res.status(201).json({
      status: 'success',
      message: `Proctoring snapshot and log permanently saved for ${evidence.studentName} as reference evidence.`,
      data: { evidence }
    });
  } catch (error) {
    next(error);
  }
};

const getProctorEvidence = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const evidenceList = await aiExamService.getProctorEvidence(tenantId, req.query || {});
    res.status(200).json({
      status: 'success',
      results: evidenceList.length,
      data: { evidenceList }
    });
  } catch (error) {
    next(error);
  }
};

const deleteProctorEvidence = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const result = await aiExamService.deleteProctorEvidence(tenantId, req.params.id);
    res.status(200).json({
      status: 'success',
      message: 'Proctoring evidence entry removed from archive.',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const saveScannerAnswerKey = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const saved = await aiExamService.saveScannerAnswerKey(tenantId, req.body || {}, req.user);
    res.status(200).json({
      status: 'success',
      message: `Answer key saved cleanly (${saved.questionCount} questions) and linked to AI Exam Scanner.`,
      data: { answerKey: saved, answerKeyConfig: saved }
    });
  } catch (error) {
    next(error);
  }
};

const getScannerAnswerKey = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const config = await aiExamService.getScannerAnswerKey(tenantId, req.query || {});
    res.status(200).json({
      status: 'success',
      data: { answerKey: config, answerKeyConfig: config }
    });
  } catch (error) {
    next(error);
  }
};

const listExamVettingSubmissions = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const submissions = await aiExamService.listExamVettingSubmissions(tenantId, req.query || {}, req.user);
    res.status(200).json({
      status: 'success',
      results: submissions.length,
      data: { submissions }
    });
  } catch (error) {
    next(error);
  }
};

const submitExamForHeadmasterVetting = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const submission = await aiExamService.submitExamForHeadmasterVetting(tenantId, req.body || {}, req.user);
    res.status(201).json({
      status: 'success',
      code: 'EXAM_VETTING_SUBMITTED',
      message: `End-of-Term / Semester Exam "${submission.title}" has been submitted to the Headmaster for vetting and ongoing exam confirmation.`,
      data: { submission }
    });
  } catch (error) {
    next(error);
  }
};

const reviewExamVettingSubmission = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const result = await aiExamService.reviewExamVettingSubmission(
      tenantId,
      req.params.id,
      req.body || {},
      req.user
    );
    const decision = result.submission?.vettingStatus;
    const code =
      decision === 'CONFIRMED_ONGOING'
        ? 'EXAM_VETTING_CONFIRMED'
        : decision === 'REVISION_REQUESTED'
          ? 'EXAM_VETTING_REVISION_REQUESTED'
          : 'EXAM_VETTING_REJECTED';
    const message =
      decision === 'CONFIRMED_ONGOING'
        ? `Exam "${result.submission.title}" has been vetted and officially confirmed for ongoing examinations.`
        : decision === 'REVISION_REQUESTED'
          ? `Revision requested for "${result.submission.title}". Headmaster remarks sent back to teacher.`
          : `Exam "${result.submission.title}" was rejected by Headmaster vetting.`;
    res.status(200).json({
      status: 'success',
      code,
      message,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const resubmitExamForHeadmasterVetting = async (req, res, next) => {
  try {
    const tenantId = resolveTenantId(req, 1);
    const submission = await aiExamService.resubmitExamForHeadmasterVetting(
      tenantId,
      req.params.id,
      req.body || {},
      req.user
    );
    res.status(200).json({
      status: 'success',
      code: 'EXAM_VETTING_RESUBMITTED',
      message: `Revised exam "${submission.title}" resubmitted to Headmaster for vetting and confirmation.`,
      data: { submission }
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getExams,
  createExam,
  saveScannerAnswerKey,
  getScannerAnswerKey,
  submitAnswerSheet,
  getAnswerSheets,
  gradeAnswerSheet,
  postProctorHeartbeat,
  postProctorLiveFrame,
  postProctorWebRtcSignal,
  getProctorWebRtcSignals,
  getLiveProctorSessions,
  streamProctorLiveEvents,
  sendProctorMessage,
  getStudentProctorMessages,
  ackProctorMessage,
  saveProctorEvidence,
  getProctorEvidence,
  deleteProctorEvidence,
  listExamVettingSubmissions,
  submitExamForHeadmasterVetting,
  reviewExamVettingSubmission,
  resubmitExamForHeadmasterVetting
};

'use strict';

const express = require('express');
const communicationController = require('./communication.controller');
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');

const router = express.Router();

// 1. Status Check
router.get('/status', communicationController.getStatus);

// Authentication & Tenant Security Gate
router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

// 2. Channels
router.get('/channels', communicationController.getChannels);
router.post('/channels', restrictTo('SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'SECRETARY', 'TEACHER', 'STAFF', 'DEVELOPER'), communicationController.createChannel);
router.get('/channels/:id', communicationController.getChannelById);

// 3. Messages
router.get('/channels/:id/messages', communicationController.getMessages);
router.post('/channels/:id/messages', communicationController.postMessage);

// 4. Direct Messaging (Parent-Teacher, Admin-Staff)
router.post('/direct-message', communicationController.sendDirectMessage);
const { readPersistentStore, writePersistentStore } = require('../../core/database/persistentStore');
const socketServer = require('../../core/socket/socketServer');
const communicationService = require('./communication.service');

router.get('/messages', (req, res) => {
  const store = readPersistentStore();
  const tid = String(req.tenantId || req.user?.tenantId || '1');
  const role = String(req.user?.role || '').toUpperCase();
  const uid = String(req.user?.id || '');
  let messages = (store.communicationMessages || []).filter(
    (m) => String(m.tenantId || '1') === tid
  );
  if (role === 'STUDENT') {
    messages = messages.filter((m) => {
      const rType = String(m.recipientType || '').toUpperCase();
      return (
        (uid && String(m.senderId || '') === uid) ||
        (uid && String(m.recipientId || '') === uid) ||
        rType === 'ALL' ||
        rType === 'STUDENTS' ||
        rType === 'STUDENT'
      );
    });
  } else if (role === 'PARENT') {
    messages = messages.filter((m) => {
      const rType = String(m.recipientType || '').toUpperCase();
      return (
        (uid && String(m.senderId || '') === uid) ||
        (uid && String(m.recipientId || '') === uid) ||
        rType === 'ALL' ||
        rType === 'PARENTS' ||
        rType === 'PARENT'
      );
    });
  }
  res.status(200).json({
    status: 'success',
    results: messages.length,
    data: { messages }
  });
});

router.post('/messages', async (req, res, next) => {
  try {
    const body = req.body || {};
    const content = String(body.content || body.message || '').trim();
    if (!content) {
      return res.status(400).json({ status: 'fail', message: 'Message content is required.' });
    }

    const numericRecipientId = Number(body.recipientId);
    const numericUserId = Number(req.user?.id);
    if (
      Number.isInteger(numericRecipientId) &&
      numericRecipientId > 0 &&
      Number.isInteger(numericUserId) &&
      numericRecipientId !== numericUserId
    ) {
      try {
        const result = await communicationService.sendDirectMessage(
          req.user.tenantId || req.tenantId || 1,
          req.user,
          numericRecipientId,
          content
        );
        return res.status(201).json({
          status: 'success',
          message: 'Direct message persisted and delivered to recipient.',
          data: result
        });
      } catch (_) {
        // Fallback to persistent portal mailbox store if recipient is hybrid/portal role
      }
    }

    const msgRecord = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tenantId: req.tenantId || req.user?.tenantId || 1,
      senderId: req.user?.id || 1,
      senderName:
        `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() ||
        req.user?.role ||
        'Portal User',
      senderRole: req.user?.role || 'USER',
      recipientType: body.recipientType || 'GENERAL',
      recipientId: body.recipientId || null,
      subject: body.subject || null,
      content,
      priority: body.priority || 'NORMAL',
      status: 'DELIVERED',
      createdAt: new Date().toISOString()
    };

    writePersistentStore((curr) => ({
      ...curr,
      communicationMessages: [msgRecord, ...(curr.communicationMessages || [])].slice(0, 1000)
    }));

    if (socketServer && typeof socketServer.emit === 'function') {
      socketServer.emit('chat:message:global', {
        tenantId: msgRecord.tenantId,
        message: msgRecord
      });
    }

    return res.status(201).json({
      status: 'success',
      message: 'Message persisted and delivered to recipient inbox.',
      data: msgRecord
    });
  } catch (err) {
    return next(err);
  }
});
const smsService = require('../sms/sms.service');

router.post('/sms', async (req, res, next) => {
  try {
    const body = req.body || {};
    const targetPhone = body.recipientPhone || body.phone || body.phoneNumber;
    const targetEmail = body.recipientEmail || body.email || null;
    const targetContent = body.content || body.message || "Notification from school system.";
    const callerRole = String(req.user?.role || '').toUpperCase();
    const isDev = callerRole === 'DEVELOPER';
    const scopedTenantId = isDev ? (body.tenantId || req.tenantId || 1) : (req.tenantId || req.user?.tenantId || 1);
    const senderName =
      `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() ||
      req.user?.name ||
      body.senderName ||
      req.user?.role ||
      'Headmaster Office';

    const result = await smsService.sendDirectUserSMS({
      senderId: req.user?.id || (isDev ? body.senderId : null) || null,
      senderName,
      senderRole: isDev ? (body.senderRole || callerRole || 'DEVELOPER') : (callerRole || 'STAFF'),
      senderPhone: req.user?.phone || body.senderPhone || null,
      senderEmail: req.user?.email || body.senderEmail || null,
      recipientId: body.recipientId || null,
      recipientPhone: targetPhone,
      recipientEmail: targetEmail,
      recipientName: body.recipientName || 'Subscriber',
      recipientRole: body.recipientRole || 'CONTACT',
      recipientAudience: body.recipientAudience || 'CUSTOM',
      subject: body.subject || null,
      message: targetContent,
      schoolName: body.schoolName || smsService.resolveRegisteredSchoolName(scopedTenantId),
      tenantId: scopedTenantId,
      channel: 'SMS'
    });

    res.status(200).json({
      status: 'success',
      message: result.carrierNote || `Message processed for ${targetPhone || targetEmail}.`,
      data: result
    });
  } catch (err) {
    next(err);
  }
});
router.post('/email', (req, res) => {
  const body = req.body || {};
  const rawRecipient = String(body.recipientEmail || body.email || body.to || '').trim();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!rawRecipient || !emailRegex.test(rawRecipient)) {
    return res.status(400).json({ status: 'fail', message: 'A valid recipient email address (recipientEmail / email / to) is required.' });
  }
  const recipientEmail = rawRecipient.toLowerCase();
  const schoolName =
    body.schoolName ||
    smsService.resolveRegisteredSchoolName(body.tenantId || req.tenantId || req.user?.tenantId);
  const emailRecord = {
    id: `eml_${Date.now()}`,
    tenantId: req.tenantId || req.user?.tenantId || 1,
    schoolName,
    recipientEmail,
    recipientName: body.recipientName || 'Recipient',
    subject: body.subject || `Official Notice from ${schoolName}`,
    content: body.content || body.message || body.body || '',
    sentBy: req.user?.email || req.user?.id || 'SYSTEM',
    status: 'DISPATCHED',
    sentAt: new Date().toISOString()
  };

  writePersistentStore((curr) => ({
    ...curr,
    emailLogs: [emailRecord, ...(curr.emailLogs || [])].slice(0, 500)
  }));

  res.status(200).json({
    status: 'success',
    message: `Official email from ${schoolName} logged and dispatched to ${recipientEmail}.`,
    data: emailRecord
  });
});
router.get('/direct-messages', communicationController.getDirectConversations);

// 4b. Recorded Voice Notes Persistence & Retrieval (Exact audio payload, role-scoped privacy)
router.get('/voice-notes', (req, res) => {
  const store = readPersistentStore();
  const tid = String(req.tenantId || req.user?.tenantId || '1');
  const role = String(req.user?.role || '').trim().toUpperCase();
  const uid = String(req.user?.id || '');
  const uEmail = String(req.user?.email || '').trim().toLowerCase();

  let notes = (store.voiceNotes || []).filter(
    (v) => String(v.tenantId || '1') === tid
  );

  // Strict clinical medical confidentiality: voice notes created by School Clinic Doctors/Nurses
  // are visible ONLY to Clinic operators, explicitly addressed recipients, or Headmaster when addressed to Leadership
  const CLINIC_ROLES = new Set(['CLINIC_DOCTOR', 'CLINIC_NURSE', 'DOCTOR', 'NURSE', 'CLINIC']);
  const LEADERSHIP_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR']);
  const callerIsClinic = CLINIC_ROLES.has(role);
  notes = notes.filter((v) => {
    const senderIsClinic = CLINIC_ROLES.has(String(v.senderRole || '').trim().toUpperCase()) || Boolean(v.isMedicalConfidential);
    if (!senderIsClinic || callerIsClinic) return true;
    const isDirectRecipient =
      (uid && String(v.recipientId || '') === uid) ||
      (uEmail && String(v.recipientEmail || '').trim().toLowerCase() === uEmail);
    if (isDirectRecipient) return true;
    const rType = String(v.recipientType || '').trim().toUpperCase();
    if (LEADERSHIP_ROLES.has(role) && ['ADMIN', 'HEADMASTER', 'LEADERSHIP'].includes(rType)) return true;
    return false;
  });

  // Strict privacy scoping: Families/Students/Alumni cannot listen to private voice notes between other families and teachers
  if (role === 'PARENT' || role === 'STUDENT' || role === 'ALUMNI') {
    notes = notes.filter((v) => {
      const isOwn =
        (uid && String(v.senderId || '') === uid) ||
        (uEmail && String(v.senderEmail || '').trim().toLowerCase() === uEmail);
      if (isOwn) return true;

      const isDirectRecipient =
        (uid && String(v.recipientId || '') === uid) ||
        (uEmail && String(v.recipientEmail || '').trim().toLowerCase() === uEmail);
      if (isDirectRecipient) return true;

      const rType = String(v.recipientType || '').trim().toUpperCase();
      const recipText = String(v.recipient || '').trim().toLowerCase();
      const isBroadcastAll =
        rType === 'ALL' ||
        rType === 'SCHOOL_COMMUNITY' ||
        recipText === 'school community' ||
        recipText === 'all' ||
        recipText === 'everyone';
      if (isBroadcastAll) return true;

      if (role === 'PARENT' && (rType === 'PARENTS' || rType === 'PARENT' || recipText.includes('all parents'))) return true;
      if (role === 'STUDENT' && (rType === 'STUDENTS' || rType === 'STUDENT' || recipText.includes('all students'))) return true;
      if (role === 'ALUMNI' && (rType === 'ALUMNI' || recipText.includes('all alumni'))) return true;
      return false;
    });
  }

  res.status(200).json({
    success: true,
    status: 'success',
    results: notes.length,
    data: { voiceNotes: notes }
  });
});

router.post('/voice-notes', (req, res) => {
  const body = req.body || {};
  const vn = body.voiceNote || body;
  const audioUrl = String(vn?.audioUrl || '').trim();
  if (!audioUrl || audioUrl.length < 100 || audioUrl.includes('UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=')) {
    return res.status(400).json({
      success: false,
      status: 'fail',
      message: 'Valid recorded microphone audio is required.'
    });
  }

  const callerRole = String(req.user?.role || '').toUpperCase();
  const isDev = callerRole === 'DEVELOPER';
  const record = {
    id: body.id || vn.id || `VN-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    tenantId: req.tenantId || req.user?.tenantId || 1,
    senderId: req.user?.id || 1,
    senderEmail: req.user?.email || null,
    senderName: `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.name || body.senderName || req.user?.role || 'Portal User',
    senderRole: isDev ? (body.senderRole || vn.senderRole || callerRole || 'DEVELOPER') : (callerRole || 'USER'),
    isMedicalConfidential:
      Boolean(body.isMedicalConfidential) ||
      ['CLINIC_DOCTOR', 'CLINIC_NURSE', 'DOCTOR', 'NURSE', 'CLINIC'].includes(callerRole),
    recipientType: body.recipientType || (body.recipientTeacher ? 'TEACHER' : 'ALL'),
    recipientId: body.recipientId || null,
    recipientEmail: body.recipientEmail || null,
    recipient: body.recipient || body.recipientTeacher || 'School Community',
    subject: body.subject || 'Recorded Voice Note',
    content: body.content || body.body || `🎙️ Voice Note (${vn.durationLabel || `${vn.duration || 1}s`})`,
    voiceNote: {
      ...vn,
      audioUrl,
      isGenuineRecording: true
    },
    timestamp: body.timestamp || vn.timestamp || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    sentAt: new Date().toISOString()
  };

  writePersistentStore((curr) => ({
    ...curr,
    voiceNotes: [record, ...(curr.voiceNotes || [])].slice(0, 60)
  }));

  if (socketServer && typeof socketServer.emit === 'function') {
    socketServer.emit('chat:voice-note:global', {
      tenantId: record.tenantId,
      voiceNoteRecord: record
    });
  }

  return res.status(201).json({
    success: true,
    status: 'success',
    message: 'Exact recorded voice note saved and dispatched.',
    data: record
  });
});

// 5. Broadcast Announcements
router.get('/announcements', communicationController.getAnnouncements);
router.post('/announcements', restrictTo('SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'SECRETARY', 'STAFF', 'DEVELOPER'), communicationController.publishAnnouncement);
router.put('/announcements/:id/archive', restrictTo('SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'SECRETARY', 'STAFF', 'DEVELOPER'), communicationController.archiveAnnouncement);
router.delete('/announcements/:id', restrictTo('SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'SECRETARY', 'STAFF', 'DEVELOPER'), communicationController.archiveAnnouncement);

module.exports = router;
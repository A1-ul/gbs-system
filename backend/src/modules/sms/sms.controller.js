"use strict";

const service = require("./sms.service");

async function getStatus(req, res, next) {
  try {
    const data = await service.getStatus();
    return res.status(200).json({ status: "success", data });
  } catch (error) {
    return next(error);
  }
}

async function sendOTP(req, res, next) {
  try {
    const { recipientPhone, recipientName, sender, senderPhone, otp, content, type, tenantId } = req.body || {};
    if (!String(recipientPhone || '').trim()) {
      return res.status(400).json({ status: "fail", message: "recipientPhone is required to send an OTP." });
    }
    const finalOtp = otp || String(Math.floor(100000 + Math.random() * 900000));
    const result = await service.sendOTPMessage({
      recipientPhone,
      recipientName,
      sender,
      senderPhone,
      otp: finalOtp,
      content,
      type,
      tenantId: tenantId || req.tenantId
    });

    return res.status(200).json({
      status: "success",
      message: `OTP message successfully dispatched to ${recipientPhone}`,
      data: result
    });
  } catch (error) {
    return next(error);
  }
}

async function verifyOTP(req, res, next) {
  try {
    const { phoneNumber, otp } = req.body || {};
    if (!String(phoneNumber || '').trim() || !String(otp || '').trim()) {
      return res.status(400).json({ status: "fail", message: "phoneNumber and otp are required." });
    }
    const result = service.verifyMobileOTP(phoneNumber, otp);
    if (!result.valid) {
      return res.status(400).json({
        status: "fail",
        message: result.message
      });
    }

    return res.status(200).json({
      status: "success",
      message: result.message,
      data: result.payload
    });
  } catch (error) {
    return next(error);
  }
}

async function getLogs(req, res, next) {
  try {
    const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
    const scopedTenantId = isDev
      ? (req.query?.tenantId || undefined)
      : (req.tenantId || req.user?.tenantId || 1);
    const logs = await service.getSMSLogs({ ...(req.query || {}), ...(scopedTenantId ? { tenantId: scopedTenantId } : {}) });
    return res.status(200).json({
      status: "success",
      results: logs.length,
      data: { logs }
    });
  } catch (error) {
    return next(error);
  }
}

const SMS_PRIVILEGED_ROLES = new Set([
  'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'SECRETARY', 'DEVELOPER'
]);

async function sendSMS(req, res, next) {
  try {
    const body = req.body || {};
    const { recipientPhone, recipientName, sender, senderPhone, content, type, tenantId, schoolName } = body;
    if (!String(recipientPhone || '').trim()) {
      return res.status(400).json({ status: "fail", message: "recipientPhone (personal mobile phone) is required." });
    }
    const callerRole = String(req.user?.role || '').toUpperCase();
    const isDev = callerRole === 'DEVELOPER';
    const scopedTenantId = isDev
      ? (tenantId || req.tenantId || req.user?.tenantId || 1)
      : (req.tenantId || req.user?.tenantId || 1);
    const result = await service.sendSMSMessage({
      recipientPhone,
      recipientName,
      sender,
      senderRole: isDev ? (body.senderRole || callerRole) : (callerRole || 'STAFF'),
      senderPhone: senderPhone || req.user?.phone || null,
      content,
      type: type || "DIRECT_SCHOOL_SMS",
      tenantId: scopedTenantId,
      schoolName: schoolName || body.institutionName
    });

    return res.status(200).json({
      status: "success",
      message: `SMS message with registered school name successfully dispatched to ${recipientPhone}`,
      data: result
    });
  } catch (error) {
    return next(error);
  }
}

async function sendSchoolSMS(req, res, next) {
  return sendSMS(req, res, next);
}

module.exports = {
  getStatus,
  sendOTP,
  verifyOTP,
  getLogs,
  sendSMS,
  sendSchoolSMS,
  sendDirectSMS: async (req, res) => {
    try {
      const body = req.body || {};
      const callerRole = String(req.user?.role || '').toUpperCase();
      const isDev = callerRole === 'DEVELOPER';
      const scopedTenantId = isDev
        ? (body.tenantId || req.tenantId || req.user?.tenantId || 1)
        : (req.tenantId || req.user?.tenantId || 1);
      const senderName =
        (req.user ? `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() || req.user.name || req.user.role : null) ||
        body.senderName ||
        'Institutional User';
      const data = await service.sendDirectUserSMS({
        senderId: req.user?.id || (isDev ? body.senderId : null) || null,
        senderName,
        senderRole: isDev ? (body.senderRole || callerRole || 'DEVELOPER') : (callerRole || 'STAFF'),
        senderPhone: req.user?.phone || body.senderPhone || null,
        senderEmail: req.user?.email || body.senderEmail || null,
        recipientId: body.recipientId || null,
        recipientPhone: body.recipientPhone || body.phone || body.phoneNumber,
        recipientName: body.recipientName || 'Recipient',
        recipientRole: body.recipientRole || 'CONTACT',
        recipientEmail: body.recipientEmail || null,
        recipientAudience: body.recipientAudience || 'CUSTOM',
        subject: body.subject || null,
        message: body.message || body.content,
        carrierNetwork: body.carrierNetwork || null,
        tenantId: scopedTenantId,
        schoolName: body.schoolName || null,
        channel: body.channel || 'SMS'
      });
      return res.status(200).json({
        success: true,
        status: 'success',
        message: data.carrierNote || `Message processed for ${data.recipientPhone || data.recipientEmail}.`,
        data: { sms: data, messageRecord: data }
      });
    } catch (error) {
      const code = Number(error?.statusCode || error?.status);
      const status = Number.isInteger(code) && code >= 400 && code < 600 ? code : 500;
      return res.status(status).json({
        success: false,
        status: status >= 500 ? 'error' : 'fail',
        message: error.message || 'Failed to dispatch SMS message.'
      });
    }
  },
  getInbox: (req, res) => {
    try {
      const q = req.query || {};
      const callerRole = String(req.user?.role || '').toUpperCase();
      const isDev = callerRole === 'DEVELOPER';
      const isPrivileged = SMS_PRIVILEGED_ROLES.has(callerRole);
      const phone = isPrivileged ? (q.phone || req.user?.phone || null) : (req.user?.phone || null);
      const email = isPrivileged ? (q.email || req.user?.email || null) : (req.user?.email || null);
      const userId = isDev ? (q.userId || req.user?.id || null) : (req.user?.id || null);
      const role = isDev ? (q.role || callerRole || null) : (callerRole || null);
      const tenantId = isDev ? (q.tenantId || req.tenantId || req.user?.tenantId || null) : (req.tenantId || req.user?.tenantId || 1);
      const messages = service.getInboxMessages({
        phone,
        email,
        userId,
        role,
        tenantId,
        limit: q.limit
      });
      const unreadCount = messages.filter((m) => !m.read).length;
      return res.status(200).json({
        success: true,
        status: 'success',
        results: messages.length,
        unreadCount,
        data: { messages, unreadCount }
      });
    } catch (error) {
      const code = Number(error?.statusCode || error?.status);
      const status = Number.isInteger(code) && code >= 400 && code < 600 ? code : 500;
      return res.status(status).json({
        success: false,
        status: status >= 500 ? 'error' : 'fail',
        message: error.message || 'Failed to load SMS inbox.'
      });
    }
  },
  markInboxRead: (req, res) => {
    try {
      const callerRole = String(req.user?.role || '').toUpperCase();
      const isDev = callerRole === 'DEVELOPER';
      const isPrivileged = SMS_PRIVILEGED_ROLES.has(callerRole);
      const outcome = service.markInboxMessageRead(req.params.id, {
        isDeveloper: isDev,
        isPrivileged,
        tenantId: req.tenantId || req.user?.tenantId || 1,
        userId: req.user?.id || null,
        email: req.user?.email || null,
        phone: req.user?.phone || null,
        role: callerRole
      });
      if (!outcome || !outcome.found) {
        return res.status(404).json({
          success: false,
          status: 'fail',
          message: 'Message not found in SMS inbox.'
        });
      }
      if (outcome.forbidden) {
        return res.status(403).json({
          success: false,
          status: 'fail',
          message: 'Access denied: you may only mark your own SMS inbox messages as read.'
        });
      }
      return res.status(200).json({
        success: true,
        status: 'success',
        data: { message: outcome.item }
      });
    } catch (error) {
      const code = Number(error?.statusCode || error?.status);
      const status = Number.isInteger(code) && code >= 400 && code < 600 ? code : 500;
      return res.status(status).json({
        success: false,
        status: status >= 500 ? 'error' : 'fail',
        message: error.message
      });
    }
  }
};

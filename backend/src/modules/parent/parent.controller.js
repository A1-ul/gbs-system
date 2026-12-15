'use strict';

const service = require('./parent.service');
const { isDemoSandboxRequest } = require('../../middleware/demoLimit.middleware');

async function linkParentStudent(req, res, next) {
  try {
    const link = await service.linkParentStudent(req.tenantId, req.body, req.user);
    res.status(201).json({
      status: 'success',
      message: 'Parent and student linked successfully.',
      data: { link }
    });
  } catch (error) {
    next(error);
  }
}

const STAFF_PARENT_VIEW_ROLES = new Set([
  'SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR',
  'TEACHER', 'SECRETARY', 'HR', 'ACCOUNTANT', 'DEVELOPER'
]);

const CHILD_OVERVIEW_STAFF_ROLES = new Set([
  'SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR',
  'TEACHER', 'SECRETARY', 'CLINIC_DOCTOR', 'CLINIC_NURSE', 'DEVELOPER'
]);

async function getMyChildren(req, res, next) {
  try {
    const role = String(req.user?.role || '').trim().toUpperCase();
    if (role === 'STUDENT' || role === 'ALUMNI') {
      return res.status(403).json({
        success: false,
        status: 'fail',
        code: 'AUTH_FORBIDDEN',
        message: 'Access denied: Only parents/guardians and authorized school personnel may inspect parent ward links.'
      });
    }
    if (req.query.parentId && role !== 'PARENT' && !STAFF_PARENT_VIEW_ROLES.has(role)) {
      return res.status(403).json({
        success: false,
        status: 'fail',
        code: 'AUTH_FORBIDDEN',
        message: 'Access denied: You are not permitted to inspect another parent account.'
      });
    }
    const parentId = role === 'PARENT' ? req.user.id : (req.query.parentId || req.user.id);
    const children = await service.getParentChildren(req.tenantId, parentId, {
      isDemo: isDemoSandboxRequest(req),
      actorUser: req.user
    });
    res.status(200).json({
      status: 'success',
      results: children.length,
      data: { children }
    });
  } catch (error) {
    next(error);
  }
}

async function getChildOverview(req, res, next) {
  try {
    const role = String(req.user?.role || '').trim().toUpperCase();
    if (role !== 'PARENT' && role !== 'STUDENT' && !CHILD_OVERVIEW_STAFF_ROLES.has(role)) {
      return res.status(403).json({
        success: false,
        status: 'fail',
        code: 'AUTH_FORBIDDEN',
        message: 'Access denied: You are not authorized to inspect private child academic and guardian records.'
      });
    }
    const parentId = role === 'PARENT' ? req.user.id : (req.query.parentId || req.user.id);
    const overview = await service.getChildOverview(req.tenantId, parentId, req.params.studentId, req.user);
    res.status(200).json({
      status: 'success',
      data: { overview }
    });
  } catch (error) {
    next(error);
  }
}

async function searchEmergencyContact(req, res, next) {
  try {
    const phone = req.query.phone || req.body.phone || req.query.studentName || req.body.studentName || req.query.search || req.body.search || '';
    const tenantId = req.tenantId || req.user?.tenantId || 1;
    const results = await service.searchEmergencyContact(tenantId, phone, req.user);
    res.status(200).json({
      status: 'success',
      results: results.length,
      data: { emergencyContacts: results }
    });
  } catch (error) {
    next(error);
  }
}

async function updateLiveLocation(req, res, next) {
  try {
    const tenantId = req.tenantId || req.user?.tenantId || 1;
    const result = await service.updateLiveLocation(tenantId, req.user, req.body);
    res.status(200).json({
      status: 'success',
      message: 'Parent live GPS beacon synchronized.',
      data: result
    });
  } catch (error) {
    next(error);
  }
}

async function getAllParentLinks(req, res, next) {
  try {
    const links = await service.getAllParentLinks(req.tenantId);
    res.status(200).json({
      status: 'success',
      results: links.length,
      data: { links }
    });
  } catch (error) {
    next(error);
  }
}

async function getMyLiveLocation(req, res, next) {
  try {
    const tenantId = req.tenantId || req.user?.tenantId || 1;
    const location = await service.getMyLiveLocation(tenantId, req.user);
    res.status(200).json({
      status: 'success',
      data: { location }
    });
  } catch (error) {
    next(error);
  }
}

async function getTranscriptRequests(req, res, next) {
  try {
    const requests = await service.getTranscriptRequests(req.tenantId, req.user);
    res.status(200).json({
      status: 'success',
      results: requests.length,
      data: { requests }
    });
  } catch (error) {
    next(error);
  }
}

async function createTranscriptRequest(req, res, next) {
  try {
    const request = await service.createTranscriptRequest(req.tenantId, req.user, req.body);
    res.status(201).json({
      status: 'success',
      message: `Official Academic Transcript request (${request.trackingNumber}) submitted to Head of Academics.`,
      data: { request }
    });
  } catch (error) {
    next(error);
  }
}

async function releaseTranscriptRequest(req, res, next) {
  try {
    const request = await service.releaseTranscriptRequest(req.tenantId, req.params.id, req.user, req.body);
    res.status(200).json({
      status: 'success',
      message: `Transcript request ${request.trackingNumber} released digitally to guardian.`,
      data: { request }
    });
  } catch (error) {
    next(error);
  }
}

async function getArchivedMeetings(req, res, next) {
  try {
    const meetings = await service.getArchivedMeetings(req.tenantId, req.user);
    res.status(200).json({
      status: 'success',
      results: meetings.length,
      data: { meetings }
    });
  } catch (error) {
    next(error);
  }
}

async function archiveMeeting(req, res, next) {
  try {
    const meeting = await service.archiveMeeting(req.tenantId, req.user, req.params.meetingId, req.body);
    res.status(200).json({
      status: 'success',
      message: `Meeting "${meeting.title}" archived across devices.`,
      data: { meeting }
    });
  } catch (error) {
    next(error);
  }
}

async function restoreArchivedMeeting(req, res, next) {
  try {
    const meeting = await service.restoreArchivedMeeting(req.tenantId, req.user, req.params.meetingId);
    res.status(200).json({
      status: 'success',
      message: `Meeting "${meeting.title}" restored to active schedule.`,
      data: { meeting }
    });
  } catch (error) {
    next(error);
  }
}

async function dispatchEmergencyAlert(req, res, next) {
  try {
    const alert = await service.dispatchEmergencyAlert(req.tenantId, req.user, req.body);
    try {
      const io = req.app && typeof req.app.get === 'function' ? req.app.get('io') : null;
      if (io) {
        io.to(`tenant_${req.tenantId}`).emit('parent:emergency_alert', { alert });
      }
    } catch { }
    res.status(201).json({
      status: 'success',
      message: `Emergency security alert (${alert.id}) transmitted to Headmaster & Campus Security Command.`,
      data: { alert }
    });
  } catch (error) {
    next(error);
  }
}

async function getEmergencyAlerts(req, res, next) {
  try {
    const alerts = await service.getEmergencyAlerts(req.tenantId, req.user);
    res.status(200).json({
      status: 'success',
      results: alerts.length,
      data: { alerts }
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  linkParentStudent,
  getMyChildren,
  getChildOverview,
  searchEmergencyContact,
  getAllParentLinks,
  updateLiveLocation,
  getMyLiveLocation,
  getTranscriptRequests,
  createTranscriptRequest,
  releaseTranscriptRequest,
  getArchivedMeetings,
  archiveMeeting,
  restoreArchivedMeeting,
  dispatchEmergencyAlert,
  getEmergencyAlerts
};
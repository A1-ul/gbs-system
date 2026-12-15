'use strict';

const logger = require('../../utils/logger') || console;
const service = require('./clinic.service');
const { AppError } = require('../../middleware/error.middleware');

async function getStatus(req, res, next) {
  try {
    const data = await service.getStatus();
    return res.status(200).json({ status: 'success', data, timestamp: new Date().toISOString() });
  } catch (err) {
    if (logger.error) logger.error('CLINIC_CONTROLLER_ERROR', { message: err.message });
    return next(err);
  }
}

const CLINIC_OPERATOR_ROLES = new Set(['CLINIC_DOCTOR', 'CLINIC_NURSE', 'DOCTOR', 'NURSE', 'CLINIC']);

function isClinicOperatorRole(role) {
  return CLINIC_OPERATOR_ROLES.has(String(role || '').trim().toUpperCase());
}

function rejectNonClinicOperator(res) {
  return res.status(403).json({
    status: 'fail',
    message: 'Access Denied: Only authorized School Clinic Doctors and Nurses can operate the School Clinic Dashboard.'
  });
}

function assertClinicTenantScope(req) {
  const role = String(req.user?.role || '').trim().toUpperCase();
  const userTid = parseInt(req.user?.tenantId, 10);
  if (role !== 'DEVELOPER' && Number.isInteger(userTid) && userTid > 0) {
    const rawReqTid = req.query?.tenantId ?? req.body?.tenantId ?? '';
    if (String(rawReqTid).trim() !== '') {
      const requestedTid = parseInt(rawReqTid, 10);
      if (Number.isNaN(requestedTid) || requestedTid !== userTid) {
        throw new AppError('Cross-tenant medical record access is forbidden.', 403);
      }
    }
    req.tenantId = userTid;
    return userTid;
  }
  return parseInt(req.tenantId || req.user?.tenantId || '1', 10) || 1;
}

async function listProfiles(req, res, next) {
  try {
    assertClinicTenantScope(req);
    const profiles = await service.listClinicProfiles(req);
    const isClinicOperator = isClinicOperatorRole(req.user?.role);
    return res.status(200).json({
      status: 'success',
      results: profiles.length,
      data: {
        profiles,
        ownHealthOnly: !isClinicOperator,
        readOnly: !isClinicOperator,
        canOperateClinic: isClinicOperator,
        summary: isClinicOperator ? { totalProfiles: profiles.length } : null
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function upsertProfile(req, res, next) {
  try {
    assertClinicTenantScope(req);
    if (!isClinicOperatorRole(req.user?.role)) {
      return rejectNonClinicOperator(res);
    }
    const profile = await service.upsertClinicProfile(req);
    return res.status(201).json({
      status: 'success',
      message: `School Clinic medical record saved for ${profile.fullName}.`,
      data: { profile }
    });
  } catch (err) {
    return next(err);
  }
}

async function listVisits(req, res, next) {
  try {
    assertClinicTenantScope(req);
    const data = await service.listClinicVisits(req);
    return res.status(200).json({ status: 'success', results: data.visits.length, data });
  } catch (err) {
    return next(err);
  }
}

async function admitOrTreatPatient(req, res, next) {
  try {
    assertClinicTenantScope(req);
    if (!isClinicOperatorRole(req.user?.role)) {
      return rejectNonClinicOperator(res);
    }
    const visit = await service.admitOrTreatPatient(req);
    return res.status(201).json({
      status: 'success',
      message: `${visit.patientRole} '${visit.patientName}' recorded in School Clinic (${visit.disposition}).`,
      data: { visit }
    });
  } catch (err) {
    return next(err);
  }
}

async function updateVisit(req, res, next) {
  try {
    assertClinicTenantScope(req);
    if (!isClinicOperatorRole(req.user?.role)) {
      return rejectNonClinicOperator(res);
    }
    const visit = await service.updateClinicVisit(req, req.params.id);
    return res.status(200).json({
      status: 'success',
      message: `Clinic record updated (${visit.disposition}).`,
      data: { visit }
    });
  } catch (err) {
    return next(err);
  }
}

async function pullMedicalDossier(req, res, next) {
  try {
    assertClinicTenantScope(req);
    if (!isClinicOperatorRole(req.user?.role)) {
      return rejectNonClinicOperator(res);
    }
    const dossier = await service.pullPatientMedicalDossier(req, req.query.query || req.query.q || '');
    return res.status(200).json({ status: 'success', data: dossier });
  } catch (err) {
    return next(err);
  }
}

async function listInventory(req, res, next) {
  try {
    assertClinicTenantScope(req);
    if (!isClinicOperatorRole(req.user?.role)) {
      return rejectNonClinicOperator(res);
    }
    const inventory = await service.listInventory(req);
    return res.status(200).json({ status: 'success', results: inventory.length, data: { inventory } });
  } catch (err) {
    return next(err);
  }
}

async function upsertInventory(req, res, next) {
  try {
    assertClinicTenantScope(req);
    if (!isClinicOperatorRole(req.user?.role)) {
      return rejectNonClinicOperator(res);
    }
    const item = await service.upsertInventoryItem(req);
    return res.status(201).json({
      status: 'success',
      message: `Clinic pharmacy item '${item.itemName}' saved (${item.quantity} ${item.unit}).`,
      data: { item }
    });
  } catch (err) {
    return next(err);
  }
}

async function listReferrals(req, res, next) {
  try {
    assertClinicTenantScope(req);
    const data = await service.listHospitalReferrals(req);
    return res.status(200).json({
      status: 'success',
      results: data.referrals.length,
      data
    });
  } catch (err) {
    return next(err);
  }
}

async function createReferral(req, res, next) {
  try {
    assertClinicTenantScope(req);
    if (!isClinicOperatorRole(req.user?.role)) {
      return rejectNonClinicOperator(res);
    }
    const referral = await service.createHospitalReferral(req);
    return res.status(201).json({
      status: 'success',
      message: `Hospital transfer logged for ${referral.patientRole} '${referral.patientName}' -> ${referral.destinationHospital} (${referral.referralCode}).`,
      data: { referral }
    });
  } catch (err) {
    return next(err);
  }
}

async function updateReferral(req, res, next) {
  try {
    assertClinicTenantScope(req);
    if (!isClinicOperatorRole(req.user?.role)) {
      return rejectNonClinicOperator(res);
    }
    const referral = await service.updateHospitalReferral(req, req.params.id);
    return res.status(200).json({
      status: 'success',
      message: `Hospital transfer '${referral.referralCode}' updated to ${referral.status}.`,
      data: { referral }
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getStatus,
  listProfiles,
  upsertProfile,
  listVisits,
  admitOrTreatPatient,
  updateVisit,
  pullMedicalDossier,
  listInventory,
  upsertInventory,
  listReferrals,
  createReferral,
  updateReferral
};

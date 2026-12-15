'use strict';

const hrService = require('./hr.service');
const { resolveTenantId } = require('../../utils/resolveTenantId');

function extractTenantId(req) {
  return resolveTenantId(req, 1);
}

async function getStatus(req, res, next) {
  try {
    const data = await hrService.getStatus();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function getStaff(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await hrService.getStaffProfiles(tenantId, req.user);
    return res.status(result.success ? 200 : (result.statusCode || 500)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function updateStaffMember(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await hrService.updateStaffMember(req.params.id, req.body, tenantId, req.user);
    return res.status(result.success ? 200 : (result.statusCode || 400)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function calculateSalary(req, res, next) {
  try {
    const result = await hrService.calculateSalaryGrouping(req.body);
    return res.status(result.success ? 200 : (result.statusCode || 400)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function getLeaves(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await hrService.getLeaveRequests(tenantId, req.user);
    return res.status(result.success ? 200 : (result.statusCode || 500)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function createLeave(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await hrService.createLeaveRequest(req.body, tenantId, req.user);
    return res.status(result.success ? 201 : (result.statusCode || 400)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function updateLeaveStatus(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await hrService.updateLeaveStatus(req.params.id, req.body, tenantId, req.user);
    return res.status(result.success ? 200 : (result.statusCode || 400)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function getStats(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await hrService.getStats(tenantId);
    return res.status(result.success ? 200 : (result.statusCode || 500)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function getPositions(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await hrService.getPositions(tenantId);
    return res.status(result.success ? 200 : (result.statusCode || 500)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function createPosition(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await hrService.createPosition(req.body, tenantId, req.user);
    return res.status(result.success ? 201 : (result.statusCode || 400)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function deletePosition(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await hrService.deletePosition(req.params.id, tenantId);
    return res.status(result.success ? 200 : (result.statusCode || 404)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function getStaffAssignments(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await hrService.getStaffAssignments(tenantId, req.user);
    return res.status(result.success ? 200 : (result.statusCode || 500)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function assignStaffPosition(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await hrService.assignStaffPosition(req.body, tenantId, req.user);
    return res.status(result.success ? 200 : (result.statusCode || 400)).json(result);
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getStatus,
  getStaff,
  updateStaffMember,
  calculateSalary,
  getLeaves,
  createLeave,
  updateLeaveStatus,
  getStats,
  getPositions,
  createPosition,
  deletePosition,
  getStaffAssignments,
  assignStaffPosition
};


'use strict';

const transportService = require('./transport.service');
const { resolveTenantId } = require('../../utils/resolveTenantId');
const { AppError } = require('../../middleware/error.middleware');

function extractTenantId(req) {
  const tenantId = resolveTenantId(req, 1);
  const role = String(req.user?.role || '').toUpperCase();
  const userTid = parseInt(req.user?.tenantId, 10);
  if (role !== 'DEVELOPER' && userTid) {
    const requestedTid = parseInt(req.query?.tenantId ?? req.body?.tenantId ?? '', 10);
    if (!Number.isNaN(requestedTid) && requestedTid !== userTid) {
      throw new AppError('Cross-tenant transport access is forbidden.', 403);
    }
    return userTid;
  }
  return tenantId;
}

async function getStatus(req, res, next) {
  try {
    const data = await transportService.getStatus();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
}

async function getRoutes(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await transportService.getRoutes(tenantId);
    return res.status(result.statusCode || (result.success ? 200 : 500)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function createRoute(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await transportService.createRoute(req.body, tenantId);
    return res.status(result.statusCode || (result.success ? 201 : 400)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function deleteRoute(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await transportService.deleteRoute(req.params.id, tenantId);
    return res.status(result.statusCode || (result.success ? 200 : 400)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function getVehicles(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await transportService.getVehicles(tenantId);
    return res.status(result.statusCode || (result.success ? 200 : 500)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function createVehicle(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await transportService.createVehicle(req.body, tenantId);
    return res.status(result.statusCode || (result.success ? 201 : 400)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function getAssignments(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await transportService.getAssignments(tenantId, req.user);
    return res.status(result.statusCode || (result.success ? 200 : 500)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function assignStudent(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await transportService.assignStudent(req.body, tenantId);
    return res.status(result.statusCode || (result.success ? 201 : 400)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function removeAssignment(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await transportService.removeAssignment(req.params.id, tenantId);
    return res.status(result.statusCode || (result.success ? 200 : 400)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function getStudents(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await transportService.getStudents(tenantId);
    return res.status(result.statusCode || (result.success ? 200 : 500)).json(result);
  } catch (error) {
    return next(error);
  }
}

async function getStats(req, res, next) {
  try {
    const tenantId = extractTenantId(req);
    const result = await transportService.getStats(tenantId);
    return res.status(result.statusCode || (result.success ? 200 : 500)).json(result);
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getStatus,
  getRoutes,
  createRoute,
  deleteRoute,
  getVehicles,
  createVehicle,
  getAssignments,
  assignStudent,
  removeAssignment,
  getStudents,
  getStats
};

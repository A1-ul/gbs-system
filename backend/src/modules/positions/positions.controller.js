'use strict';

const positionsService = require('./positions.service');
const { AppError } = require('../../middleware/error.middleware');

function resolveTenant(req) {
  const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
  if (isDev && (req.query?.tenantId || req.body?.tenantId)) {
    return parseInt(req.query?.tenantId || req.body?.tenantId, 10) || 1;
  }
  return parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
}

class PositionsController {
  getCatalog(req, res) {
    const catalog = positionsService.getCatalog();
    return res.status(200).json({
      status: 'success',
      success: true,
      data: catalog
    });
  }

  getMyOffice(req, res) {
    const ctx = positionsService.getUserPositionContext(req.user);
    const tid = resolveTenant(req);
    const allPositions = positionsService.listPositions(tid);
    const myLogs = positionsService.listWorkLogs(tid, { user: req.user });
    return res.status(200).json({
      status: 'success',
      success: true,
      data: {
        ...ctx,
        institutionPositionsCount: allPositions.length,
        workLogs: myLogs,
        capabilitiesCatalog: positionsService.POSITION_CAPABILITIES
      }
    });
  }

  listPositions(req, res) {
    const tid = resolveTenant(req);
    const positions = positionsService.listPositions(tid, req.user);
    return res.status(200).json({
      status: 'success',
      success: true,
      results: positions.length,
      data: {
        positions,
        capabilitiesCatalog: positionsService.POSITION_CAPABILITIES,
        presets: positionsService.POSITION_PRESETS
      }
    });
  }

  async listAssignableStaff(req, res, next) {
    try {
      const tid = resolveTenant(req);
      const staff = await positionsService.listAssignableStaff(tid);
      return res.status(200).json({
        status: 'success',
        success: true,
        results: staff.length,
        data: { staff }
      });
    } catch (err) {
      return next(err);
    }
  }

  createPosition(req, res, next) {
    try {
      const tid = resolveTenant(req);
      const position = positionsService.createPosition(tid, req.user, req.body || {});
      return res.status(201).json({
        status: 'success',
        success: true,
        message: `Institutional position "${position.title}" created successfully and is ready for officeholder appointment.`,
        data: { position }
      });
    } catch (err) {
      return next(err);
    }
  }

  updatePosition(req, res, next) {
    try {
      const tid = resolveTenant(req);
      const position = positionsService.updatePosition(tid, req.params.id, req.body || {});
      return res.status(200).json({
        status: 'success',
        success: true,
        message: `Institutional position "${position.title}" updated successfully.`,
        data: { position }
      });
    } catch (err) {
      return next(err);
    }
  }

  deletePosition(req, res, next) {
    try {
      const tid = resolveTenant(req);
      const result = positionsService.deletePosition(tid, req.params.id);
      return res.status(200).json({
        status: 'success',
        success: true,
        message: 'Institutional position removed.',
        data: result
      });
    } catch (err) {
      return next(err);
    }
  }

  async appointHolder(req, res, next) {
    try {
      const tid = resolveTenant(req);
      const result = await positionsService.appointHolder(tid, req.params.id, req.user, req.body || {});
      return res.status(201).json({
        status: 'success',
        success: true,
        message: result.provisionedAccount
          ? `${result.assignment.userName} account created and officially appointed as ${result.position.title}. They can now sign in and operate their office immediately.`
          : `${result.assignment.userName} officially appointed as ${result.position.title}. Their delegated office is active immediately.`,
        data: result
      });
    } catch (err) {
      return next(err);
    }
  }

  revokeAssignment(req, res, next) {
    try {
      const tid = resolveTenant(req);
      const result = positionsService.revokeAssignment(tid, req.params.assignmentId);
      return res.status(200).json({
        status: 'success',
        success: true,
        message: 'Officeholder appointment revoked cleanly.',
        data: result
      });
    } catch (err) {
      return next(err);
    }
  }

  listWorkLogs(req, res) {
    const tid = resolveTenant(req);
    const logs = positionsService.listWorkLogs(tid, {
      positionId: req.query?.positionId || null,
      user: req.user
    });
    return res.status(200).json({
      status: 'success',
      success: true,
      results: logs.length,
      data: { workLogs: logs }
    });
  }

  createWorkLog(req, res, next) {
    try {
      const tid = resolveTenant(req);
      const log = positionsService.createWorkLog(tid, req.user, req.body || {});
      return res.status(201).json({
        status: 'success',
        success: true,
        message: `Official record "${log.title}" submitted from ${log.positionTitle}.`,
        data: { workLog: log }
      });
    } catch (err) {
      return next(err);
    }
  }

  reviewWorkLog(req, res, next) {
    try {
      const role = String(req.user?.role || '').toUpperCase();
      const canReview =
        ['ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'].includes(role) ||
        (Array.isArray(req.user?.delegatedCapabilities) && req.user.delegatedCapabilities.includes('EXECUTIVE_DELEGATION'));
      if (!canReview) {
        return next(new AppError('Only the Headmaster / Chancellor or an authorized Executive Deputy can endorse or review position reports.', 403));
      }
      const tid = resolveTenant(req);
      const log = positionsService.reviewWorkLog(tid, req.params.id, req.user, req.body || {});
      return res.status(200).json({
        status: 'success',
        success: true,
        message: `Position submission "${log.title}" marked as ${log.status}.`,
        data: { workLog: log }
      });
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = new PositionsController();

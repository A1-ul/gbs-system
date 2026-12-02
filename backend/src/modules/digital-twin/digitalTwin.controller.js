const digitalTwinService = require('./digitalTwin.service');

function resolveTenant(req) {
  const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
  if (isDev && (req.query?.tenantId || req.body?.tenantId)) {
    return parseInt(req.query?.tenantId || req.body?.tenantId, 10) || 1;
  }
  return parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
}

class DigitalTwinController {
  async getZones(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const zones = await digitalTwinService.getZones(tenantId);
      res.status(200).json({ success: true, count: zones.length, data: zones });
    } catch (err) {
      next(err);
    }
  }

  async getZoneById(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const zone = await digitalTwinService.getZoneById(req.params.id, tenantId);
      res.status(200).json({ success: true, data: zone });
    } catch (err) {
      if (!err.statusCode) err.statusCode = 404;
      next(err);
    }
  }

  async setZoneLockStatus(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const updated = await digitalTwinService.setZoneLockStatus(req.params.id, tenantId, req.body.lockStatus);
      res.status(200).json({ success: true, message: 'Zone lock status updated.', data: updated });
    } catch (err) {
      if (!err.statusCode) err.statusCode = 400;
      next(err);
    }
  }

  async recordTelemetry(req, res, next) {
    try {
      const { zoneId, metricType, metricValue, unit } = req.body || {};
      const log = await digitalTwinService.recordTelemetry(zoneId, metricType, metricValue, unit);
      res.status(201).json({ success: true, data: log });
    } catch (err) {
      if (!err.statusCode) err.statusCode = 400;
      next(err);
    }
  }

  async getTelemetryHistory(req, res, next) {
    try {
      const limit = parseInt(req.query.limit, 10) || 20;
      const logs = await digitalTwinService.getTelemetryHistory(req.params.zoneId, limit);
      res.status(200).json({ success: true, count: logs.length, data: logs });
    } catch (err) {
      next(err);
    }
  }

  async getSummary(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const summary = await digitalTwinService.getSummary(tenantId);
      res.status(200).json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new DigitalTwinController();

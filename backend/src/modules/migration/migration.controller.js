const migrationService = require('./migration.service');

function resolveTenant(req) {
  const isDev = String(req.user?.role || '').toUpperCase() === 'DEVELOPER';
  if (isDev && (req.query?.tenantId || req.body?.tenantId)) {
    return parseInt(req.query?.tenantId || req.body?.tenantId, 10) || 1;
  }
  return parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
}

class MigrationController {
  async getJobs(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const jobs = await migrationService.getJobs(tenantId);
      res.status(200).json({ success: true, count: jobs.length, data: jobs });
    } catch (err) {
      next(err);
    }
  }

  async getJobById(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const job = await migrationService.getJobById(req.params.id, tenantId);
      res.status(200).json({ success: true, data: job });
    } catch (err) {
      if (!err.statusCode) err.statusCode = 404;
      next(err);
    }
  }

  async importDataset(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const job = await migrationService.importDataset(tenantId, req.body);
      res.status(201).json({
        success: true,
        message: 'Dataset imported and committed to PostgreSQL successfully.',
        data: job
      });
    } catch (err) {
      if (!err.statusCode) err.statusCode = 400;
      next(err);
    }
  }

  async rollbackJob(req, res, next) {
    try {
      const tenantId = resolveTenant(req);
      const result = await migrationService.rollbackJob(req.params.id, tenantId);
      res.status(200).json({
        success: true,
        message: 'Batch rollback completed successfully.',
        data: result
      });
    } catch (err) {
      if (!err.statusCode) err.statusCode = 400;
      next(err);
    }
  }

  getTemplates(req, res) {
    const templates = migrationService.getTemplates();
    res.status(200).json({ success: true, data: templates });
  }
}

module.exports = new MigrationController();

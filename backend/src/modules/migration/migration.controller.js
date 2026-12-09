'use strict';

const migrationService = require('./migration.service');

/**
 * Strictly enforce tenant isolation:
 * - Only DEVELOPER may target an arbitrary tenantId via query/body (or query all tenants when omitted on GET list).
 * - Institutional admins (ADMIN, SUPER_ADMIN, HEADMASTER, PRINCIPAL, CHANCELLOR) are strictly confined to req.user.tenantId.
 */
function resolveScopedTenant(req, { allowUnsetForDevList = false } = {}) {
  const role = String(req.user?.role || '').toUpperCase();
  const isDeveloper = role === 'DEVELOPER';
  const userTid = parseInt(req.user?.tenantId || req.tenantId || 1, 10) || 1;

  const requestedRaw = req.query?.tenantId ?? req.body?.tenantId;
  const requestedTid =
    requestedRaw !== undefined && requestedRaw !== null && String(requestedRaw).trim() !== ''
      ? parseInt(requestedRaw, 10)
      : null;

  if (!isDeveloper && requestedTid !== null && !Number.isNaN(requestedTid) && requestedTid !== userTid) {
    const err = new Error('Forbidden: Cross-tenant migration access is strictly prohibited for institutional accounts.');
    err.statusCode = 403;
    throw err;
  }

  if (isDeveloper) {
    if (allowUnsetForDevList && requestedTid === null) {
      return { tenantId: null, isDeveloper: true };
    }
    return { tenantId: requestedTid || userTid, isDeveloper: true };
  }

  return { tenantId: userTid, isDeveloper: false };
}

class MigrationController {
  // ---- Metadata & Adapters ----
  getAdapters(req, res) {
    res.status(200).json({
      success: true,
      data: migrationService.getAdapters(),
      statuses: migrationService.getStatuses()
    });
  }

  getTemplates(req, res) {
    res.status(200).json({ success: true, data: migrationService.getTemplates() });
  }

  downloadTemplate(req, res, next) {
    try {
      const entity = String(req.params.entityType || 'STUDENTS').toUpperCase();
      const templates = migrationService.getTemplates();
      const tpl = templates[entity];
      if (!tpl) {
        return res.status(404).json({ success: false, message: `Migration template '${entity}' not found.` });
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${tpl.filename}"`);
      return res.status(200).send(tpl.sampleCsv || `${tpl.headers.join(',')}\n`);
    } catch (err) {
      return next(err);
    }
  }

  // ---- Enterprise Phased Migration Projects (Phases 2-18) ----
  async listProjects(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const projects = await migrationService.listProjects({ tenantId, isDeveloper });
      res.status(200).json({ success: true, count: projects.length, data: projects });
    } catch (err) {
      next(err);
    }
  }

  async initiateProject(req, res, next) {
    try {
      const { tenantId } = resolveScopedTenant(req);
      const proj = await migrationService.initiateProject(tenantId, req.body || {}, req.user);
      res.status(201).json({ success: true, message: `Migration project ${proj.projectRef} initiated.`, data: proj });
    } catch (err) {
      next(err);
    }
  }

  async getProjectDetails(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.getProjectDetails({ projectRef: req.params.ref, tenantId, isDeveloper });
      res.status(200).json({ success: true, data: proj });
    } catch (err) {
      next(err);
    }
  }

  async collectSourceData(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.collectSourceData({
        projectRef: req.params.ref,
        tenantId,
        isDeveloper,
        body: req.body || {},
        actor: req.user
      });
      res.status(200).json({ success: true, message: 'Source dataset extracted and immutably archived.', data: proj });
    } catch (err) {
      next(err);
    }
  }

  async profileProjectData(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.profileProjectData({
        projectRef: req.params.ref,
        tenantId,
        isDeveloper,
        actor: req.user
      });
      res.status(200).json({ success: true, message: 'Source data profiling & quality assessment completed.', data: proj });
    } catch (err) {
      next(err);
    }
  }

  async configureMappings(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.configureMappings({
        projectRef: req.params.ref,
        tenantId,
        isDeveloper,
        body: req.body || {},
        actor: req.user
      });
      res.status(200).json({ success: true, message: 'Field & least-privilege role mappings saved.', data: proj });
    } catch (err) {
      next(err);
    }
  }

  async validateAndStage(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.validateAndStage({
        projectRef: req.params.ref,
        tenantId,
        isDeveloper,
        actor: req.user
      });
      res.status(200).json({ success: true, message: 'Relational integrity check & isolated staging completed.', data: proj });
    } catch (err) {
      next(err);
    }
  }

  async runTestMigration(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.runTestMigration({
        projectRef: req.params.ref,
        tenantId,
        isDeveloper,
        body: req.body || {},
        actor: req.user
      });
      res.status(200).json({ success: true, message: 'Controlled Test Migration preview generated.', data: proj });
    } catch (err) {
      next(err);
    }
  }

  async backupAndAuthorize(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.backupAndAuthorize({
        projectRef: req.params.ref,
        tenantId,
        isDeveloper,
        body: req.body || {},
        actor: req.user
      });
      res.status(200).json({ success: true, message: 'Recovery backup verified & Phase 12 authorization checkpoint recorded.', data: proj });
    } catch (err) {
      next(err);
    }
  }

  async executeProduction(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.executeProductionMigration({
        projectRef: req.params.ref,
        tenantId,
        isDeveloper,
        body: req.body || {},
        actor: req.user
      });
      res.status(200).json({ success: true, message: 'Production migration batch execution completed.', data: proj });
    } catch (err) {
      next(err);
    }
  }

  async syncDeltaRecords(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.syncDeltaRecords({
        projectRef: req.params.ref,
        tenantId,
        isDeveloper,
        body: req.body || {},
        actor: req.user
      });
      res.status(200).json({ success: true, message: 'Delta synchronization completed without duplicates.', data: proj });
    } catch (err) {
      next(err);
    }
  }

  async reconcileProject(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.reconcileProject({
        projectRef: req.params.ref,
        tenantId,
        isDeveloper,
        actor: req.user
      });
      res.status(200).json({ success: true, message: 'Destination PostgreSQL reconciliation verified.', data: proj });
    } catch (err) {
      next(err);
    }
  }

  async performCutover(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.performCutoverAndHealthCheck({
        projectRef: req.params.ref,
        tenantId,
        isDeveloper,
        body: req.body || {},
        actor: req.user
      });
      res.status(200).json({ success: true, message: 'Institutional cutover & post-migration health checks completed.', data: proj });
    } catch (err) {
      next(err);
    }
  }

  async logIssue(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.logPostMigrationIssue({
        projectRef: req.params.ref,
        tenantId,
        isDeveloper,
        body: req.body || {},
        actor: req.user
      });
      res.status(201).json({ success: true, message: 'Post-migration issue recorded.', data: proj });
    } catch (err) {
      next(err);
    }
  }

  async resolveIssue(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.resolvePostMigrationIssue({
        projectRef: req.params.ref,
        issueId: req.params.issueId,
        tenantId,
        isDeveloper,
        body: req.body || {},
        actor: req.user
      });
      res.status(200).json({ success: true, message: 'Post-migration issue marked RESOLVED.', data: proj });
    } catch (err) {
      next(err);
    }
  }

  async certifyCompletion(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const proj = await migrationService.certifyCompletion({
        projectRef: req.params.ref,
        tenantId,
        isDeveloper,
        body: req.body || {},
        actor: req.user
      });
      res.status(200).json({ success: true, message: 'Official GBS Migration Completion Certificate issued.', data: proj });
    } catch (err) {
      next(err);
    }
  }

  async rollbackProject(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const result = await migrationService.rollbackProject({
        projectRef: req.params.ref,
        tenantId,
        isDeveloper,
        actor: req.user
      });
      res.status(200).json({ success: true, message: 'Project surgical rollback completed.', data: result });
    } catch (err) {
      next(err);
    }
  }

  // ---- Backward-Compatible Legacy Job Ledger Endpoints ----
  async getJobs(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const jobs = await migrationService.getJobs(tenantId, isDeveloper);
      res.status(200).json({ success: true, count: jobs.length, data: jobs });
    } catch (err) {
      next(err);
    }
  }

  async getJobById(req, res, next) {
    try {
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const job = await migrationService.getJobById(req.params.id, tenantId, isDeveloper);
      res.status(200).json({ success: true, data: job });
    } catch (err) {
      if (!err.statusCode) err.statusCode = 404;
      next(err);
    }
  }

  async importDataset(req, res, next) {
    try {
      const { tenantId } = resolveScopedTenant(req);
      const job = await migrationService.importDataset(tenantId, req.body || {});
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
      const { tenantId, isDeveloper } = resolveScopedTenant(req, { allowUnsetForDevList: true });
      const result = await migrationService.rollbackJob(req.params.id, tenantId, isDeveloper);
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
}

module.exports = new MigrationController();

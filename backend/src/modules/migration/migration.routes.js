'use strict';

const express = require('express');
const router = express.Router();
const migrationController = require('./migration.controller');
const { protect } = require('../../middleware/auth.middleware');
const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');

const MIGRATION_ROLES = ['ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'];

router.use(protect, tenantStatusGuard, tenantIsolationGuard, restrictTo(...MIGRATION_ROLES));

// Reusable GBS Migration Adapters & Standard Schemas
router.get('/adapters', migrationController.getAdapters);
router.get('/templates', migrationController.getTemplates);
router.get('/templates/:entityType/download', migrationController.downloadTemplate);

// Sequential Phased Migration Project Pipeline (Phases 2-18)
router.get('/projects', migrationController.listProjects);
router.post('/projects', migrationController.initiateProject);
router.get('/projects/:ref', migrationController.getProjectDetails);
router.post('/projects/:ref/collect', migrationController.collectSourceData);
router.post('/projects/:ref/profile', migrationController.profileProjectData);
router.post('/projects/:ref/mapping', migrationController.configureMappings);
router.post('/projects/:ref/validate-stage', migrationController.validateAndStage);
router.post('/projects/:ref/test-migration', migrationController.runTestMigration);
router.post('/projects/:ref/backup-and-authorize', migrationController.backupAndAuthorize);
router.post('/projects/:ref/execute', migrationController.executeProduction);
router.post('/projects/:ref/sync-delta', migrationController.syncDeltaRecords);
router.post('/projects/:ref/reconcile', migrationController.reconcileProject);
router.post('/projects/:ref/cutover', migrationController.performCutover);
router.post('/projects/:ref/issues', migrationController.logIssue);
router.patch('/projects/:ref/issues/:issueId', migrationController.resolveIssue);
router.post('/projects/:ref/complete', migrationController.certifyCompletion);
router.post('/projects/:ref/rollback', migrationController.rollbackProject);

// Backward-compatible Legacy PostgreSQL Batch Ledger Endpoints
router.get('/jobs', migrationController.getJobs);
router.get('/jobs/:id', migrationController.getJobById);
router.post('/import', migrationController.importDataset);
router.post('/jobs/:id/rollback', migrationController.rollbackJob);

module.exports = router;

import { Router } from 'express';
import {
  requireDeveloperAuth,
  requireFreshReauth,
  requireFullControlSession
} from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import { requirePermission } from '../permissions/rbacPolicy';
import {
  createBackupSchema,
  createDeploymentSchema,
  executeRestoreSchema,
  replicateOffsiteSchema,
  restoreTestSchema,
  rollbackDeploymentSchema,
  updateDeploymentStatusSchema
} from './backupDr.schemas';
import * as backupDrService from './backupDr.service';

const backupsRouter = Router();

backupsRouter.get(
  '/dr-posture',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('monitoring:read'),
  async (_req, res, next) => {
    try {
      const posture = await backupDrService.getDisasterRecoveryPosture();
      res.status(200).json({ status: 'success', data: posture });
    } catch (err) {
      next(err);
    }
  }
);

backupsRouter.get(
  '/',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('monitoring:read'),
  async (req, res, next) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const list = await backupDrService.listEncryptedBackups(status);
      res.status(200).json({ status: 'success', data: { backups: list } });
    } catch (err) {
      next(err);
    }
  }
);

backupsRouter.post(
  '/',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('backups:manage'),
  async (req, res, next) => {
    try {
      const body = createBackupSchema.parse(req.body ?? {});
      const created = await backupDrService.createEncryptedBackup({
        actorId: req.developer!.id,
        actorIdentity: req.developer!.email,
        ...body
      });
      res.status(201).json({ status: 'success', data: { backup: created } });
    } catch (err) {
      next(err);
    }
  }
);

backupsRouter.post(
  '/:backupId/replicate-offsite',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('backups:manage'),
  async (req, res, next) => {
    try {
      const body = replicateOffsiteSchema.parse(req.body ?? {});
      const updated = await backupDrService.replicateBackupOffsite({
        backupId: String(req.params.backupId || ''),
        actorId: req.developer!.id,
        actorIdentity: req.developer!.email,
        notes: body.notes
      });
      res.status(200).json({ status: 'success', data: { backup: updated } });
    } catch (err) {
      next(err);
    }
  }
);

backupsRouter.post(
  '/:backupId/restore-test',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('backups:manage'),
  async (req, res, next) => {
    try {
      const body = restoreTestSchema.parse(req.body ?? {});
      const result = await backupDrService.runAutomatedRestoreTest({
        backupId: String(req.params.backupId || ''),
        actorId: req.developer!.id,
        actorIdentity: req.developer!.email,
        verifyOffsiteCopyIfAvailable: body.verifyOffsiteCopyIfAvailable
      });
      res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }
);

backupsRouter.post(
  '/:backupId/restore',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('backups:manage'),
  async (req, res, next) => {
    try {
      const body = executeRestoreSchema.parse(req.body);
      const result = await backupDrService.executeVerifiedBackupRestore({
        backupId: String(req.params.backupId || ''),
        actorId: req.developer!.id,
        actorIdentity: req.developer!.email,
        ...body
      });
      res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }
);

const deploymentsRouter = Router();

deploymentsRouter.get(
  '/',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('monitoring:read'),
  async (req, res, next) => {
    try {
      const systemCode = typeof req.query.systemCode === 'string' ? req.query.systemCode : undefined;
      const environment = typeof req.query.environment === 'string' ? req.query.environment : undefined;
      const releases = await backupDrService.listDeploymentReleases({ systemCode, environment });
      res.status(200).json({ status: 'success', data: { releases } });
    } catch (err) {
      next(err);
    }
  }
);

deploymentsRouter.post(
  '/',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('backups:manage'),
  async (req, res, next) => {
    try {
      const body = createDeploymentSchema.parse(req.body);
      const release = await backupDrService.createDeploymentRelease({
        actorId: req.developer!.id,
        actorIdentity: req.developer!.email,
        ...body
      });
      res.status(201).json({ status: 'success', data: { release } });
    } catch (err) {
      next(err);
    }
  }
);

deploymentsRouter.patch(
  '/:releaseId/status',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('backups:manage'),
  async (req, res, next) => {
    try {
      const body = updateDeploymentStatusSchema.parse(req.body);
      const release = await backupDrService.updateDeploymentReleaseStatus({
        releaseId: String(req.params.releaseId || ''),
        actorId: req.developer!.id,
        actorIdentity: req.developer!.email,
        ...body
      });
      res.status(200).json({ status: 'success', data: { release } });
    } catch (err) {
      next(err);
    }
  }
);

deploymentsRouter.post(
  '/:releaseId/rollback',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('backups:manage'),
  async (req, res, next) => {
    try {
      const body = rollbackDeploymentSchema.parse(req.body);
      const result = await backupDrService.rollbackDeploymentRelease({
        releaseId: String(req.params.releaseId || ''),
        actorId: req.developer!.id,
        actorIdentity: req.developer!.email,
        ...body
      });
      res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }
);

export { backupsRouter, deploymentsRouter };

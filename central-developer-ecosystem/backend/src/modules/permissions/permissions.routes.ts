import { Router } from 'express';
import { z } from 'zod';
import { requireDeveloperAuth, requireFreshReauth, requireFullControlSession } from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import { requirePermission, ROLE_PERMISSION_MATRIX } from './rbacPolicy';
import * as approvalsService from './approvals.service';
import * as devGovService from './developerGovernance.service';
import * as secretsVault from './secretsVault.service';
import { DeveloperRoleSchema } from '../identity/identity.schemas';

const router = Router();
router.use(requireDeveloperAuth, requireFullControlSession);

// 1. Permission Matrix Inspection
router.get('/rbac-matrix', requirePermission('permissions:read'), (_req, res) => {
  res.status(200).json({
    status: 'success',
    data: {
      roles: Object.keys(ROLE_PERMISSION_MATRIX),
      matrix: ROLE_PERMISSION_MATRIX,
      dualApprovalActions: Array.from(approvalsService.DUAL_APPROVAL_ACTIONS)
    }
  });
});

// 2. Dual-Approval Governance Workflow
router.get('/approvals', requirePermission('approvals:read'), async (req, res, next) => {
  try {
    const status = req.query.status ? String(req.query.status) : undefined;
    const approvals = await approvalsService.listApprovalRequests(status);
    res.status(200).json({ status: 'success', data: { approvals } });
  } catch (err) {
    next(err);
  }
});

router.post('/approvals', requireCsrfToken, requirePermission('approvals:request'), async (req, res, next) => {
  try {
    const body = z
      .object({
        actionType: z.string().min(3).max(80),
        targetEntityType: z.string().min(2).max(80),
        targetEntityId: z.string().min(1).max(128),
        targetSystemId: z.string().uuid().optional(),
        targetTenantId: z.string().uuid().optional(),
        payload: z.record(z.unknown()),
        justification: z.string().trim().min(10).max(500),
        ttlMinutes: z.number().int().min(15).max(1440).optional()
      })
      .parse(req.body);
    const created = await approvalsService.createApprovalRequest({
      ...body,
      requesterId: req.developer!.id
    });
    res.status(201).json({ status: 'success', data: { approval: created } });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/approvals/:approvalId/decide',
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('approvals:decide'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          decision: z.enum(['APPROVED', 'REJECTED']),
          decisionNotes: z.string().max(500).optional()
        })
        .parse(req.body);
      const updated = await approvalsService.decideApprovalRequest({
        approvalId: String(req.params.approvalId || ''),
        approverId: req.developer!.id,
        approverRole: req.developer!.role,
        decision: body.decision,
        decisionNotes: body.decisionNotes,
        ipAddress: String(req.ip || req.socket?.remoteAddress || '127.0.0.1'),
        userAgent: String(req.headers['user-agent'] || 'Unknown-Client')
      });
      res.status(200).json({ status: 'success', data: { approval: updated } });
    } catch (err) {
      next(err);
    }
  }
);

// 3. Developer Role & Account Status Governance
router.patch(
  '/developers/:developerId/role',
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('developers:role_change'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          newRole: DeveloperRoleSchema,
          approvalRequestId: z.string().uuid().optional()
        })
        .parse(req.body);
      const out = await devGovService.updateDeveloperRole({
        actorId: req.developer!.id,
        actorRole: req.developer!.role,
        targetDeveloperId: String(req.params.developerId || ''),
        newRole: body.newRole,
        approvalRequestId: body.approvalRequestId,
        ipAddress: String(req.ip || req.socket?.remoteAddress || '127.0.0.1'),
        userAgent: String(req.headers['user-agent'] || 'Unknown-Client')
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/developers/:developerId/status',
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('developers:status_manage'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          newStatus: z.enum(['ACTIVE', 'LOCKED', 'SUSPENDED', 'REVOKED']),
          reason: z.string().trim().min(5).max(300)
        })
        .parse(req.body);
      const out = await devGovService.updateDeveloperStatus({
        actorId: req.developer!.id,
        actorRole: req.developer!.role,
        targetDeveloperId: String(req.params.developerId || ''),
        newStatus: body.newStatus,
        reason: body.reason,
        ipAddress: String(req.ip || req.socket?.remoteAddress || '127.0.0.1'),
        userAgent: String(req.headers['user-agent'] || 'Unknown-Client')
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// 4. Managed Secrets Vault (Metadata, Creation, Rotation & Revocation — NEVER returns plaintext values!)
router.get('/secrets', requirePermission('secrets:read_metadata'), async (req, res, next) => {
  try {
    const scope = req.query.scope ? String(req.query.scope) : undefined;
    const secrets = await secretsVault.listSecretsMetadata(scope);
    res.status(200).json({ status: 'success', data: { secrets } });
  } catch (err) {
    next(err);
  }
});

router.get('/secrets/rotations', requirePermission('secrets:read_metadata'), async (req, res, next) => {
  try {
    const secretKey = req.query.secretKey ? String(req.query.secretKey) : undefined;
    const rotations = await secretsVault.listSecretRotationLogs(secretKey);
    res.status(200).json({ status: 'success', data: { rotations } });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/secrets',
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('secrets:write'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          secretKey: z.string().min(3).max(96),
          scope: z.enum(['GLOBAL', 'SYSTEM', 'PAYMENT', 'BACKUP', 'MAPS', 'COMMS', 'OAUTH']),
          plaintextValue: z.string().min(8).max(4096),
          description: z.string().max(256).optional(),
          expiresAt: z.string().datetime().optional()
        })
        .parse(req.body);
      const saved = await secretsVault.createManagedSecret({
        actorId: req.developer!.id,
        secretKey: body.secretKey,
        scope: body.scope,
        plaintextValue: body.plaintextValue,
        description: body.description,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null
      });
      res.status(201).json({ status: 'success', data: { secret: saved } });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/secrets/:secretKey/rotate',
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('secrets:rotate'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          newPlaintextValue: z.string().min(8).max(4096),
          approvalRequestId: z.string().uuid().optional(),
          expiresAt: z.string().datetime().optional()
        })
        .parse(req.body);
      const rotated = await secretsVault.rotateManagedSecret({
        actorId: req.developer!.id,
        secretKey: String(req.params.secretKey || ''),
        newPlaintextValue: body.newPlaintextValue,
        approvalRequestId: body.approvalRequestId,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : undefined
      });
      res.status(200).json({ status: 'success', data: { secret: rotated } });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/secrets/:secretKey',
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('secrets:revoke'),
  async (req, res, next) => {
    try {
      const approvalRequestId =
        req.body?.approvalRequestId || req.query.approvalRequestId
          ? String(req.body?.approvalRequestId || req.query.approvalRequestId)
          : undefined;
      const revoked = await secretsVault.revokeManagedSecret({
        actorId: req.developer!.id,
        secretKey: String(req.params.secretKey || ''),
        approvalRequestId
      });
      res.status(200).json({ status: 'success', data: { secret: revoked } });
    } catch (err) {
      next(err);
    }
  }
);

export const governanceRouter = router;

import { Router } from 'express';
import {
  requireDeveloperAuth,
  requireFreshReauth,
  requireFullControlSession
} from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import { requirePermission } from '../permissions/rbacPolicy';
import {
  dispatchCommandSchema,
  listCommandsQuerySchema,
  rotateSigningKeySchema
} from './commands.schemas';
import * as commandsService from './commands.service';
import * as signingKeysService from './signingKeys.service';

const router = Router();

// Public Ed25519 Verification Key Discovery for Layer B GBS Operational Products (strictly public keys only!)
router.get('/public-keys', async (req, res, next) => {
  try {
    const rawPurpose = String(req.query.purpose || '').trim().toUpperCase();
    const purpose =
      rawPurpose === 'COMMAND_SIGNING' || rawPurpose === 'LICENSE_SIGNING'
        ? rawPurpose
        : 'COMMAND_SIGNING';
    const out = await signingKeysService.listPublicSigningKeys(purpose);
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

// Rotate Control Plane Ed25519 Signing Key (DEVELOPER_OWNER + fresh reauth + CSRF)
router.post(
  '/signing-keys/rotate',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('developers:role_change'),
  async (req, res, next) => {
    try {
      const body = rotateSigningKeySchema.parse(req.body || {});
      const key = await signingKeysService.rotateSigningKey({
        purpose: body.purpose,
        actorId: req.developer!.id,
        revokePreviousImmediately: body.revokePreviousImmediately
      });
      res.status(201).json({ status: 'success', data: { signingKey: key } });
    } catch (err) {
      next(err);
    }
  }
);

// Dispatch Signed Lifecycle Command to Target Verified GBS Product Adapter
router.post(
  '/dispatch',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  async (req, res, next) => {
    try {
      const input = dispatchCommandSchema.parse(req.body);
      const out = await commandsService.dispatchSignedLifecycleCommand({
        actorId: req.developer!.id,
        actorRole: req.developer!.role,
        input
      });
      res.status(out.httpStatus).json({
        status: out.httpStatus < 400 ? 'success' : 'error',
        ...(out.httpStatus >= 400
          ? {
              code:
                out.receipt.executionResult === 'REJECTED'
                  ? 'COMMAND_REJECTED_BY_TARGET_SYSTEM'
                  : 'COMMAND_DELIVERY_FAILED',
              message: out.receipt.errorDetails || 'Signed command did not complete on target system.'
            }
          : {}),
        data: { command: out.receipt }
      });
    } catch (err) {
      next(err);
    }
  }
);

// Query Persisted Command Execution Ledger
router.get(
  '/',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('audit:read'),
  async (req, res, next) => {
    try {
      const query = listCommandsQuerySchema.parse(req.query);
      const out = await commandsService.listCommandExecutions(query);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:commandId',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('audit:read'),
  async (req, res, next) => {
    try {
      const out = await commandsService.getCommandExecutionByCommandId(String(req.params.commandId || ''));
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

export const commandsRouter = router;

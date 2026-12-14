import { Router } from 'express';
import {
  requireDeveloperAuth,
  requireFreshReauth,
  requireFullControlSession
} from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import { requirePermission } from '../permissions/rbacPolicy';
import {
  acknowledgePolicySchema,
  createPolicySchema,
  gmailOAuthCallbackSchema,
  listPoliciesQuerySchema
} from './policies.schemas';
import * as policiesService from './policies.service';
import * as gmailService from './gmailOAuth.service';

const router = Router();

// =============================================================================
// 1. OFFICIAL GMAIL API OAUTH 2.0 INTEGRATION (ZERO GMAIL PASSWORDS!)
// =============================================================================

router.get(
  '/gmail/status',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('tenants:read'),
  async (req, res, next) => {
    try {
      const out = await gmailService.getGmailOAuthStatus(req.developer!.id);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/gmail/connect/start',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      gmailService.assertNoGmailPasswordAuth(req.body);
      const out = await gmailService.startGmailOAuthLink(req.developer!.id);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/gmail/connect/callback',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      gmailService.assertNoGmailPasswordAuth(req.body);
      const body = gmailOAuthCallbackSchema.parse(req.body);
      const out = await gmailService.completeGmailOAuthCallback({
        developerId: req.developer!.id,
        code: body.code,
        state: body.state
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/gmail/revoke',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const out = await gmailService.revokeGmailOAuthConnection(req.developer!.id);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// =============================================================================
// 2. COMPANY POLICY CENTRE & DELIVERY ACKNOWLEDGEMENTS
// =============================================================================

router.get(
  '/',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('tenants:read'),
  async (req, res, next) => {
    try {
      const filter = listPoliciesQuerySchema.parse(req.query);
      const out = await policiesService.getPolicyCommunicationHistory(filter);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const body = createPolicySchema.parse(req.body);
      const out = await policiesService.createPolicyDocument({
        actorId: req.developer!.id,
        ...body
      });
      res.status(201).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:policyId/publish',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const out = await policiesService.publishAndDispatchPolicy(
        String(req.params.policyId || ''),
        req.developer!.id
      );
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post('/deliveries/:deliveryRef/acknowledge', async (req, res, next) => {
  try {
    const token = String(req.headers['x-policy-ack-token'] || '');
    const body = acknowledgePolicySchema.parse(req.body);
    const out = await policiesService.acknowledgePolicyDelivery({
      deliveryRef: String(req.params.deliveryRef || ''),
      rawAckToken: token,
      acknowledgedByName: body.acknowledgedByName,
      acknowledgedByEmail: body.acknowledgedByEmail,
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown'
    });
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

export const policiesRouter = router;

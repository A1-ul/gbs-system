import { Router } from 'express';
import { z } from 'zod';
import { requireDeveloperAuth, requireFreshReauth, requireFullControlSession } from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import { requirePermission } from '../permissions/rbacPolicy';
import { requireAuthenticatedSystem } from '../../middleware/authenticateSystem';
import * as registryService from './systemRegistry.service';
import { getEnv } from '../../config/env';

const router = Router();

// Signed Service-to-Service Handshake Endpoint (Layer B -> Layer A zero-trust verification!)
router.post('/handshake/ping', requireAuthenticatedSystem('handshake:ping'), (req, res) => {
  res.status(200).json({
    status: 'success',
    data: {
      authenticated: true,
      system: req.registeredSystem,
      controlPlaneTime: new Date().toISOString()
    }
  });
});

// Developer-Authenticated System Registry Administration
router.get(
  '/',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('systems:read'),
  async (_req, res, next) => {
    try {
      const systems = await registryService.listRegisteredSystems();
      res.status(200).json({ status: 'success', data: { systems } });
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
  requirePermission('systems:manage'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          systemCode: z.string().min(6).max(48),
          displayName: z.string().trim().min(3).max(120),
          productCategory: z.string().trim().min(2).max(60),
          serviceIdentity: z.string().min(4).max(96),
          apiBaseUrl: z.string().url(),
          apiVersion: z.string().min(1).max(20).optional(),
          healthEndpoint: z.string().url(),
          commandEndpoint: z.string().url(),
          tenantMappingSchema: z.record(z.unknown()),
          supportedCommands: z.array(z.string()).min(1),
          capabilities: z.object({
            healthChecks: z.boolean(),
            securityReporting: z.boolean(),
            auditIntegration: z.boolean(),
            licenseIntegration: z.boolean(),
            pricingIntegration: z.boolean()
          }),
          adapterPublicKeyPem: z.string().optional(),
          allowLoopbackInDev: z.boolean().optional()
        })
        .parse(req.body);
      const env = getEnv();
      const created = await registryService.registerGbsSystem({
        ...body,
        actorId: req.developer!.id,
        allowLoopbackInDev: body.allowLoopbackInDev && (env.NODE_ENV === 'development' || env.NODE_ENV === 'test')
      });
      res.status(201).json({ status: 'success', data: { system: created } });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:systemId/verify',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('systems:manage'),
  async (req, res, next) => {
    try {
      const body = z.object({ securityReviewNotes: z.string().trim().min(8).max(500) }).parse(req.body);
      const out = await registryService.runSystemVerificationChecks({
        systemId: String(req.params.systemId || ''),
        actorId: req.developer!.id,
        securityReviewNotes: body.securityReviewNotes
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:systemId/approve',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('developers:role_change'), // DEVELOPER_OWNER gate
  async (req, res, next) => {
    try {
      const body = z.object({ scopes: z.array(z.string()).optional() }).parse(req.body || {});
      const out = await registryService.approveRegisteredSystem({
        systemId: String(req.params.systemId || ''),
        approverId: req.developer!.id,
        scopes: body.scopes
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:systemId/credentials/rotate',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('systems:manage'),
  async (req, res, next) => {
    try {
      const body = z.object({ revokePreviousImmediately: z.boolean().optional() }).parse(req.body || {});
      const cred = await registryService.rotateSystemCredential({
        systemId: String(req.params.systemId || ''),
        actorId: req.developer!.id,
        revokePreviousImmediately: body.revokePreviousImmediately
      });
      res.status(201).json({ status: 'success', data: { credential: cred } });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/:systemId/credentials/:keyId',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('systems:manage'),
  async (req, res, next) => {
    try {
      const out = await registryService.revokeSystemCredential(
        String(req.params.systemId || ''),
        String(req.params.keyId || '')
      );
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:systemId/status',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('systems:manage'),
  async (req, res, next) => {
    try {
      const body = z.object({ status: z.enum(['SUSPENDED', 'REVOKED', 'VERIFIED']) }).parse(req.body);
      const updated = await registryService.updateSystemVerificationStatus(
        String(req.params.systemId || ''),
        body.status
      );
      res.status(200).json({ status: 'success', data: { system: updated } });
    } catch (err) {
      next(err);
    }
  }
);

export const systemRegistryRouter = router;

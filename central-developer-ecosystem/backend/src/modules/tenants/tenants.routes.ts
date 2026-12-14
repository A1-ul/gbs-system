import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  requireDeveloperAuth,
  requireFreshReauth,
  requireFullControlSession
} from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import { requireAuthenticatedSystem } from '../../middleware/authenticateSystem';
import { requirePermission } from '../permissions/rbacPolicy';
import {
  applicationQueueQuerySchema,
  onboardingApplySchema,
  onboardingResubmitSchema,
  onboardingReviewSchema,
  systemTenantCheckSchema,
  systemTenantSyncSchema,
  tenantDirectoryQuerySchema
} from './tenants.schemas';
import * as tenantsService from './tenants.service';

const router = Router();

const publicOnboardingLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: 'error',
    code: 'ONBOARDING_RATE_LIMITED',
    message: 'Too many onboarding requests. Please retry later.'
  }
});

// =============================================================================
// 1. PUBLIC UNIVERSAL ONBOARDING GATEWAY (All Verified GBS Products)
// =============================================================================

router.get('/onboarding/catalog', publicOnboardingLimiter, async (_req, res, next) => {
  try {
    const out = await tenantsService.getUniversalOnboardingCatalog();
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

router.post('/onboarding/apply', publicOnboardingLimiter, async (req, res, next) => {
  try {
    const input = onboardingApplySchema.parse(req.body);
    const out = await tenantsService.submitUniversalOnboardingApplication(input, {
      ip: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: String(req.headers['user-agent'] || 'unknown').slice(0, 250)
    });
    res.status(201).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

router.get('/onboarding/applications/:applicationRef/status', publicOnboardingLimiter, async (req, res, next) => {
  try {
    const token = String(req.headers['x-applicant-token'] || '');
    const out = await tenantsService.getApplicantOnboardingStatus(String(req.params.applicationRef || ''), token);
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

router.patch('/onboarding/applications/:applicationRef/resubmit', publicOnboardingLimiter, async (req, res, next) => {
  try {
    const token = String(req.headers['x-applicant-token'] || '');
    const patch = onboardingResubmitSchema.parse(req.body);
    const out = await tenantsService.resubmitOnboardingCorrections(
      String(req.params.applicationRef || ''),
      token,
      patch
    );
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

// =============================================================================
// 2. SIGNED LAYER B -> LAYER A SYSTEM-SCOPED TENANT CHECK & SYNC
// =============================================================================

router.post('/system-check', requireAuthenticatedSystem('tenant:sync'), async (req, res, next) => {
  try {
    const query = systemTenantCheckSchema.parse(req.body);
    const out = await tenantsService.checkTenantEntitlementForSystem(req.registeredSystem!, query);
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

router.post('/system-sync', requireAuthenticatedSystem('tenant:sync'), async (req, res, next) => {
  try {
    const input = systemTenantSyncSchema.parse(req.body);
    const out = await tenantsService.syncExternalTenantMapping(req.registeredSystem!, input);
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

// =============================================================================
// 3. DEVELOPER ONBOARDING REVIEW QUEUE & GLOBAL TENANT DIRECTORY
// =============================================================================

router.get(
  '/onboarding/applications',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('tenants:read'),
  async (req, res, next) => {
    try {
      const filter = applicationQueueQuerySchema.parse(req.query);
      const out = await tenantsService.listOnboardingApplications(filter);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/onboarding/applications/:applicationId/review',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const input = onboardingReviewSchema.parse(req.body);
      const out = await tenantsService.reviewOnboardingApplication({
        applicationId: String(req.params.applicationId || ''),
        reviewerId: req.developer!.id,
        input
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('tenants:read'),
  async (req, res, next) => {
    try {
      const query = tenantDirectoryQuerySchema.parse(req.query);
      const out = await tenantsService.listGlobalTenants(query);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:tenantId',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('tenants:read'),
  async (req, res, next) => {
    try {
      const out = await tenantsService.getGlobalTenantDetail(String(req.params.tenantId || ''));
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

export const tenantsRouter = router;

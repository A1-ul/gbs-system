import { Router } from 'express';
import {
  requireDeveloperAuth,
  requireFreshReauth,
  requireFullControlSession
} from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import { requireAuthenticatedSystem } from '../../middleware/authenticateSystem';
import { requirePermission } from '../permissions/rbacPolicy';
import {
  issueLicenseSchema,
  reviewBrandingSchema,
  revokeLicenseSchema,
  submitBrandingSchema,
  verifyLicenseEnvelopeSchema
} from './licensing.schemas';
import * as licensingService from './licensing.service';
import type { SignedGbsLicenseEnvelope } from '../../../../sdk/dist/index';

const router = Router();

// Signed Layer B -> Layer A Online License Verification & CRL Sync
router.post('/verify', requireAuthenticatedSystem('license:verify'), async (req, res, next) => {
  try {
    const parsed = verifyLicenseEnvelopeSchema.parse(req.body);
    const out = await licensingService.verifyPresentedLicenseForSystem(
      req.registeredSystem!,
      parsed.envelope as unknown as SignedGbsLicenseEnvelope,
      {
        ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
        userAgent: String(req.headers['user-agent'] || 'gbs-product-adapter')
      }
    );
    res.status(out.tamperingDetected ? 403 : 200).json({
      status: out.valid ? 'success' : 'error',
      ...(out.valid ? {} : { code: out.code, message: out.message }),
      data: out
    });
  } catch (err) {
    next(err);
  }
});

router.get('/revocation-list', requireAuthenticatedSystem('license:verify'), async (req, res, next) => {
  try {
    const out = await licensingService.getLicenseRevocationListForSystem(req.registeredSystem!);
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

// Developer License Management
router.get(
  '/licenses',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('licenses:read'),
  async (req, res, next) => {
    try {
      const out = await licensingService.listLicenses({
        tenantId: typeof req.query.tenantId === 'string' ? req.query.tenantId : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/licenses/issue',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('licenses:manage'),
  async (req, res, next) => {
    try {
      const body = issueLicenseSchema.parse(req.body);
      const out = await licensingService.issueCryptographicLicense({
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
  '/licenses/:licenseId/revoke',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('licenses:manage'),
  async (req, res, next) => {
    try {
      const body = revokeLicenseSchema.parse(req.body);
      const out = await licensingService.revokeCryptographicLicense({
        licenseId: String(req.params.licenseId || ''),
        actorId: req.developer!.id,
        ...body
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// Tenant Branding Submissions & Developer Approval
router.get(
  '/branding/submissions',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('licenses:read'),
  async (req, res, next) => {
    try {
      const out = await licensingService.listBrandingSubmissions({
        tenantId: typeof req.query.tenantId === 'string' ? req.query.tenantId : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/branding/submissions',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('licenses:manage'),
  async (req, res, next) => {
    try {
      const body = submitBrandingSchema.parse(req.body);
      const out = await licensingService.submitTenantBrandingChange({
        ...body,
        ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
        userAgent: String(req.headers['user-agent'] || 'developer-console')
      });
      res.status(201).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/branding/submissions/:submissionId/review',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('licenses:manage'),
  async (req, res, next) => {
    try {
      const body = reviewBrandingSchema.parse(req.body);
      const out = await licensingService.reviewTenantBrandingSubmission({
        submissionId: String(req.params.submissionId || ''),
        reviewerId: req.developer!.id,
        ...body
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

export const licensingRouter = router;

import { Router } from 'express';
import {
  requireDeveloperAuth,
  requireFreshReauth,
  requireFullControlSession
} from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import { requirePermission } from '../permissions/rbacPolicy';
import {
  geocodeProxySchema,
  mapDirectoryQuerySchema,
  upsertTenantLocationSchema,
  verifyLocationSchema
} from './locations.schemas';
import * as locService from './locations.service';

const router = Router();

// Server-side Google Maps Platform status & proxied geocoding (API key NEVER exposed to browser!)
router.get(
  '/maps/config',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('tenants:read'),
  async (_req, res, next) => {
    try {
      const out = await locService.getMapsProviderStatus();
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/maps/geocode',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('tenants:read'),
  async (req, res, next) => {
    try {
      const body = geocodeProxySchema.parse(req.body);
      const out = await locService.geocodeAddressViaBackendProxy(body);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// Global Multi-Product Tenant Location Map Directory + Geographic Grid Clustering
router.get(
  '/map',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('tenants:read'),
  async (req, res, next) => {
    try {
      const query = mapDirectoryQuerySchema.parse(req.query);
      const out = await locService.getGlobalTenantMapDirectory(req.developer!.role, query);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// Register / Update Official Organisational Location (Explicit Consent or Manual Fallback)
router.put(
  '/tenants/:tenantId',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      locService.assertNoCovertTrackingFields(req.body);
      const body = upsertTenantLocationSchema.parse(req.body);
      const out = await locService.upsertTenantRegisteredLocation({
        tenantId: String(req.params.tenantId || ''),
        actorId: req.developer!.id,
        ...body
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// Developer Location Verification
router.post(
  '/tenants/:tenantId/verify',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const body = verifyLocationSchema.parse(req.body);
      const out = await locService.verifyTenantLocation({
        tenantId: String(req.params.tenantId || ''),
        actorId: req.developer!.id,
        ...body
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

export const locationsRouter = router;

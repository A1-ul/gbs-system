import { Router } from 'express';
import {
  requireDeveloperAuth,
  requireFreshReauth,
  requireFullControlSession
} from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import { requirePermission } from '../permissions/rbacPolicy';
import {
  convertCurrencySchema,
  createLanguagePackSchema,
  recordFxRateSchema,
  regionalFormatSchema,
  renderNotificationSchema,
  setTenantLanguageSchema,
  upsertTranslationSchema
} from './currencyI18n.schemas';
import * as service from './currencyI18n.service';

const router = Router();

// =============================================================================
// 1. CENTRAL CURRENCY & FX PROVENANCE ROUTES
// =============================================================================

router.get(
  '/currency/rates',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('billing:read'),
  async (req, res, next) => {
    try {
      const out = await service.listExchangeRateHistory({
        baseCurrency: typeof req.query.baseCurrency === 'string' ? req.query.baseCurrency : undefined,
        quoteCurrency: typeof req.query.quoteCurrency === 'string' ? req.query.quoteCurrency : undefined,
        limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/currency/rates',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('billing:manage'),
  async (req, res, next) => {
    try {
      const body = recordFxRateSchema.parse(req.body);
      const out = await service.recordExchangeRateSnapshot({ actorId: req.developer!.id, ...body });
      res.status(201).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/currency/sync-provider',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('billing:manage'),
  async (_req, res, next) => {
    try {
      const out = await service.syncExternalFxProvider();
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/currency/convert',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('billing:read'),
  async (req, res, next) => {
    try {
      const body = convertCurrencySchema.parse(req.body);
      const out = await service.convertCurrencyAmount(body);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/currency/invoices/:invoiceId/display',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('billing:read'),
  async (req, res, next) => {
    try {
      const targetCurrency = String(req.query.targetCurrency || 'GHS');
      const asOfIso = typeof req.query.asOfIso === 'string' ? req.query.asOfIso : undefined;
      const out = await service.renderInvoiceInDisplayCurrency(String(req.params.invoiceId || ''), targetCurrency, asOfIso);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// =============================================================================
// 2. CENTRAL MULTILINGUAL & REGIONAL FORMATTING ROUTES
// =============================================================================

router.get(
  '/languages',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('tenants:read'),
  async (req, res, next) => {
    try {
      const approvedOnly = req.query.approvedOnly === 'true';
      const out = await service.listLanguagePacks(approvedOnly);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/languages',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const body = createLanguagePackSchema.parse(req.body);
      const out = await service.createOrApproveLanguagePack({ actorId: req.developer!.id, ...body });
      res.status(201).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/languages/:languageCode/translations',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const body = upsertTranslationSchema.parse(req.body);
      const out = await service.upsertTranslationEntry({
        languageCode: String(req.params.languageCode || ''),
        actorId: req.developer!.id,
        ...body
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/tenants/:tenantId/language',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('tenants:manage'),
  async (req, res, next) => {
    try {
      const body = setTenantLanguageSchema.parse(req.body);
      const out = await service.setTenantLanguagePreference(String(req.params.tenantId || ''), body.languageCode);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/tenants/:tenantId/bundle',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('tenants:read'),
  async (req, res, next) => {
    try {
      const lang = typeof req.query.languageCode === 'string' ? req.query.languageCode : undefined;
      const out = await service.resolveTenantTranslationBundle(String(req.params.tenantId || ''), lang);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/format/regional',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('tenants:read'),
  (req, res, next) => {
    try {
      const body = regionalFormatSchema.parse(req.body);
      const out = service.formatRegionalDisplay(body);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/notifications/render',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('tenants:read'),
  async (req, res, next) => {
    try {
      const body = renderNotificationSchema.parse(req.body);
      const out = await service.renderTranslatedNotification(body);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

export const currencyI18nRouter = router;

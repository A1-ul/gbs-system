import { Router } from 'express';
import {
  requireDeveloperAuth,
  requireFreshReauth,
  requireFullControlSession
} from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import { requirePermission } from '../permissions/rbacPolicy';
import {
  PAYMENT_PROVIDERS,
  createPricingPlanSchema,
  createSubscriptionSchema,
  evaluateLifecycleSchema,
  initiatePaymentSchema,
  providerWebhookPayloadSchema,
  publishPricingVersionSchema,
  quoteCalculationSchema,
  renewSubscriptionSchema,
  type PaymentProviderCode
} from './billing.schemas';
import { AppError } from '../../core/errors/AppError';
import * as billingService from './billing.service';

const router = Router();

// Pricing Plans & Versions
router.get(
  '/plans',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('billing:read'),
  async (req, res, next) => {
    try {
      const systemCode = typeof req.query.systemCode === 'string' ? req.query.systemCode : undefined;
      const out = await billingService.listPricingPlans(systemCode);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/plans',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('billing:manage'),
  async (req, res, next) => {
    try {
      const body = createPricingPlanSchema.parse(req.body);
      const out = await billingService.createPricingPlan({ ...body, actorId: req.developer!.id });
      res.status(201).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/plans/:planCode/versions',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requirePermission('billing:manage'),
  async (req, res, next) => {
    try {
      const body = publishPricingVersionSchema.parse(req.body);
      const out = await billingService.publishNewPricingVersion({
        planCode: String(req.params.planCode || ''),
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
  '/quote',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('billing:read'),
  async (req, res, next) => {
    try {
      const body = quoteCalculationSchema.parse(req.body);
      const out = await billingService.calculatePricingQuote(body);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// Subscriptions & Invoices
router.post(
  '/subscriptions',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('billing:manage'),
  async (req, res, next) => {
    try {
      const body = createSubscriptionSchema.parse(req.body);
      const out = await billingService.createTenantSubscriptionAndInvoice({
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
  '/subscriptions/:subscriptionId/renew',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('billing:manage'),
  async (req, res, next) => {
    try {
      const body = renewSubscriptionSchema.parse(req.body || {});
      const out = await billingService.renewSubscriptionInvoice(
        String(req.params.subscriptionId || ''),
        body.unitCount
      );
      res.status(201).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/subscriptions/evaluate-lifecycle',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('billing:manage'),
  async (req, res, next) => {
    try {
      const body = evaluateLifecycleSchema.parse(req.body || {});
      const out = await billingService.evaluateSubscriptionLifecycles(body.asOfIso);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// Stage 1: Payment Initiation
router.post(
  '/payments/initiate',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('billing:manage'),
  async (req, res, next) => {
    try {
      const body = initiatePaymentSchema.parse(req.body);
      const out = await billingService.initiatePaymentVerification(body);
      res.status(out.idempotentReplay ? 200 : 201).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// Stages 2-4: Official Cryptographic Payment Provider Webhook Verification
// Note: Authenticated cryptographically via HMAC-SHA256 provider webhook signature (NOT cookies/frontend JWT!).
router.post('/webhooks/:providerCode', async (req, res, next) => {
  try {
    const rawCode = String(req.params.providerCode || '').trim().toUpperCase();
    if (!(PAYMENT_PROVIDERS as readonly string[]).includes(rawCode)) {
      throw new AppError(400, 'UNSUPPORTED_PAYMENT_PROVIDER', `Payment provider '${rawCode}' is not supported.`);
    }
    const signature = String(
      req.headers['x-gbs-payment-signature'] ||
        req.headers['x-paystack-signature'] ||
        req.headers['x-hubtel-signature'] ||
        ''
    );
    const payload = providerWebhookPayloadSchema.parse(req.body);
    const out = await billingService.processVerifiedProviderWebhook({
      providerCode: rawCode as PaymentProviderCode,
      signatureHeader: signature,
      payload,
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: String(req.headers['user-agent'] || 'payment-webhook')
    });
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

// Financial Reconciliation Dashboard
router.get(
  '/reconciliation',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('billing:read'),
  async (_req, res, next) => {
    try {
      const out = await billingService.getFinancialReconciliationSummary();
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

export const billingRouter = router;

import { z } from 'zod';

export const PRICING_MODELS = [
  'PER_STUDENT',
  'PER_PATIENT',
  'PER_FACILITY',
  'PER_EMPLOYEE',
  'PER_MEMBER',
  'PER_TRANSACTION',
  'PER_INSTITUTION',
  'FIXED_MONTHLY',
  'ANNUAL',
  'USAGE_BASED',
  'HYBRID',
  'ENTERPRISE_CUSTOM'
] as const;

export const PAYMENT_PROVIDERS = [
  'PAYSTACK',
  'HUBTEL_MOMO',
  'MTN_MOMO_GH',
  'BANK_TRANSFER_GH',
  'STRIPE_INTL',
  'CUSTOM_REGIONAL'
] as const;

export type PaymentProviderCode = (typeof PAYMENT_PROVIDERS)[number];

export const createPricingPlanSchema = z
  .object({
    planCode: z
      .string()
      .trim()
      .min(4)
      .max(64)
      .regex(/^[A-Z0-9_]+$/, 'planCode must be uppercase letters, digits, and underscores.'),
    systemCode: z.string().trim().min(4).max(48),
    displayName: z.string().trim().min(3).max(120),
    organizationType: z.string().trim().min(2).max(64),
    pricingModel: z.enum(PRICING_MODELS),
    description: z.string().trim().max(500).default(''),
    currencyCode: z.string().trim().length(3).default('GHS'),
    unitPrice: z.number().min(0).max(10_000_000),
    baseFixedFee: z.number().min(0).max(10_000_000).default(0),
    billingCycle: z.enum(['MONTHLY', 'ANNUAL', 'CUSTOM']).default('MONTHLY'),
    taxRatePct: z.number().min(0).max(100).default(0),
    gracePeriodDays: z.number().int().min(0).max(90).default(7),
    discountRules: z
      .object({
        annualDiscountPct: z.number().min(0).max(50).optional(),
        volumeTiers: z
          .array(
            z.object({
              minUnits: z.number().int().min(1),
              discountPct: z.number().min(0).max(50)
            })
          )
          .optional()
      })
      .default({})
  })
  .strict();

export const publishPricingVersionSchema = z
  .object({
    currencyCode: z.string().trim().length(3).default('GHS'),
    unitPrice: z.number().min(0).max(10_000_000),
    baseFixedFee: z.number().min(0).max(10_000_000).default(0),
    billingCycle: z.enum(['MONTHLY', 'ANNUAL', 'CUSTOM']).default('MONTHLY'),
    taxRatePct: z.number().min(0).max(100).default(0),
    gracePeriodDays: z.number().int().min(0).max(90).default(7),
    effectiveFrom: z.string().datetime().optional(),
    discountRules: z
      .object({
        annualDiscountPct: z.number().min(0).max(50).optional(),
        volumeTiers: z
          .array(
            z.object({
              minUnits: z.number().int().min(1),
              discountPct: z.number().min(0).max(50)
            })
          )
          .optional()
      })
      .default({}),
    approvalRequestId: z.string().uuid()
  })
  .strict();

export const quoteCalculationSchema = z
  .object({
    planCode: z.string().trim().min(4).max(64),
    unitCount: z.number().int().min(1).max(5_000_000),
    billingCycleOverride: z.enum(['MONTHLY', 'ANNUAL', 'CUSTOM']).optional(),
    customDiscountPct: z.number().min(0).max(50).optional()
  })
  .strict();

export const createSubscriptionSchema = z
  .object({
    tenantId: z.string().uuid(),
    planCode: z.string().trim().min(4).max(64),
    unitCount: z.number().int().min(1).max(5_000_000),
    billingCycle: z.enum(['MONTHLY', 'ANNUAL', 'CUSTOM']).optional(),
    customDiscountPct: z.number().min(0).max(50).default(0),
    periodDays: z.number().int().min(1).max(730).optional()
  })
  .strict();

export const initiatePaymentSchema = z
  .object({
    tenantId: z.string().uuid(),
    invoiceId: z.string().uuid(),
    providerCode: z.enum(PAYMENT_PROVIDERS),
    idempotencyKey: z
      .string()
      .trim()
      .min(8)
      .max(128)
      .regex(/^[A-Za-z0-9:._-]+$/)
  })
  .strict();

export const providerWebhookPayloadSchema = z
  .object({
    paymentRef: z.string().trim().min(8).max(64),
    providerTransactionRef: z.string().trim().min(6).max(128),
    merchantAccountId: z.string().trim().min(3).max(128),
    tenantId: z.string().uuid(),
    invoiceNumber: z.string().trim().min(6).max(64),
    amount: z.number().positive(),
    currency: z.string().trim().length(3),
    providerStatus: z.enum(['SUCCESS', 'FAILED', 'PENDING']),
    paidAt: z.string().datetime().optional()
  })
  .strict();

export const renewSubscriptionSchema = z
  .object({
    unitCount: z.number().int().min(1).max(5_000_000).optional()
  })
  .strict();

export const evaluateLifecycleSchema = z
  .object({
    asOfIso: z.string().datetime().optional()
  })
  .strict();

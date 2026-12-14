import { z } from 'zod';

const CURRENCY_CODE = z
  .string()
  .trim()
  .length(3)
  .regex(/^[A-Za-z]{3}$/, 'Currency must be a 3-letter ISO-4217 code.');

export const recordFxRateSchema = z
  .object({
    baseCurrency: CURRENCY_CODE,
    quoteCurrency: CURRENCY_CODE,
    rate: z.number().positive().max(1_000_000),
    providerSource: z.string().trim().min(3).max(120),
    retrievedAt: z.string().datetime().optional(),
    validHours: z.number().min(0.05).max(8760).default(24),
    validUntil: z.string().datetime().optional()
  })
  .strict();

export const convertCurrencySchema = z
  .object({
    amount: z.number().min(0).max(10_000_000_000),
    baseCurrency: CURRENCY_CODE,
    quoteCurrency: CURRENCY_CODE,
    asOfIso: z.string().datetime().optional()
  })
  .strict();

export const createLanguagePackSchema = z
  .object({
    languageCode: z
      .string()
      .trim()
      .min(2)
      .max(12)
      .regex(/^[a-z]{2,3}(-[a-zA-Z]{2,4})?$/, 'Invalid BCP-47 languageCode.'),
    displayName: z.string().trim().min(2).max(80),
    nativeName: z.string().trim().min(2).max(80),
    fallbackLanguageCode: z.string().trim().min(2).max(12).default('en'),
    localeTag: z.string().trim().min(2).max(20),
    direction: z.enum(['LTR', 'RTL']).default('LTR'),
    dateFormat: z.string().trim().min(4).max(32).default('YYYY-MM-DD'),
    approved: z.boolean().default(false)
  })
  .strict();

export const upsertTranslationSchema = z
  .object({
    translationKey: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .regex(/^[a-z0-9._-]+$/i, 'translationKey must contain alphanumeric characters and ._- delimiters.'),
    category: z.enum(['UI', 'NOTIFICATION', 'LEGAL', 'FINANCIAL']).default('UI'),
    translatedText: z.string().trim().min(1).max(4000),
    source: z.enum(['HUMAN_VERIFIED', 'AUTOMATIC_MACHINE']).default('HUMAN_VERIFIED'),
    isProtectedLegalOrFinancial: z.boolean().default(false)
  })
  .strict();

export const setTenantLanguageSchema = z
  .object({
    languageCode: z.string().trim().min(2).max(12)
  })
  .strict();

export const regionalFormatSchema = z
  .object({
    localeTag: z.string().trim().min(2).max(20).default('en-GH'),
    currencyCode: CURRENCY_CODE.default('GHS'),
    amount: z.number().min(-1e12).max(1e12),
    numericValue: z.number().min(-1e12).max(1e12).optional(),
    isoDate: z.string().datetime().optional()
  })
  .strict();

export const renderNotificationSchema = z
  .object({
    tenantId: z.string().uuid(),
    templateKey: z.string().trim().min(2).max(120),
    variables: z.record(z.union([z.string(), z.number()])).default({})
  })
  .strict();

import { getPrisma } from '../../core/database/prisma';
import { AppError } from '../../core/errors/AppError';
import { resolveRuntimeSecretForInternalService } from '../permissions/secretsVault.service';

export const CORE_SUPPORTED_CURRENCIES = ['GHS', 'NGN', 'USD', 'GBP', 'EUR', 'CAD', 'ZAR', 'KES', 'XOF', 'AUD', 'JPY', 'CHF'] as const;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

const DEFAULT_LANGUAGE_PACKS: Array<{
  languageCode: string;
  displayName: string;
  nativeName: string;
  fallbackLanguageCode: string;
  localeTag: string;
  direction: 'LTR' | 'RTL';
  dateFormat: string;
  approved: boolean;
}> = [
  { languageCode: 'en', displayName: 'English', nativeName: 'English', fallbackLanguageCode: 'en', localeTag: 'en-GH', direction: 'LTR', dateFormat: 'DD/MM/YYYY', approved: true },
  { languageCode: 'fr', displayName: 'French', nativeName: 'Français', fallbackLanguageCode: 'en', localeTag: 'fr-FR', direction: 'LTR', dateFormat: 'DD/MM/YYYY', approved: true },
  { languageCode: 'es', displayName: 'Spanish', nativeName: 'Español', fallbackLanguageCode: 'en', localeTag: 'es-ES', direction: 'LTR', dateFormat: 'DD/MM/YYYY', approved: true },
  { languageCode: 'pt', displayName: 'Portuguese', nativeName: 'Português', fallbackLanguageCode: 'en', localeTag: 'pt-PT', direction: 'LTR', dateFormat: 'DD/MM/YYYY', approved: true },
  { languageCode: 'tw', displayName: 'Twi (Akan)', nativeName: 'Twi', fallbackLanguageCode: 'en', localeTag: 'en-GH', direction: 'LTR', dateFormat: 'DD/MM/YYYY', approved: true },
  { languageCode: 'ar', displayName: 'Arabic', nativeName: 'العربية', fallbackLanguageCode: 'en', localeTag: 'ar-SA', direction: 'RTL', dateFormat: 'DD/MM/YYYY', approved: true }
];

let i18nSeeded = false;

export async function ensureDefaultLanguagePacks() {
  if (i18nSeeded) return;
  const prisma = getPrisma();
  for (const pack of DEFAULT_LANGUAGE_PACKS) {
    await prisma.languagePack.upsert({
      where: { languageCode: pack.languageCode },
      create: pack,
      update: {}
    });
  }
  i18nSeeded = true;
}

export function resetCurrencyI18nSeedFlagForTest() {
  i18nSeeded = false;
}

// =============================================================================
// 1. CENTRAL CURRENCY & EXCHANGE-RATE PROVENANCE SERVICE
// =============================================================================

export async function recordExchangeRateSnapshot(input: {
  actorId: string;
  baseCurrency: string;
  quoteCurrency: string;
  rate: number;
  providerSource: string;
  retrievedAt?: string;
  validHours: number;
  validUntil?: string;
}) {
  const base = input.baseCurrency.trim().toUpperCase();
  const quote = input.quoteCurrency.trim().toUpperCase();
  if (base === quote) {
    throw new AppError(400, 'IDENTICAL_CURRENCY_PAIR', 'baseCurrency and quoteCurrency must be distinct.');
  }
  const retrievedAt = input.retrievedAt ? new Date(input.retrievedAt) : new Date();
  const validUntil = input.validUntil
    ? new Date(input.validUntil)
    : new Date(retrievedAt.getTime() + input.validHours * 60 * 60 * 1000);
  if (validUntil <= retrievedAt) {
    throw new AppError(400, 'INVALID_RATE_VALIDITY_WINDOW', 'validUntil must be strictly after retrievedAt.');
  }

  const prisma = getPrisma();
  const created = await prisma.exchangeRateSnapshot.create({
    data: {
      baseCurrency: base,
      quoteCurrency: quote,
      rate: input.rate,
      providerSource: input.providerSource.trim(),
      retrievedAt,
      validUntil,
      recordedById: input.actorId
    }
  });

  return {
    snapshot: {
      ...created,
      rate: Number(created.rate)
    }
  };
}

/**
 * Honest external FX provider synchronization hook.
 * Returns 503 FX_PROVIDER_NOT_CONFIGURED when external API credentials are not provisioned in Managed Secrets Vault.
 */
export async function syncExternalFxProvider() {
  const urlSecret = await resolveRuntimeSecretForInternalService('FX_PROVIDER_API_URL');
  const keySecret = await resolveRuntimeSecretForInternalService('FX_PROVIDER_API_KEY');
  if (!urlSecret || !keySecret) {
    throw new AppError(
      503,
      'FX_PROVIDER_NOT_CONFIGURED',
      'External FX provider API URL or API key is not configured in Managed Secrets Vault. Record verified treasury snapshots via POST /api/v1/i18n/currency/rates or provision FX provider credentials.'
    );
  }
  return { configured: true, providerUrlHost: new URL(urlSecret.value).hostname };
}

export async function listExchangeRateHistory(filter: { baseCurrency?: string; quoteCurrency?: string; limit?: number }) {
  const prisma = getPrisma();
  const rows = await prisma.exchangeRateSnapshot.findMany({
    where: {
      ...(filter.baseCurrency ? { baseCurrency: filter.baseCurrency.trim().toUpperCase() } : {}),
      ...(filter.quoteCurrency ? { quoteCurrency: filter.quoteCurrency.trim().toUpperCase() } : {})
    },
    orderBy: { retrievedAt: 'desc' },
    take: Math.min(200, Math.max(1, filter.limit || 50))
  });
  return {
    supportedCoreCurrencies: CORE_SUPPORTED_CURRENCIES,
    snapshots: rows.map((r) => ({
      ...r,
      rate: Number(r.rate),
      isCurrentlyValid: r.validUntil > new Date()
    }))
  };
}

/**
 * Resolves an authentic FX rate snapshot (direct or inverse) with strict validity checks.
 * Supports historical asOfIso lookup for audit provenance.
 */
export async function convertCurrencyAmount(input: {
  amount: number;
  baseCurrency: string;
  quoteCurrency: string;
  asOfIso?: string;
}) {
  const base = input.baseCurrency.trim().toUpperCase();
  const quote = input.quoteCurrency.trim().toUpperCase();

  if (base === quote) {
    return {
      baseCurrency: base,
      quoteCurrency: quote,
      originalAmount: round2(input.amount),
      convertedAmount: round2(input.amount),
      rate: 1,
      inverted: false,
      providerSource: 'IDENTITY',
      retrievedAt: new Date().toISOString(),
      validUntil: null,
      displayEstimateOnly: true
    };
  }

  const prisma = getPrisma();
  const lookupTime = input.asOfIso ? new Date(input.asOfIso) : new Date();
  const isHistoricalQuery = Boolean(input.asOfIso);

  const findPair = async (b: string, q: string) =>
    prisma.exchangeRateSnapshot.findFirst({
      where: {
        baseCurrency: b,
        quoteCurrency: q,
        retrievedAt: { lte: lookupTime }
      },
      orderBy: { retrievedAt: 'desc' }
    });

  let snapshot = await findPair(base, quote);
  let inverted = false;
  if (!snapshot) {
    snapshot = await findPair(quote, base);
    if (snapshot) inverted = true;
  }

  if (!snapshot) {
    throw new AppError(
      404,
      'FX_RATE_NOT_FOUND',
      `No exchange-rate snapshot exists for ${base}/${quote}${isHistoricalQuery ? ` as of ${lookupTime.toISOString()}` : ''}.`
    );
  }

  if (!isHistoricalQuery && snapshot.validUntil <= lookupTime) {
    throw new AppError(
      409,
      'FX_RATE_EXPIRED',
      `Latest exchange-rate snapshot for ${base}/${quote} expired at ${snapshot.validUntil.toISOString()}. Record or sync a fresh rate.`
    );
  }

  const rawRate = Number(snapshot.rate);
  const effectiveRate = inverted ? 1 / rawRate : rawRate;
  const convertedAmount = round2(input.amount * effectiveRate);

  return {
    snapshotId: snapshot.id,
    baseCurrency: base,
    quoteCurrency: quote,
    originalAmount: round2(input.amount),
    convertedAmount,
    rate: Number(effectiveRate.toFixed(8)),
    inverted,
    providerSource: snapshot.providerSource,
    retrievedAt: snapshot.retrievedAt.toISOString(),
    validUntil: snapshot.validUntil.toISOString(),
    historicalLookup: isHistoricalQuery,
    displayEstimateOnly: true
  };
}

/**
 * Renders a historical BillingInvoice in any requested display currency while strictly preserving
 * its original contractual currency & amount (never alters settlement obligations when FX rates move!).
 */
export async function renderInvoiceInDisplayCurrency(invoiceId: string, targetCurrency: string, asOfIso?: string) {
  const prisma = getPrisma();
  const invoice = await prisma.billingInvoice.findUnique({ where: { id: invoiceId } });
  if (!invoice) {
    throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
  }

  const target = targetCurrency.trim().toUpperCase();
  const convTotal = await convertCurrencyAmount({
    amount: Number(invoice.totalAmount),
    baseCurrency: invoice.currencyCode,
    quoteCurrency: target,
    asOfIso
  });
  const convOutstanding = round2(Number(invoice.outstandingBalance) * convTotal.rate);
  const convPaid = round2(Number(invoice.amountPaid) * convTotal.rate);

  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    status: invoice.status,
    originalObligation: {
      currencyCode: invoice.currencyCode,
      totalAmount: Number(invoice.totalAmount),
      amountPaid: Number(invoice.amountPaid),
      outstandingBalance: Number(invoice.outstandingBalance),
      settlementObligationUnchanged: true
    },
    displayConversion: {
      displayCurrencyCode: target,
      estimatedTotalAmount: convTotal.convertedAmount,
      estimatedAmountPaid: convPaid,
      estimatedOutstandingBalance: convOutstanding,
      rate: convTotal.rate,
      providerSource: convTotal.providerSource,
      retrievedAt: convTotal.retrievedAt,
      validUntil: convTotal.validUntil,
      displayEstimateOnly: true,
      disclaimer:
        'Display estimate only. Contractual invoice obligations and actual payment settlement strictly use the original invoice currency and amount.'
    }
  };
}

// =============================================================================
// 2. CENTRAL MULTILINGUAL, FALLBACK & PROTECTED LEGAL/FINANCIAL WORDING SERVICE
// =============================================================================

export async function listLanguagePacks(approvedOnly = false) {
  await ensureDefaultLanguagePacks();
  const prisma = getPrisma();
  const packs = await prisma.languagePack.findMany({
    where: approvedOnly ? { approved: true } : undefined,
    orderBy: { languageCode: 'asc' },
    include: { _count: { select: { translations: true } } }
  });
  return { languagePacks: packs };
}

export async function createOrApproveLanguagePack(input: {
  actorId: string;
  languageCode: string;
  displayName: string;
  nativeName: string;
  fallbackLanguageCode: string;
  localeTag: string;
  direction: 'LTR' | 'RTL';
  dateFormat: string;
  approved: boolean;
}) {
  await ensureDefaultLanguagePacks();
  const prisma = getPrisma();
  const code = input.languageCode.trim().toLowerCase();
  const pack = await prisma.languagePack.upsert({
    where: { languageCode: code },
    create: {
      languageCode: code,
      displayName: input.displayName.trim(),
      nativeName: input.nativeName.trim(),
      fallbackLanguageCode: input.fallbackLanguageCode.trim().toLowerCase(),
      localeTag: input.localeTag.trim(),
      direction: input.direction,
      dateFormat: input.dateFormat.trim(),
      approved: input.approved,
      approvedById: input.approved ? input.actorId : null
    },
    update: {
      displayName: input.displayName.trim(),
      nativeName: input.nativeName.trim(),
      fallbackLanguageCode: input.fallbackLanguageCode.trim().toLowerCase(),
      localeTag: input.localeTag.trim(),
      direction: input.direction,
      dateFormat: input.dateFormat.trim(),
      approved: input.approved,
      approvedById: input.approved ? input.actorId : undefined
    }
  });
  return { languagePack: pack };
}

/**
 * Manages translation entries with strict legal/financial protection:
 * - Unverified AUTOMATIC_MACHINE translations are strictly blocked for LEGAL, FINANCIAL, or protected keys.
 * - Prevents downgrade attacks attempting to overwrite an existing protected key with AUTOMATIC_MACHINE.
 */
export async function upsertTranslationEntry(params: {
  languageCode: string;
  actorId: string;
  translationKey: string;
  category: 'UI' | 'NOTIFICATION' | 'LEGAL' | 'FINANCIAL';
  translatedText: string;
  source: 'HUMAN_VERIFIED' | 'AUTOMATIC_MACHINE';
  isProtectedLegalOrFinancial: boolean;
}) {
  await ensureDefaultLanguagePacks();
  const prisma = getPrisma();
  const code = params.languageCode.trim().toLowerCase();
  const pack = await prisma.languagePack.findUnique({ where: { languageCode: code } });
  if (!pack) {
    throw new AppError(404, 'LANGUAGE_PACK_NOT_FOUND', `Language pack '${code}' not found.`);
  }

  const key = params.translationKey.trim();
  // Check if this key is already protected in this pack OR in the canonical English baseline!
  const existingProtectedAnywhere = await prisma.translationEntry.findFirst({
    where: {
      translationKey: key,
      OR: [{ isProtectedLegalOrFinancial: true }, { category: { in: ['LEGAL', 'FINANCIAL'] } }]
    }
  });

  const effectiveProtected =
    params.isProtectedLegalOrFinancial ||
    params.category === 'LEGAL' ||
    params.category === 'FINANCIAL' ||
    Boolean(existingProtectedAnywhere);

  if (effectiveProtected && params.source !== 'HUMAN_VERIFIED') {
    throw new AppError(
      403,
      'PROTECTED_TEXT_REQUIRES_VERIFIED_TRANSLATION',
      `Translation key '${key}' contains protected legal or financial wording and cannot be modified by unverified AUTOMATIC_MACHINE translation.`
    );
  }

  const now = new Date();
  const entry = await prisma.translationEntry.upsert({
    where: { languagePackId_translationKey: { languagePackId: pack.id, translationKey: key } },
    create: {
      languagePackId: pack.id,
      translationKey: key,
      category: existingProtectedAnywhere?.category || params.category,
      translatedText: params.translatedText,
      source: params.source,
      isProtectedLegalOrFinancial: effectiveProtected,
      verifiedById: params.source === 'HUMAN_VERIFIED' ? params.actorId : null,
      verifiedAt: params.source === 'HUMAN_VERIFIED' ? now : null
    },
    update: {
      category: existingProtectedAnywhere?.category || params.category,
      translatedText: params.translatedText,
      source: params.source,
      isProtectedLegalOrFinancial: effectiveProtected,
      verifiedById: params.source === 'HUMAN_VERIFIED' ? params.actorId : null,
      verifiedAt: params.source === 'HUMAN_VERIFIED' ? now : null
    }
  });

  return { entry };
}

export async function setTenantLanguagePreference(tenantId: string, languageCode: string) {
  await ensureDefaultLanguagePacks();
  const prisma = getPrisma();
  const code = languageCode.trim().toLowerCase();
  const pack = await prisma.languagePack.findUnique({ where: { languageCode: code } });
  if (!pack) {
    throw new AppError(404, 'LANGUAGE_PACK_NOT_FOUND', `Language pack '${code}' is not registered.`);
  }
  if (!pack.approved) {
    throw new AppError(403, 'LANGUAGE_PACK_NOT_APPROVED', `Language pack '${code}' has not been approved by Developer.`);
  }

  const tenant = await prisma.globalTenant.findUnique({ where: { id: tenantId } });
  if (!tenant) throw new AppError(404, 'TENANT_NOT_FOUND', 'Tenant not found.');

  const updated = await prisma.globalTenant.update({
    where: { id: tenant.id },
    data: { languageCode: pack.languageCode },
    select: { id: true, tenantUid: true, officialName: true, languageCode: true, currencyCode: true }
  });

  return { tenant: updated, languagePack: pack };
}

/**
 * Resolves a tenant's translation bundle with deterministic fallback:
 * tenantLanguage -> fallbackLanguageCode -> 'en'.
 */
export async function resolveTenantTranslationBundle(tenantId: string, overrideLangCode?: string) {
  await ensureDefaultLanguagePacks();
  const prisma = getPrisma();
  const tenant = await prisma.globalTenant.findUnique({ where: { id: tenantId } });
  if (!tenant) throw new AppError(404, 'TENANT_NOT_FOUND', 'Tenant not found.');

  const requestedCode = (overrideLangCode || tenant.languageCode || 'en').trim().toLowerCase();
  const primaryPack =
    (await prisma.languagePack.findUnique({ where: { languageCode: requestedCode } })) ||
    (await prisma.languagePack.findUnique({ where: { languageCode: 'en' } }));
  if (!primaryPack) {
    throw new AppError(500, 'DEFAULT_LANGUAGE_PACK_MISSING', 'Baseline English language pack missing.');
  }

  const chainCodes = Array.from(new Set([primaryPack.languageCode, primaryPack.fallbackLanguageCode, 'en']));
  const packs = await prisma.languagePack.findMany({
    where: { languageCode: { in: chainCodes } },
    include: { translations: true }
  });

  const packByCode = new Map(packs.map((p) => [p.languageCode, p]));
  const allKeys = new Set<string>();
  for (const p of packs) {
    for (const t of p.translations) allKeys.add(t.translationKey);
  }

  const entries: Record<
    string,
    {
      text: string;
      category: string;
      isProtectedLegalOrFinancial: boolean;
      resolvedFromLanguage: string;
      fallbackUsed: boolean;
    }
  > = {};

  for (const key of allKeys) {
    for (const code of chainCodes) {
      const p = packByCode.get(code);
      const found = p?.translations.find((t) => t.translationKey === key);
      if (found) {
        entries[key] = {
          text: found.translatedText,
          category: found.category,
          isProtectedLegalOrFinancial: found.isProtectedLegalOrFinancial,
          resolvedFromLanguage: code,
          fallbackUsed: code !== primaryPack.languageCode
        };
        break;
      }
    }
  }

  return {
    tenantUid: tenant.tenantUid,
    requestedLanguage: primaryPack.languageCode,
    localeTag: primaryPack.localeTag,
    direction: primaryPack.direction,
    fallbackChain: chainCodes,
    entries
  };
}

export function formatRegionalDisplay(input: {
  localeTag: string;
  currencyCode: string;
  amount: number;
  numericValue?: number;
  isoDate?: string;
}) {
  const locale = input.localeTag.trim();
  const currency = input.currencyCode.trim().toUpperCase();
  const dateObj = input.isoDate ? new Date(input.isoDate) : new Date();

  let formattedCurrency: string;
  let formattedNumber: string;
  let formattedDate: string;
  try {
    formattedCurrency = new Intl.NumberFormat(locale, { style: 'currency', currency }).format(input.amount);
    formattedNumber = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(input.numericValue ?? input.amount);
    formattedDate = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(dateObj);
  } catch {
    throw new AppError(400, 'INVALID_LOCALE_OR_CURRENCY', `Invalid localeTag '${locale}' or currencyCode '${currency}'.`);
  }

  return {
    localeTag: locale,
    currencyCode: currency,
    formattedCurrency,
    formattedNumber,
    formattedDate
  };
}

export async function renderTranslatedNotification(input: {
  tenantId: string;
  templateKey: string;
  variables: Record<string, string | number>;
}) {
  const bundle = await resolveTenantTranslationBundle(input.tenantId);
  const entry = bundle.entries[input.templateKey];
  if (!entry) {
    throw new AppError(404, 'NOTIFICATION_TEMPLATE_NOT_FOUND', `Translation key '${input.templateKey}' not found in fallback chain.`);
  }
  const renderedText = entry.text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, varName: string) => {
    const val = input.variables[varName];
    return val !== undefined ? String(val) : `{{${varName}}}`;
  });
  return {
    tenantUid: bundle.tenantUid,
    templateKey: input.templateKey,
    languageUsed: entry.resolvedFromLanguage,
    fallbackUsed: entry.fallbackUsed,
    renderedText
  };
}

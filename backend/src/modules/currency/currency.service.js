'use strict';

const https = require('https');
const { readPersistentStore, writePersistentStore } = require('../../core/database/persistentStore');
const socketServer = require('../../core/socket/socketServer');
const { AppError } = require('../../middleware/error.middleware');

/**
 * GBS Global Multi-Currency & Live Exchange Rate Service
 *
 * 1. Tenant Accounting Currency:
 *    - Accountant (or Headmaster) selects the institution's preferred country currency.
 *    - Persisted per tenantId in persistentStore and broadcast live via Socket.IO so
 *      Accountant, Headmaster Auditing, Student, Parent, HR, and Stationery reflect it immediately.
 * 2. Developer Live Exchange Rate & Currency Converter:
 *    - Tracks USD-base exchange rates across 36+ world currencies (USD -> GHS Cedis, GBP, EUR, NGN, KES, INR, etc.).
 *    - Supports live market refresh, Developer rate verification stamps, custom official rate overrides,
 *      and rate-change audit history.
 */

const CURRENCY_CATALOG = [
  { code: 'GHS', name: 'Ghanaian Cedi', symbol: 'GH₵', countryCode: 'GH', countryName: 'Ghana', flag: '🇬🇭', decimals: 2, defaultRatePerUsd: 15.45 },
  { code: 'USD', name: 'US Dollar', symbol: '$', countryCode: 'US', countryName: 'United States', flag: '🇺🇸', decimals: 2, defaultRatePerUsd: 1.0 },
  { code: 'GBP', name: 'British Pound Sterling', symbol: '£', countryCode: 'GB', countryName: 'United Kingdom', flag: '🇬🇧', decimals: 2, defaultRatePerUsd: 0.79 },
  { code: 'EUR', name: 'Euro', symbol: '€', countryCode: 'EU', countryName: 'European Union', flag: '🇪🇺', decimals: 2, defaultRatePerUsd: 0.92 },
  { code: 'NGN', name: 'Nigerian Naira', symbol: '₦', countryCode: 'NG', countryName: 'Nigeria', flag: '🇳🇬', decimals: 2, defaultRatePerUsd: 1580.0 },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh', countryCode: 'KE', countryName: 'Kenya', flag: '🇰🇪', decimals: 2, defaultRatePerUsd: 129.5 },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R', countryCode: 'ZA', countryName: 'South Africa', flag: '🇿🇦', decimals: 2, defaultRatePerUsd: 18.2 },
  { code: 'XOF', name: 'West African CFA Franc', symbol: 'CFA', countryCode: 'SN', countryName: 'Senegal / Côte d’Ivoire / Togo / Benin', flag: '🇸🇳', decimals: 0, defaultRatePerUsd: 604.0 },
  { code: 'XAF', name: 'Central African CFA Franc', symbol: 'FCFA', countryCode: 'CM', countryName: 'Cameroon / Central Africa', flag: '🇨🇲', decimals: 0, defaultRatePerUsd: 604.0 },
  { code: 'UGX', name: 'Ugandan Shilling', symbol: 'USh', countryCode: 'UG', countryName: 'Uganda', flag: '🇺🇬', decimals: 0, defaultRatePerUsd: 3710.0 },
  { code: 'TZS', name: 'Tanzanian Shilling', symbol: 'TSh', countryCode: 'TZ', countryName: 'Tanzania', flag: '🇹🇿', decimals: 0, defaultRatePerUsd: 2650.0 },
  { code: 'RWF', name: 'Rwandan Franc', symbol: 'RF', countryCode: 'RW', countryName: 'Rwanda', flag: '🇷🇼', decimals: 0, defaultRatePerUsd: 1375.0 },
  { code: 'ETB', name: 'Ethiopian Birr', symbol: 'Br', countryCode: 'ET', countryName: 'Ethiopia', flag: '🇪🇹', decimals: 2, defaultRatePerUsd: 124.5 },
  { code: 'EGP', name: 'Egyptian Pound', symbol: 'E£', countryCode: 'EG', countryName: 'Egypt', flag: '🇪🇬', decimals: 2, defaultRatePerUsd: 49.6 },
  { code: 'MAD', name: 'Moroccan Dirham', symbol: 'MAD', countryCode: 'MA', countryName: 'Morocco', flag: '🇲🇦', decimals: 2, defaultRatePerUsd: 9.95 },
  { code: 'ZMW', name: 'Zambian Kwacha', symbol: 'ZK', countryCode: 'ZM', countryName: 'Zambia', flag: '🇿🇲', decimals: 2, defaultRatePerUsd: 27.4 },
  { code: 'BWP', name: 'Botswana Pula', symbol: 'P', countryCode: 'BW', countryName: 'Botswana', flag: '🇧🇼', decimals: 2, defaultRatePerUsd: 13.7 },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', countryCode: 'IN', countryName: 'India', flag: '🇮🇳', decimals: 2, defaultRatePerUsd: 84.4 },
  { code: 'PKR', name: 'Pakistani Rupee', symbol: 'Rs', countryCode: 'PK', countryName: 'Pakistan', flag: '🇵🇰', decimals: 2, defaultRatePerUsd: 278.5 },
  { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳', countryCode: 'BD', countryName: 'Bangladesh', flag: '🇧🇩', decimals: 2, defaultRatePerUsd: 119.8 },
  { code: 'CNY', name: 'Chinese Yuan Renminbi', symbol: '¥', countryCode: 'CN', countryName: 'China', flag: '🇨🇳', decimals: 2, defaultRatePerUsd: 7.24 },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', countryCode: 'JP', countryName: 'Japan', flag: '🇯🇵', decimals: 0, defaultRatePerUsd: 153.5 },
  { code: 'KRW', name: 'South Korean Won', symbol: '₩', countryCode: 'KR', countryName: 'South Korea', flag: '🇰🇷', decimals: 0, defaultRatePerUsd: 1395.0 },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$', countryCode: 'CA', countryName: 'Canada', flag: '🇨🇦', decimals: 2, defaultRatePerUsd: 1.4 },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', countryCode: 'AU', countryName: 'Australia', flag: '🇦🇺', decimals: 2, defaultRatePerUsd: 1.54 },
  { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', countryCode: 'NZ', countryName: 'New Zealand', flag: '🇳🇿', decimals: 2, defaultRatePerUsd: 1.69 },
  { code: 'BRL', name: 'Brazilian Real', symbol: 'R$', countryCode: 'BR', countryName: 'Brazil', flag: '🇧🇷', decimals: 2, defaultRatePerUsd: 5.82 },
  { code: 'MXN', name: 'Mexican Peso', symbol: 'MX$', countryCode: 'MX', countryName: 'Mexico', flag: '🇲🇽', decimals: 2, defaultRatePerUsd: 20.3 },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED', countryCode: 'AE', countryName: 'United Arab Emirates', flag: '🇦🇪', decimals: 2, defaultRatePerUsd: 3.6725 },
  { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR', countryCode: 'SA', countryName: 'Saudi Arabia', flag: '🇸🇦', decimals: 2, defaultRatePerUsd: 3.75 },
  { code: 'QAR', name: 'Qatari Riyal', symbol: 'QAR', countryCode: 'QA', countryName: 'Qatar', flag: '🇶🇦', decimals: 2, defaultRatePerUsd: 3.64 },
  { code: 'TRY', name: 'Turkish Lira', symbol: '₺', countryCode: 'TR', countryName: 'Turkey', flag: '🇹🇷', decimals: 2, defaultRatePerUsd: 34.6 },
  { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp', countryCode: 'ID', countryName: 'Indonesia', flag: '🇮🇩', decimals: 0, defaultRatePerUsd: 15850.0 },
  { code: 'PHP', name: 'Philippine Peso', symbol: '₱', countryCode: 'PH', countryName: 'Philippines', flag: '🇵🇭', decimals: 2, defaultRatePerUsd: 58.6 },
  { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM', countryCode: 'MY', countryName: 'Malaysia', flag: '🇲🇾', decimals: 2, defaultRatePerUsd: 4.46 },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', countryCode: 'SG', countryName: 'Singapore', flag: '🇸🇬', decimals: 2, defaultRatePerUsd: 1.34 },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', countryCode: 'CH', countryName: 'Switzerland', flag: '🇨🇭', decimals: 2, defaultRatePerUsd: 0.88 },
  { code: 'RUB', name: 'Russian Ruble', symbol: '₽', countryCode: 'RU', countryName: 'Russia', flag: '🇷🇺', decimals: 2, defaultRatePerUsd: 98.5 }
];

const CURRENCY_MAP = new Map(CURRENCY_CATALOG.map((c) => [c.code, c]));

function buildDefaultRatesMap() {
  const out = {};
  for (const c of CURRENCY_CATALOG) {
    out[c.code] = c.defaultRatePerUsd;
  }
  return out;
}

function getCurrencyMeta(code = 'GHS') {
  const norm = String(code || 'GHS').trim().toUpperCase();
  return CURRENCY_MAP.get(norm) || null;
}

function getCatalog() {
  return CURRENCY_CATALOG.map((c) => ({ ...c }));
}

function fetchLiveMarketRatesFromNetwork(timeoutMs = 5500) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      'https://open.er-api.com/v6/latest/USD',
      { timeout: timeoutMs, headers: { 'User-Agent': 'GBS-School-Management-System/3.0' } },
      (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return reject(new Error(`FX feed HTTP ${res.statusCode}`));
        }
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
          if (body.length > 512000) {
            req.destroy();
            reject(new Error('FX feed response exceeded safe size'));
          }
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            if (!parsed || !parsed.rates || typeof parsed.rates !== 'object') {
              return reject(new Error('Invalid FX payload'));
            }
            resolve({
              rates: parsed.rates,
              providerTimeUtc: parsed.time_last_update_utc || new Date().toISOString(),
              nextUpdateUtc: parsed.time_next_update_utc || null,
              source: 'LIVE_OPEN_ER_API'
            });
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Live FX rate request timed out'));
    });
    req.on('error', reject);
  });
}

function readStoredRatesState() {
  const store = readPersistentStore();
  const saved = store.currencyExchangeState || {};
  const mergedRates = {
    ...buildDefaultRatesMap(),
    ...(saved.rates && typeof saved.rates === 'object' ? saved.rates : {})
  };
  return {
    baseCurrency: 'USD',
    rates: mergedRates,
    developerOverrides: saved.developerOverrides && typeof saved.developerOverrides === 'object' ? saved.developerOverrides : {},
    source: saved.source || 'BENCHMARK_DEFAULT',
    fetchedAt: saved.fetchedAt || null,
    providerTimeUtc: saved.providerTimeUtc || null,
    verifiedAt: saved.verifiedAt || null,
    verifiedBy: saved.verifiedBy || null,
    rateHistory: Array.isArray(saved.rateHistory) ? saved.rateHistory : []
  };
}

function getEffectiveRatesSnapshot() {
  const state = readStoredRatesState();
  const effectiveRates = { ...state.rates };
  for (const [code, overrideInfo] of Object.entries(state.developerOverrides || {})) {
    const num = Number(overrideInfo?.ratePerUsd);
    if (Number.isFinite(num) && num > 0) {
      effectiveRates[code] = num;
    }
  }
  effectiveRates.USD = 1.0;

  const currencies = CURRENCY_CATALOG.map((meta) => {
    const ratePerUsd = Number(effectiveRates[meta.code] || meta.defaultRatePerUsd);
    const override = state.developerOverrides?.[meta.code] || null;
    const ghsPerUsd = Number(effectiveRates.GHS || 15.45);
    return {
      ...meta,
      ratePerUsd: Number(ratePerUsd.toFixed(6)),
      usdPerUnit: Number((1 / ratePerUsd).toFixed(6)),
      ratePerGhs: Number((ratePerUsd / ghsPerUsd).toFixed(6)),
      ghsPerUnit: Number((ghsPerUsd / ratePerUsd).toFixed(6)),
      isDeveloperVerifiedOverride: Boolean(override),
      overrideUpdatedAt: override?.updatedAt || null,
      overrideNote: override?.note || null
    };
  });

  return {
    baseCurrency: 'USD',
    source: state.source,
    fetchedAt: state.fetchedAt,
    providerTimeUtc: state.providerTimeUtc,
    verifiedAt: state.verifiedAt,
    verifiedBy: state.verifiedBy,
    rates: effectiveRates,
    currencies,
    rateHistory: state.rateHistory.slice(0, 60)
  };
}

async function refreshLiveMarketRates(actor = null) {
  const previous = readStoredRatesState();
  let livePayload = null;
  let fetchError = null;
  try {
    livePayload = await fetchLiveMarketRatesFromNetwork();
  } catch (err) {
    fetchError = err?.message || 'Unable to reach live FX feed';
  }

  const nowIso = new Date().toISOString();
  if (!livePayload) {
    return {
      refreshedFromLiveFeed: false,
      warning: `${fetchError}. Displaying last verified rates.`,
      snapshot: getEffectiveRatesSnapshot()
    };
  }

  const nextRates = { ...previous.rates };
  const changes = [];
  for (const meta of CURRENCY_CATALOG) {
    const incoming = Number(livePayload.rates[meta.code]);
    if (Number.isFinite(incoming) && incoming > 0) {
      const prevVal = Number(previous.rates[meta.code] || meta.defaultRatePerUsd);
      if (Math.abs(incoming - prevVal) / Math.max(prevVal, 0.0001) >= 0.0005) {
        changes.push({
          code: meta.code,
          previousRate: Number(prevVal.toFixed(4)),
          newRate: Number(incoming.toFixed(4))
        });
      }
      nextRates[meta.code] = Number(incoming.toFixed(6));
    }
  }
  nextRates.USD = 1.0;

  writePersistentStore((curr) => {
    const prevState = curr.currencyExchangeState || {};
    const history = Array.isArray(prevState.rateHistory) ? [...prevState.rateHistory] : [];
    history.unshift({
      id: `fx_sync_${Date.now()}`,
      action: 'LIVE_MARKET_REFRESH',
      source: livePayload.source,
      timestamp: nowIso,
      actor: actor?.email || 'DEVELOPER',
      changedCount: changes.length,
      sampleChanges: changes.slice(0, 10)
    });
    return {
      ...curr,
      currencyExchangeState: {
        ...prevState,
        baseCurrency: 'USD',
        rates: nextRates,
        source: livePayload.source,
        fetchedAt: nowIso,
        providerTimeUtc: livePayload.providerTimeUtc,
        verifiedAt: nowIso,
        verifiedBy: actor?.email || 'System Developer',
        rateHistory: history.slice(0, 100)
      }
    };
  });

  return {
    refreshedFromLiveFeed: true,
    changedCurrencies: changes.length,
    snapshot: getEffectiveRatesSnapshot()
  };
}

function developerVerifyOrSetRate({ currencyCode, ratePerUsd, note = '', clearOverride = false }, actor = {}) {
  const normCode = String(currencyCode || '').trim().toUpperCase();
  const meta = getCurrencyMeta(normCode);
  if (!meta) {
    throw new AppError(`Unsupported currency code: ${normCode || 'EMPTY'}`, 400);
  }
  if (normCode === 'USD' && !clearOverride && Number(ratePerUsd) !== 1) {
    throw new AppError('USD is the base reference currency (rate = 1.0).', 400);
  }

  const nowIso = new Date().toISOString();
  const previousSnap = getEffectiveRatesSnapshot();
  const prevRate = Number(previousSnap.rates[normCode] || meta.defaultRatePerUsd);

  if (!clearOverride) {
    const numRate = Number(ratePerUsd);
    if (!Number.isFinite(numRate) || numRate <= 0) {
      throw new AppError('Please provide a valid positive exchange rate per 1 USD.', 400);
    }
    writePersistentStore((curr) => {
      const prevState = curr.currencyExchangeState || {};
      const overrides = { ...(prevState.developerOverrides || {}) };
      overrides[normCode] = {
        ratePerUsd: Number(numRate.toFixed(6)),
        note: String(note || 'Verified by System Developer').trim().slice(0, 200),
        updatedAt: nowIso,
        updatedBy: actor?.email || 'gabosei48@gmail.com'
      };
      const history = Array.isArray(prevState.rateHistory) ? [...prevState.rateHistory] : [];
      history.unshift({
        id: `fx_dev_${Date.now()}`,
        action: 'DEVELOPER_RATE_VERIFIED',
        currencyCode: normCode,
        previousRate: Number(prevRate.toFixed(6)),
        newRate: Number(numRate.toFixed(6)),
        note: overrides[normCode].note,
        actor: actor?.email || 'gabosei48@gmail.com',
        timestamp: nowIso
      });
      return {
        ...curr,
        currencyExchangeState: {
          ...prevState,
          baseCurrency: 'USD',
          rates: { ...buildDefaultRatesMap(), ...(prevState.rates || {}) },
          developerOverrides: overrides,
          verifiedAt: nowIso,
          verifiedBy: actor?.email || 'gabosei48@gmail.com',
          rateHistory: history.slice(0, 100)
        }
      };
    });
  } else {
    writePersistentStore((curr) => {
      const prevState = curr.currencyExchangeState || {};
      const overrides = { ...(prevState.developerOverrides || {}) };
      delete overrides[normCode];
      const history = Array.isArray(prevState.rateHistory) ? [...prevState.rateHistory] : [];
      history.unshift({
        id: `fx_clr_${Date.now()}`,
        action: 'DEVELOPER_OVERRIDE_CLEARED',
        currencyCode: normCode,
        previousRate: Number(prevRate.toFixed(6)),
        actor: actor?.email || 'gabosei48@gmail.com',
        timestamp: nowIso
      });
      return {
        ...curr,
        currencyExchangeState: {
          ...prevState,
          developerOverrides: overrides,
          verifiedAt: nowIso,
          verifiedBy: actor?.email || 'gabosei48@gmail.com',
          rateHistory: history.slice(0, 100)
        }
      };
    });
  }

  return getEffectiveRatesSnapshot();
}

function convertCurrency({ amount, from = 'USD', to = 'GHS' }) {
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount < 0) {
    throw new AppError('Please enter a valid non-negative numeric amount to convert.', 400);
  }
  const fromCode = String(from || '').trim().toUpperCase();
  const toCode = String(to || '').trim().toUpperCase();
  const fromMeta = getCurrencyMeta(fromCode);
  const toMeta = getCurrencyMeta(toCode);
  if (!fromMeta) throw new AppError(`Unsupported source currency: ${fromCode}`, 400);
  if (!toMeta) throw new AppError(`Unsupported target currency: ${toCode}`, 400);

  const snap = getEffectiveRatesSnapshot();
  const fromPerUsd = Number(snap.rates[fromCode] || fromMeta.defaultRatePerUsd);
  const toPerUsd = Number(snap.rates[toCode] || toMeta.defaultRatePerUsd);

  const exchangeRate = toPerUsd / fromPerUsd;
  const inverseRate = fromPerUsd / toPerUsd;
  const convertedAmount = numAmount * exchangeRate;

  return {
    amount: numAmount,
    from: fromCode,
    to: toCode,
    fromMeta,
    toMeta,
    exchangeRate: Number(exchangeRate.toFixed(6)),
    inverseRate: Number(inverseRate.toFixed(6)),
    convertedAmount: Number(convertedAmount.toFixed(Math.max(2, toMeta.decimals))),
    formattedSource: `${fromMeta.symbol} ${numAmount.toLocaleString('en-US', { minimumFractionDigits: fromMeta.decimals, maximumFractionDigits: fromMeta.decimals })}`,
    formattedTarget: `${toMeta.symbol} ${convertedAmount.toLocaleString('en-US', { minimumFractionDigits: toMeta.decimals, maximumFractionDigits: toMeta.decimals })}`,
    rateSource: snap.source,
    rateTimestamp: snap.verifiedAt || snap.fetchedAt || new Date().toISOString()
  };
}

function getTenantCurrency(tenantId = 1) {
  const tid = String(parseInt(tenantId, 10) || 1);
  const store = readPersistentStore();
  const map = store.tenantCurrencies && typeof store.tenantCurrencies === 'object' ? store.tenantCurrencies : {};
  const saved = map[tid];
  if (saved && saved.currencyCode && getCurrencyMeta(saved.currencyCode)) {
    const meta = getCurrencyMeta(saved.currencyCode);
    return {
      tenantId: Number(tid),
      currencyCode: meta.code,
      currencyName: meta.name,
      currencySymbol: meta.symbol,
      countryCode: saved.countryCode || meta.countryCode,
      countryName: saved.countryName || meta.countryName,
      flag: meta.flag,
      decimals: meta.decimals,
      confirmedByAccountant: Boolean(saved.confirmedByAccountant),
      needsAccountantPrompt: !saved.confirmedByAccountant,
      updatedBy: saved.updatedBy || null,
      updatedByRole: saved.updatedByRole || null,
      updatedAt: saved.updatedAt || null,
      auditHistory: Array.isArray(saved.auditHistory) ? saved.auditHistory.slice(0, 25) : []
    };
  }

  const defaultMeta = getCurrencyMeta('GHS');
  return {
    tenantId: Number(tid),
    currencyCode: defaultMeta.code,
    currencyName: defaultMeta.name,
    currencySymbol: defaultMeta.symbol,
    countryCode: defaultMeta.countryCode,
    countryName: defaultMeta.countryName,
    flag: defaultMeta.flag,
    decimals: defaultMeta.decimals,
    confirmedByAccountant: false,
    needsAccountantPrompt: true,
    updatedBy: null,
    updatedByRole: null,
    updatedAt: null,
    auditHistory: []
  };
}

function setTenantCurrency(tenantId = 1, { currencyCode, countryCode, note = '' } = {}, actor = {}) {
  const tid = String(parseInt(tenantId, 10) || 1);
  const normCode = String(currencyCode || '').trim().toUpperCase();
  const meta = getCurrencyMeta(normCode);
  if (!meta) {
    throw new AppError(`Unsupported country currency code: ${normCode || 'EMPTY'}`, 400);
  }

  const nowIso = new Date().toISOString();
  const actorName = `${actor?.firstName || ''} ${actor?.lastName || ''}`.trim() || actor?.email || 'School Accountant';
  const actorRole = String(actor?.role || 'ACCOUNTANT').toUpperCase();
  const previous = getTenantCurrency(tid);

  let savedRecord = null;
  writePersistentStore((curr) => {
    const existingMap = curr.tenantCurrencies && typeof curr.tenantCurrencies === 'object' ? { ...curr.tenantCurrencies } : {};
    const prevEntry = existingMap[tid] || {};
    const prevHistory = Array.isArray(prevEntry.auditHistory) ? [...prevEntry.auditHistory] : [];
    prevHistory.unshift({
      id: `tcurr_${Date.now()}`,
      previousCurrency: previous.currencyCode,
      newCurrency: meta.code,
      newSymbol: meta.symbol,
      countryName: meta.countryName,
      changedBy: actorName,
      changedByEmail: actor?.email || null,
      changedByRole: actorRole,
      note: String(note || 'Preferred institutional accounting currency set').trim().slice(0, 240),
      timestamp: nowIso
    });
    savedRecord = {
      tenantId: Number(tid),
      currencyCode: meta.code,
      currencyName: meta.name,
      currencySymbol: meta.symbol,
      countryCode: String(countryCode || meta.countryCode).toUpperCase(),
      countryName: meta.countryName,
      flag: meta.flag,
      decimals: meta.decimals,
      confirmedByAccountant: true,
      updatedBy: actorName,
      updatedByEmail: actor?.email || null,
      updatedByRole: actorRole,
      updatedAt: nowIso,
      auditHistory: prevHistory.slice(0, 40)
    };
    existingMap[tid] = savedRecord;
    return {
      ...curr,
      tenantCurrencies: existingMap
    };
  });

  const payload = getTenantCurrency(tid);
  try {
    socketServer.emitToTenant(Number(tid), 'currency:tenant_updated', payload);
  } catch { }
  return payload;
}

module.exports = {
  CURRENCY_CATALOG,
  getCatalog,
  getCurrencyMeta,
  getEffectiveRatesSnapshot,
  refreshLiveMarketRates,
  developerVerifyOrSetRate,
  convertCurrency,
  getTenantCurrency,
  setTenantCurrency
};

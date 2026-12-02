import apiClient from "../api/client/apiClient";
import { hasActiveAuthSession } from "./tokenStorage";
import { setLiveExchangeRatesToGhs } from "./i18nCountryEngine";

/**
 * GBS System-Wide Institutional Currency & Exchange Rate Engine (Frontend)
 *
 * - Keeps the school's preferred country currency (chosen by Accountant / Headmaster)
 *   synchronized across ALL institutional dashboards (Accountant, Headmaster Auditing,
 *   Student, Parent, HR Payroll, Stationery, Alumni Gifts).
 * - Provides safe formatting helpers (`formatSchoolMoney`) and Developer FX API wrappers.
 */

export const GLOBAL_CURRENCY_CATALOG = [
  { code: "GHS", name: "Ghanaian Cedi", symbol: "GH₵", countryCode: "GH", countryName: "Ghana", flag: "🇬🇭", decimals: 2 },
  { code: "USD", name: "US Dollar", symbol: "$", countryCode: "US", countryName: "United States", flag: "🇺🇸", decimals: 2 },
  { code: "GBP", name: "British Pound Sterling", symbol: "£", countryCode: "GB", countryName: "United Kingdom", flag: "🇬🇧", decimals: 2 },
  { code: "EUR", name: "Euro", symbol: "€", countryCode: "EU", countryName: "European Union", flag: "🇪🇺", decimals: 2 },
  { code: "NGN", name: "Nigerian Naira", symbol: "₦", countryCode: "NG", countryName: "Nigeria", flag: "🇳🇬", decimals: 2 },
  { code: "KES", name: "Kenyan Shilling", symbol: "KSh", countryCode: "KE", countryName: "Kenya", flag: "🇰🇪", decimals: 2 },
  { code: "ZAR", name: "South African Rand", symbol: "R", countryCode: "ZA", countryName: "South Africa", flag: "🇿🇦", decimals: 2 },
  { code: "XOF", name: "West African CFA Franc", symbol: "CFA", countryCode: "SN", countryName: "Senegal / Côte d’Ivoire / Togo / Benin", flag: "🇸🇳", decimals: 0 },
  { code: "XAF", name: "Central African CFA Franc", symbol: "FCFA", countryCode: "CM", countryName: "Cameroon / Central Africa", flag: "🇨🇲", decimals: 0 },
  { code: "UGX", name: "Ugandan Shilling", symbol: "USh", countryCode: "UG", countryName: "Uganda", flag: "🇺🇬", decimals: 0 },
  { code: "TZS", name: "Tanzanian Shilling", symbol: "TSh", countryCode: "TZ", countryName: "Tanzania", flag: "🇹🇿", decimals: 0 },
  { code: "RWF", name: "Rwandan Franc", symbol: "RF", countryCode: "RW", countryName: "Rwanda", flag: "🇷🇼", decimals: 0 },
  { code: "ETB", name: "Ethiopian Birr", symbol: "Br", countryCode: "ET", countryName: "Ethiopia", flag: "🇪🇹", decimals: 2 },
  { code: "EGP", name: "Egyptian Pound", symbol: "E£", countryCode: "EG", countryName: "Egypt", flag: "🇪🇬", decimals: 2 },
  { code: "MAD", name: "Moroccan Dirham", symbol: "MAD", countryCode: "MA", countryName: "Morocco", flag: "🇲🇦", decimals: 2 },
  { code: "ZMW", name: "Zambian Kwacha", symbol: "ZK", countryCode: "ZM", countryName: "Zambia", flag: "🇿🇲", decimals: 2 },
  { code: "BWP", name: "Botswana Pula", symbol: "P", countryCode: "BW", countryName: "Botswana", flag: "🇧🇼", decimals: 2 },
  { code: "INR", name: "Indian Rupee", symbol: "₹", countryCode: "IN", countryName: "India", flag: "🇮🇳", decimals: 2 },
  { code: "PKR", name: "Pakistani Rupee", symbol: "Rs", countryCode: "PK", countryName: "Pakistan", flag: "🇵🇰", decimals: 2 },
  { code: "BDT", name: "Bangladeshi Taka", symbol: "৳", countryCode: "BD", countryName: "Bangladesh", flag: "🇧🇩", decimals: 2 },
  { code: "CNY", name: "Chinese Yuan Renminbi", symbol: "¥", countryCode: "CN", countryName: "China", flag: "🇨🇳", decimals: 2 },
  { code: "JPY", name: "Japanese Yen", symbol: "¥", countryCode: "JP", countryName: "Japan", flag: "🇯🇵", decimals: 0 },
  { code: "KRW", name: "South Korean Won", symbol: "₩", countryCode: "KR", countryName: "South Korea", flag: "🇰🇷", decimals: 0 },
  { code: "CAD", name: "Canadian Dollar", symbol: "C$", countryCode: "CA", countryName: "Canada", flag: "🇨🇦", decimals: 2 },
  { code: "AUD", name: "Australian Dollar", symbol: "A$", countryCode: "AU", countryName: "Australia", flag: "🇦🇺", decimals: 2 },
  { code: "NZD", name: "New Zealand Dollar", symbol: "NZ$", countryCode: "NZ", countryName: "New Zealand", flag: "🇳🇿", decimals: 2 },
  { code: "BRL", name: "Brazilian Real", symbol: "R$", countryCode: "BR", countryName: "Brazil", flag: "🇧🇷", decimals: 2 },
  { code: "MXN", name: "Mexican Peso", symbol: "MX$", countryCode: "MX", countryName: "Mexico", flag: "🇲🇽", decimals: 2 },
  { code: "AED", name: "UAE Dirham", symbol: "AED", countryCode: "AE", countryName: "United Arab Emirates", flag: "🇦🇪", decimals: 2 },
  { code: "SAR", name: "Saudi Riyal", symbol: "SAR", countryCode: "SA", countryName: "Saudi Arabia", flag: "🇸🇦", decimals: 2 },
  { code: "QAR", name: "Qatari Riyal", symbol: "QAR", countryCode: "QA", countryName: "Qatar", flag: "🇶🇦", decimals: 2 },
  { code: "TRY", name: "Turkish Lira", symbol: "₺", countryCode: "TR", countryName: "Turkey", flag: "🇹🇷", decimals: 2 },
  { code: "IDR", name: "Indonesian Rupiah", symbol: "Rp", countryCode: "ID", countryName: "Indonesia", flag: "🇮🇩", decimals: 0 },
  { code: "PHP", name: "Philippine Peso", symbol: "₱", countryCode: "PH", countryName: "Philippines", flag: "🇵🇭", decimals: 2 },
  { code: "MYR", name: "Malaysian Ringgit", symbol: "RM", countryCode: "MY", countryName: "Malaysia", flag: "🇲🇾", decimals: 2 },
  { code: "SGD", name: "Singapore Dollar", symbol: "S$", countryCode: "SG", countryName: "Singapore", flag: "🇸🇬", decimals: 2 },
  { code: "CHF", name: "Swiss Franc", symbol: "CHF", countryCode: "CH", countryName: "Switzerland", flag: "🇨🇭", decimals: 2 },
  { code: "RUB", name: "Russian Ruble", symbol: "₽", countryCode: "RU", countryName: "Russia", flag: "🇷🇺", decimals: 2 }
];

const TENANT_CURRENCY_STORAGE_PREFIX = "gbs_tenant_currency_v3_t_";

function resolveActiveTenantId() {
  try {
    const rawUser = JSON.parse(localStorage.getItem("gbs_user") || "{}");
    const uTid = parseInt(rawUser?.tenantId || rawUser?.tenant?.id, 10);
    if (Number.isInteger(uTid) && uTid > 0) return uTid;
    const rawTid = parseInt(localStorage.getItem("gbs_tenant_id") || localStorage.getItem("gbs_active_tenant"), 10);
    if (Number.isInteger(rawTid) && rawTid > 0) return rawTid;
  } catch { }
  return 1;
}

export function findCurrencyMeta(code = "GHS") {
  const norm = String(code || "GHS").trim().toUpperCase();
  return GLOBAL_CURRENCY_CATALOG.find((c) => c.code === norm) || GLOBAL_CURRENCY_CATALOG[0];
}

export function getTenantCurrencySync() {
  try {
    const tid = resolveActiveTenantId();
    const raw = localStorage.getItem(`${TENANT_CURRENCY_STORAGE_PREFIX}${tid}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.currencyCode) {
        const meta = findCurrencyMeta(parsed.currencyCode);
        return {
          ...parsed,
          currencyCode: meta.code,
          currencySymbol: parsed.currencySymbol || meta.symbol,
          currencyName: parsed.currencyName || meta.name,
          flag: parsed.flag || meta.flag,
          decimals: typeof parsed.decimals === "number" ? parsed.decimals : meta.decimals
        };
      }
    }
    const legacyCode = localStorage.getItem("gbs_currency_code") || "GHS";
    const meta = findCurrencyMeta(legacyCode);
    return {
      tenantId: tid,
      currencyCode: meta.code,
      currencySymbol: meta.symbol,
      currencyName: meta.name,
      countryCode: meta.countryCode,
      countryName: meta.countryName,
      flag: meta.flag,
      decimals: meta.decimals,
      confirmedByAccountant: false,
      needsAccountantPrompt: true
    };
  } catch {
    const meta = GLOBAL_CURRENCY_CATALOG[0];
    return {
      tenantId: 1,
      currencyCode: meta.code,
      currencySymbol: meta.symbol,
      currencyName: meta.name,
      countryCode: meta.countryCode,
      countryName: meta.countryName,
      flag: meta.flag,
      decimals: meta.decimals,
      confirmedByAccountant: false,
      needsAccountantPrompt: true
    };
  }
}

export function getActiveCurrency() {
  const rec = getTenantCurrencySync();
  return {
    ...rec,
    code: rec.currencyCode,
    symbol: rec.currencySymbol,
    name: rec.currencyName
  };
}

export function cacheTenantCurrencyLocally(record) {
  if (!record || !record.currencyCode) return getTenantCurrencySync();
  const meta = findCurrencyMeta(record.currencyCode);
  const tid = parseInt(record.tenantId, 10) || resolveActiveTenantId();
  const normalized = {
    ...record,
    tenantId: tid,
    code: meta.code,
    symbol: record.currencySymbol || meta.symbol,
    name: record.currencyName || meta.name,
    currencyCode: meta.code,
    currencySymbol: record.currencySymbol || meta.symbol,
    currencyName: record.currencyName || meta.name,
    countryCode: record.countryCode || meta.countryCode,
    countryName: record.countryName || meta.countryName,
    flag: record.flag || meta.flag,
    decimals: typeof record.decimals === "number" ? record.decimals : meta.decimals
  };
  try {
    localStorage.setItem(`${TENANT_CURRENCY_STORAGE_PREFIX}${tid}`, JSON.stringify(normalized));
    // Keep legacy keys synchronized so every existing dashboard & receipt reads the chosen currency instantly
    localStorage.setItem("gbs_currency_code", normalized.currencyCode);
    localStorage.setItem("gbs_currency_symbol", normalized.currencySymbol);
    window.dispatchEvent(new CustomEvent("gbs_currency_changed", { detail: normalized }));
  } catch { }
  return normalized;
}

export async function syncTenantCurrencyFromServer() {
  if (!hasActiveAuthSession({ isDeveloperContext: false })) {
    return getTenantCurrencySync();
  }
  try {
    const res = await apiClient.get("/currency/tenant");
    const data = res?.data?.data;
    if (data && data.currencyCode) {
      return cacheTenantCurrencyLocally(data);
    }
  } catch { }
  return getTenantCurrencySync();
}

export async function saveTenantCurrencyPreference({ currencyCode, countryCode, note = "" }) {
  const res = await apiClient.put("/currency/tenant", {
    currencyCode,
    countryCode,
    note
  });
  const data = res?.data?.data;
  if (data && data.currencyCode) {
    return cacheTenantCurrencyLocally(data);
  }
  return getTenantCurrencySync();
}

export function formatSchoolMoney(amount, currencyOverride = null) {
  const num = Number(amount);
  const safeNum = Number.isFinite(num) ? num : 0;
  const active = currencyOverride
    ? typeof currencyOverride === "string"
      ? findCurrencyMeta(currencyOverride)
      : currencyOverride
    : getTenantCurrencySync();
  const symbol = active?.currencySymbol || active?.symbol || "GH₵";
  const decimals = typeof active?.decimals === "number" ? active.decimals : 2;
  return `${symbol} ${safeNum.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  })}`;
}

export function subscribeTenantCurrency(callback) {
  if (typeof window === "undefined" || typeof callback !== "function") return () => { };
  const handler = (e) => {
    callback(e?.detail || getTenantCurrencySync());
  };
  const storageHandler = (e) => {
    if (!e?.key || e.key.includes("currency")) {
      callback(getTenantCurrencySync());
    }
  };
  window.addEventListener("gbs_currency_changed", handler);
  window.addEventListener("storage", storageHandler);
  return () => {
    window.removeEventListener("gbs_currency_changed", handler);
    window.removeEventListener("storage", storageHandler);
  };
}

export async function fetchExchangeRates() {
  const res = await apiClient.get("/currency/rates");
  const data = res?.data?.data || null;
  if (data?.rates) {
    setLiveExchangeRatesToGhs(data.rates);
  }
  return data;
}

export async function convertCurrencyAmount({ amount, from, to }) {
  const res = await apiClient.post("/currency/convert", { amount, from, to });
  return res?.data?.data || null;
}

export async function refreshDeveloperMarketRates() {
  const res = await apiClient.post("/currency/developer/refresh", {});
  const data = res?.data?.data || null;
  if (data?.snapshot?.rates) {
    setLiveExchangeRatesToGhs(data.snapshot.rates);
  }
  return data;
}

export async function saveDeveloperVerifiedRate({ currencyCode, ratePerUsd, note = "", clearOverride = false }) {
  const res = await apiClient.post("/currency/developer/verify-rate", {
    currencyCode,
    ratePerUsd,
    note,
    clearOverride
  });
  const data = res?.data?.data || null;
  if (data?.rates) {
    setLiveExchangeRatesToGhs(data.rates);
  }
  return data;
}

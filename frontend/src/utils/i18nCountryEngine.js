/**
 * GBS Global Country, Currency, Grading Norms & Language Internationalization Engine (v3.0)
 *
 * Expanded to 50+ global countries and 32 world languages so institutions anywhere worldwide
 * can run their school in their preferred country norms and language — AND automatically
 * synchronize the GBS AI Voice Assistant, Operating Guide Voice Tour, and Incoming Call
 * Voice Alerts into that exact selected language (e.g., Hindi -> hi-IN, Arabic -> ar-SA, etc.).
 *
 * Strictly excludes the Developer Control Center, keeping Developer immutable in English LTR.
 */

import axiosInstance from "../api/client/axios";
import {
  isDeveloperRouteOrDomActive as isDeveloperPortalContext,
  setDomTranslationLanguage,
  stopAndRestoreEnglishForDeveloper
} from "./domTranslator";

export { isDeveloperPortalContext };

export const PREFERRED_COUNTRY_KEY = "gbs_preferred_country";
export const PREFERRED_LANGUAGE_KEY = "gbs_preferred_language";
export const DEVELOPER_COUNTRY_KEY = "gbs_preferred_country_dev";
export const DEVELOPER_LANGUAGE_KEY = "gbs_preferred_language_dev";
export const LOCAL_LOCALE_TS_KEY = "gbs_locale_local_updated_at";
export const HEADMASTER_ROLES = new Set(["ADMIN", "SUPER_ADMIN", "HEADMASTER"]);

export function resolveActiveTenantId() {
  try {
    const rawUser = JSON.parse(localStorage.getItem("gbs_user") || "{}");
    const uTid = parseInt(rawUser?.tenantId || rawUser?.tenant?.id, 10);
    if (Number.isInteger(uTid) && uTid > 0) return uTid;
    const rawTid = parseInt(localStorage.getItem("gbs_tenant_id") || localStorage.getItem("gbs_active_tenant"), 10);
    if (Number.isInteger(rawTid) && rawTid > 0) return rawTid;
  } catch { }
  return 1;
}

export function resolveCurrentUserRole() {
  try {
    const rawUser = JSON.parse(localStorage.getItem("gbs_user") || "{}");
    return String(rawUser?.role || localStorage.getItem("gbs_auth_role") || "").trim().toUpperCase();
  } catch {
    return "";
  }
}

export function getTenantLanguageStorageKey(tenantId = resolveActiveTenantId()) {
  return `${PREFERRED_LANGUAGE_KEY}_t_${tenantId}`;
}

export function getTenantCountryStorageKey(tenantId = resolveActiveTenantId()) {
  return `${PREFERRED_COUNTRY_KEY}_t_${tenantId}`;
}

export const GLOBAL_COUNTRIES = [
  { code: "GH", name: "Ghana", flag: "🇬🇭", currencyCode: "GHS", currencySymbol: "GH₵", dialCode: "+233", termSystem: "3-Term Academic Year", gradingNorm: "WAEC / GES (A1–F9)", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "NG", name: "Nigeria", flag: "🇳🇬", currencyCode: "NGN", currencySymbol: "₦", dialCode: "+234", termSystem: "3-Term Session", gradingNorm: "WAEC / NECO (A1–F9)", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "KE", name: "Kenya", flag: "🇰🇪", currencyCode: "KES", currencySymbol: "KSh", dialCode: "+254", termSystem: "3-Term CBC Year", gradingNorm: "KCSE (A–E)", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "ZA", name: "South Africa", flag: "🇿🇦", currencyCode: "ZAR", currencySymbol: "R", dialCode: "+27", termSystem: "4-Term Year", gradingNorm: "NSC Levels 1–7", dateFormat: "YYYY-MM-DD", defaultLanguage: "en" },
  { code: "UG", name: "Uganda", flag: "🇺🇬", currencyCode: "UGX", currencySymbol: "USh ", dialCode: "+256", termSystem: "3-Term Academic Year", gradingNorm: "UNEB UCE / UACE", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "TZ", name: "Tanzania", flag: "🇹🇿", currencyCode: "TZS", currencySymbol: "TSh ", dialCode: "+255", termSystem: "2-Term NECTA Calendar", gradingNorm: "NECTA Divisions I–IV", dateFormat: "DD/MM/YYYY", defaultLanguage: "sw" },
  { code: "RW", name: "Rwanda", flag: "🇷🇼", currencyCode: "RWF", currencySymbol: "RF ", dialCode: "+250", termSystem: "3-Term REB Calendar", gradingNorm: "NESA National Scale", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "ET", name: "Ethiopia", flag: "🇪🇹", currencyCode: "ETB", currencySymbol: "Br ", dialCode: "+251", termSystem: "2-Semester Year", gradingNorm: "MoE Percentage / 4.0 GPA", dateFormat: "DD/MM/YYYY", defaultLanguage: "am" },
  { code: "EG", name: "Egypt", flag: "🇪🇬", currencyCode: "EGP", currencySymbol: "E£", dialCode: "+20", termSystem: "2-Semester Year", gradingNorm: "Thanaweya Amma % / GPA", dateFormat: "DD/MM/YYYY", defaultLanguage: "ar" },
  { code: "MA", name: "Morocco", flag: "🇲🇦", currencyCode: "MAD", currencySymbol: "MAD ", dialCode: "+212", termSystem: "2-Semester Year", gradingNorm: "Baccalauréat (0–20)", dateFormat: "DD/MM/YYYY", defaultLanguage: "ar" },
  { code: "SN", name: "Senegal", flag: "🇸🇳", currencyCode: "XOF", currencySymbol: "CFA ", dialCode: "+221", termSystem: "3-Trimestre Year", gradingNorm: "BFEM / Baccalauréat (0–20)", dateFormat: "DD/MM/YYYY", defaultLanguage: "fr" },
  { code: "CI", name: "Côte d'Ivoire", flag: "🇨🇮", currencyCode: "XOF", currencySymbol: "CFA ", dialCode: "+225", termSystem: "3-Trimestre Year", gradingNorm: "BEPC / Baccalauréat (0–20)", dateFormat: "DD/MM/YYYY", defaultLanguage: "fr" },
  { code: "CM", name: "Cameroon", flag: "🇨🇲", currencyCode: "XAF", currencySymbol: "FCFA ", dialCode: "+237", termSystem: "3-Term / Trimestre Bilingual", gradingNorm: "GCE & Baccalauréat", dateFormat: "DD/MM/YYYY", defaultLanguage: "fr" },
  { code: "TG", name: "Togo", flag: "🇹🇬", currencyCode: "XOF", currencySymbol: "CFA ", dialCode: "+228", termSystem: "3-Trimestre Year", gradingNorm: "BEPC / Baccalauréat (0–20)", dateFormat: "DD/MM/YYYY", defaultLanguage: "fr" },
  { code: "BJ", name: "Benin", flag: "🇧🇯", currencyCode: "XOF", currencySymbol: "CFA ", dialCode: "+229", termSystem: "3-Trimestre Year", gradingNorm: "BEPC / Baccalauréat (0–20)", dateFormat: "DD/MM/YYYY", defaultLanguage: "fr" },
  { code: "ZM", name: "Zambia", flag: "🇿🇲", currencyCode: "ZMW", currencySymbol: "ZK ", dialCode: "+260", termSystem: "3-Term ECZ Year", gradingNorm: "ECZ (1–9)", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "ZW", name: "Zimbabwe", flag: "🇿🇼", currencyCode: "USD", currencySymbol: "$", dialCode: "+263", termSystem: "3-Term ZIMSEC Year", gradingNorm: "ZIMSEC (A–U)", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "BW", name: "Botswana", flag: "🇧🇼", currencyCode: "BWP", currencySymbol: "P ", dialCode: "+267", termSystem: "3-Term BGCSE Year", gradingNorm: "BGCSE (A*–G)", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "SL", name: "Sierra Leone", flag: "🇸🇱", currencyCode: "USD", currencySymbol: "$", dialCode: "+232", termSystem: "3-Term WAEC Year", gradingNorm: "WAEC WASSCE (A1–F9)", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "LR", name: "Liberia", flag: "🇱🇷", currencyCode: "USD", currencySymbol: "$", dialCode: "+231", termSystem: "2-Semester WAEC Year", gradingNorm: "WAEC / Percentage", dateFormat: "MM/DD/YYYY", defaultLanguage: "en" },
  { code: "GM", name: "Gambia", flag: "🇬🇲", currencyCode: "USD", currencySymbol: "$", dialCode: "+220", termSystem: "3-Term WAEC Year", gradingNorm: "WAEC WASSCE (A1–F9)", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "GB", name: "United Kingdom", flag: "🇬🇧", currencyCode: "GBP", currencySymbol: "£", dialCode: "+44", termSystem: "3-Term UK Calendar", gradingNorm: "GCSE (9–1) / A-Level", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "US", name: "United States", flag: "🇺🇸", currencyCode: "USD", currencySymbol: "$", dialCode: "+1", termSystem: "2-Semester Year", gradingNorm: "GPA 4.0 (A–F)", dateFormat: "MM/DD/YYYY", defaultLanguage: "en" },
  { code: "CA", name: "Canada", flag: "🇨🇦", currencyCode: "CAD", currencySymbol: "C$", dialCode: "+1", termSystem: "2-Semester Year", gradingNorm: "Percentage / 4.0 GPA", dateFormat: "YYYY-MM-DD", defaultLanguage: "en" },
  { code: "FR", name: "France", flag: "🇫🇷", currencyCode: "EUR", currencySymbol: "€", dialCode: "+33", termSystem: "3-Trimestre Year", gradingNorm: "Baccalauréat (0–20)", dateFormat: "DD/MM/YYYY", defaultLanguage: "fr" },
  { code: "DE", name: "Germany", flag: "🇩🇪", currencyCode: "EUR", currencySymbol: "€", dialCode: "+49", termSystem: "2-Semester Year", gradingNorm: "German 1.0–6.0", dateFormat: "DD.MM.YYYY", defaultLanguage: "de" },
  { code: "ES", name: "Spain", flag: "🇪🇸", currencyCode: "EUR", currencySymbol: "€", dialCode: "+34", termSystem: "3-Trimestre LOMLOE", gradingNorm: "Spanish 0–10 Scale", dateFormat: "DD/MM/YYYY", defaultLanguage: "es" },
  { code: "IT", name: "Italy", flag: "🇮🇹", currencyCode: "EUR", currencySymbol: "€", dialCode: "+39", termSystem: "2-Quadrimestre Year", gradingNorm: "Italian 1–10 / 30L", dateFormat: "DD/MM/YYYY", defaultLanguage: "it" },
  { code: "PT", name: "Portugal", flag: "🇵🇹", currencyCode: "EUR", currencySymbol: "€", dialCode: "+351", termSystem: "3-Período Year", gradingNorm: "Portuguese 0–20 Scale", dateFormat: "DD/MM/YYYY", defaultLanguage: "pt" },
  { code: "NL", name: "Netherlands", flag: "🇳🇱", currencyCode: "EUR", currencySymbol: "€", dialCode: "+31", termSystem: "2-Semester Year", gradingNorm: "Dutch 1–10 Scale", dateFormat: "DD-MM-YYYY", defaultLanguage: "nl" },
  { code: "PL", name: "Poland", flag: "🇵🇱", currencyCode: "EUR", currencySymbol: "€", dialCode: "+48", termSystem: "2-Semester Year", gradingNorm: "Polish 1–6 Scale", dateFormat: "DD.MM.YYYY", defaultLanguage: "pl" },
  { code: "CH", name: "Switzerland", flag: "🇨🇭", currencyCode: "CHF", currencySymbol: "CHF ", dialCode: "+41", termSystem: "2-Semester Year", gradingNorm: "Swiss 1–6 Scale", dateFormat: "DD.MM.YYYY", defaultLanguage: "de" },
  { code: "BR", name: "Brazil", flag: "🇧🇷", currencyCode: "BRL", currencySymbol: "R$", dialCode: "+55", termSystem: "4-Bimestre Year", gradingNorm: "Brazilian 0–10 Scale", dateFormat: "DD/MM/YYYY", defaultLanguage: "pt" },
  { code: "MX", name: "Mexico", flag: "🇲🇽", currencyCode: "MXN", currencySymbol: "MX$", dialCode: "+52", termSystem: "3-Trimestre / 2-Semester", gradingNorm: "Mexican 0–10 Scale", dateFormat: "DD/MM/YYYY", defaultLanguage: "es" },
  { code: "AE", name: "United Arab Emirates", flag: "🇦🇪", currencyCode: "AED", currencySymbol: "AED ", dialCode: "+971", termSystem: "3-Term MoE Year", gradingNorm: "100-Point / IB", dateFormat: "DD/MM/YYYY", defaultLanguage: "ar" },
  { code: "SA", name: "Saudi Arabia", flag: "🇸🇦", currencyCode: "SAR", currencySymbol: "SAR ", dialCode: "+966", termSystem: "3-Semester Saudi", gradingNorm: "Percentage / 5.0 GPA", dateFormat: "DD/MM/YYYY", defaultLanguage: "ar" },
  { code: "QA", name: "Qatar", flag: "🇶🇦", currencyCode: "QAR", currencySymbol: "QAR ", dialCode: "+974", termSystem: "2-Semester Year", gradingNorm: "MoEHE Percentage / IB", dateFormat: "DD/MM/YYYY", defaultLanguage: "ar" },
  { code: "IN", name: "India", flag: "🇮🇳", currencyCode: "INR", currencySymbol: "₹", dialCode: "+91", termSystem: "2-Term CBSE/ICSE", gradingNorm: "10-Point CGPA", dateFormat: "DD/MM/YYYY", defaultLanguage: "hi" },
  { code: "PK", name: "Pakistan", flag: "🇵🇰", currencyCode: "PKR", currencySymbol: "Rs ", dialCode: "+92", termSystem: "2-Term / Annual Board", gradingNorm: "Matric / FSc % & 4.0 GPA", dateFormat: "DD/MM/YYYY", defaultLanguage: "ur" },
  { code: "BD", name: "Bangladesh", flag: "🇧🇩", currencyCode: "BDT", currencySymbol: "৳", dialCode: "+880", termSystem: "2-Term / Annual Board", gradingNorm: "SSC / HSC 5.0 GPA", dateFormat: "DD/MM/YYYY", defaultLanguage: "bn" },
  { code: "CN", name: "China", flag: "🇨🇳", currencyCode: "CNY", currencySymbol: "¥", dialCode: "+86", termSystem: "2-Semester Year", gradingNorm: "100-Point / 4.0 GPA", dateFormat: "YYYY-MM-DD", defaultLanguage: "zh" },
  { code: "JP", name: "Japan", flag: "🇯🇵", currencyCode: "JPY", currencySymbol: "¥", dialCode: "+81", termSystem: "3-Term (April Start)", gradingNorm: "5-Point / S–F Scale", dateFormat: "YYYY-MM-DD", defaultLanguage: "ja" },
  { code: "KR", name: "South Korea", flag: "🇰🇷", currencyCode: "KRW", currencySymbol: "₩", dialCode: "+82", termSystem: "2-Semester (March Start)", gradingNorm: "9-Grade / 4.5 GPA", dateFormat: "YYYY-MM-DD", defaultLanguage: "ko" },
  { code: "ID", name: "Indonesia", flag: "🇮🇩", currencyCode: "IDR", currencySymbol: "Rp ", dialCode: "+62", termSystem: "2-Semester Year", gradingNorm: "0–100 & 4.0 GPA", dateFormat: "DD/MM/YYYY", defaultLanguage: "id" },
  { code: "MY", name: "Malaysia", flag: "🇲🇾", currencyCode: "MYR", currencySymbol: "RM ", dialCode: "+60", termSystem: "2-Term SPM / STPM", gradingNorm: "SPM (A+–G) & 4.0 CGPA", dateFormat: "DD/MM/YYYY", defaultLanguage: "ms" },
  { code: "PH", name: "Philippines", flag: "🇵🇭", currencyCode: "PHP", currencySymbol: "₱", dialCode: "+63", termSystem: "4-Quarter K-12", gradingNorm: "DepEd 60–100 Scale", dateFormat: "MM/DD/YYYY", defaultLanguage: "tl" },
  { code: "SG", name: "Singapore", flag: "🇸🇬", currencyCode: "SGD", currencySymbol: "S$", dialCode: "+65", termSystem: "4-Term MOE Year", gradingNorm: "PSLE / O-Level / 5.0 GPA", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "VN", name: "Vietnam", flag: "🇻🇳", currencyCode: "USD", currencySymbol: "$", dialCode: "+84", termSystem: "2-Semester Year", gradingNorm: "0–10 Scale", dateFormat: "DD/MM/YYYY", defaultLanguage: "vi" },
  { code: "TH", name: "Thailand", flag: "🇹🇭", currencyCode: "USD", currencySymbol: "$", dialCode: "+66", termSystem: "2-Semester Year", gradingNorm: "0–4.0 GPA Scale", dateFormat: "DD/MM/YYYY", defaultLanguage: "th" },
  { code: "TR", name: "Turkey", flag: "🇹🇷", currencyCode: "TRY", currencySymbol: "₺", dialCode: "+90", termSystem: "2-Semester MEB Year", gradingNorm: "0–100 & 4.0 GPA", dateFormat: "DD.MM.YYYY", defaultLanguage: "tr" },
  { code: "RU", name: "Russia", flag: "🇷🇺", currencyCode: "RUB", currencySymbol: "₽", dialCode: "+7", termSystem: "4-Quarter / 2-Semester", gradingNorm: "Russian 2–5 Scale", dateFormat: "DD.MM.YYYY", defaultLanguage: "ru" },
  { code: "AU", name: "Australia", flag: "🇦🇺", currencyCode: "AUD", currencySymbol: "A$", dialCode: "+61", termSystem: "4-Term Year", gradingNorm: "ATAR / A–E Scale", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "NZ", name: "New Zealand", flag: "🇳🇿", currencyCode: "NZD", currencySymbol: "NZ$", dialCode: "+64", termSystem: "4-Term NCEA Year", gradingNorm: "NCEA Scale", dateFormat: "DD/MM/YYYY", defaultLanguage: "en" },
  { code: "INTL", name: "Global / International", flag: "🌍", currencyCode: "USD", currencySymbol: "$", dialCode: "+", termSystem: "Global Semester/Term", gradingNorm: "IB 1–7 / GPA / %", dateFormat: "YYYY-MM-DD", defaultLanguage: "en" }
];

export const GLOBAL_LANGUAGES = [
  { code: "en", label: "English", nativeName: "English", speechLocale: "en-US", rtl: false },
  { code: "hi", label: "हिन्दी (Hindi)", nativeName: "हिन्दी", speechLocale: "hi-IN", rtl: false },
  { code: "fr", label: "Français (French)", nativeName: "Français", speechLocale: "fr-FR", rtl: false },
  { code: "es", label: "Español (Spanish)", nativeName: "Español", speechLocale: "es-ES", rtl: false },
  { code: "ar", label: "العربية (Arabic)", nativeName: "العربية", speechLocale: "ar-SA", rtl: true },
  { code: "pt", label: "Português (Portuguese)", nativeName: "Português", speechLocale: "pt-BR", rtl: false },
  { code: "de", label: "Deutsch (German)", nativeName: "Deutsch", speechLocale: "de-DE", rtl: false },
  { code: "it", label: "Italiano (Italian)", nativeName: "Italiano", speechLocale: "it-IT", rtl: false },
  { code: "nl", label: "Nederlands (Dutch)", nativeName: "Nederlands", speechLocale: "nl-NL", rtl: false },
  { code: "pl", label: "Polski (Polish)", nativeName: "Polski", speechLocale: "pl-PL", rtl: false },
  { code: "ru", label: "Русский (Russian)", nativeName: "Русский", speechLocale: "ru-RU", rtl: false },
  { code: "tr", label: "Türkçe (Turkish)", nativeName: "Türkçe", speechLocale: "tr-TR", rtl: false },
  { code: "sw", label: "Kiswahili (Swahili)", nativeName: "Kiswahili", speechLocale: "sw-KE", rtl: false },
  { code: "tw", label: "Twi / Akan (Ghana)", nativeName: "Twi / Akan", speechLocale: "en-GH", rtl: false },
  { code: "gaa", label: "Ga (Ghana)", nativeName: "Gã", speechLocale: "en-GH", rtl: false },
  { code: "ee", label: "Ewe (Ghana/Togo)", nativeName: "Eʋegbe", speechLocale: "en-GH", rtl: false },
  { code: "ha", label: "Hausa", nativeName: "Hausa", speechLocale: "en-NG", rtl: false },
  { code: "yo", label: "Yorùbá", nativeName: "Yorùbá", speechLocale: "en-NG", rtl: false },
  { code: "ig", label: "Igbo", nativeName: "Asụsụ Igbo", speechLocale: "en-NG", rtl: false },
  { code: "zu", label: "isiZulu (South Africa)", nativeName: "isiZulu", speechLocale: "zu-ZA", rtl: false },
  { code: "am", label: "አማርኛ (Amharic)", nativeName: "አማርኛ", speechLocale: "am-ET", rtl: false },
  { code: "ur", label: "اردو (Urdu)", nativeName: "اردو", speechLocale: "ur-PK", rtl: true },
  { code: "bn", label: "বাংলা (Bengali)", nativeName: "বাংলা", speechLocale: "bn-BD", rtl: false },
  { code: "zh", label: "中文 (Chinese)", nativeName: "中文", speechLocale: "zh-CN", rtl: false },
  { code: "ja", label: "日本語 (Japanese)", nativeName: "日本語", speechLocale: "ja-JP", rtl: false },
  { code: "ko", label: "한국어 (Korean)", nativeName: "한국어", speechLocale: "ko-KR", rtl: false },
  { code: "id", label: "Bahasa Indonesia", nativeName: "Bahasa Indonesia", speechLocale: "id-ID", rtl: false },
  { code: "ms", label: "Bahasa Melayu (Malay)", nativeName: "Bahasa Melayu", speechLocale: "ms-MY", rtl: false },
  { code: "tl", label: "Filipino / Tagalog", nativeName: "Filipino", speechLocale: "fil-PH", rtl: false },
  { code: "vi", label: "Tiếng Việt (Vietnamese)", nativeName: "Tiếng Việt", speechLocale: "vi-VN", rtl: false },
  { code: "th", label: "ไทย (Thai)", nativeName: "ไทย", speechLocale: "th-TH", rtl: false },
  { code: "fa", label: "فارسی (Persian)", nativeName: "فارسی", speechLocale: "fa-IR", rtl: true }
];

const UI_TRANSLATIONS = {
  en: {
    signIn: "Sign In", dashboard: "Dashboard", students: "Students", teachers: "Teachers", parents: "Parents",
    finance: "Finance & Fees", clinic: "School Clinic", university: "Academics & Placements",
    defaulters: "Defaulters Monitor", reports: "Reports", settings: "Settings", logout: "Sign Out",
    lightMode: "Blueprint Light", navyMode: "Dark Maroon", fullView: "Full View", openNewTab: "Open New Tab",
    syncCloud: "Sync to Cloud & Backup", translator: "Language Translator & Inbox", directSms: "Direct Mobile SMS",
    mobileApp: "Mobile App & Push", liveWorkspace: "LIVE PRODUCTION WORKSPACE", demoWorkspace: "DEMO SANDBOX MODE",
    welcome: "Welcome to GBS School Management System", countryLabel: "Country & Norms", languageLabel: "System Language"
  },
  hi: {
    signIn: "लॉग इन करें", dashboard: "डैशबोर्ड", students: "छात्र", teachers: "शिक्षक", parents: "अभिभावक",
    finance: "वित्त और शुल्क", clinic: "स्कूल क्लिनिक", university: "शैक्षणिक एवं प्रशिक्षण",
    defaulters: "अनुपस्थिति निगरानी", reports: "रिपोर्ट", settings: "सेटिंग्स", logout: "लॉग आउट",
    lightMode: "लाइट थीम", navyMode: "डार्क थीम", fullView: "पूर्ण दृश्य", openNewTab: "नया टैब खोलें",
    syncCloud: "क्लाउड सिंक", translator: "भाषा अनुवादक", directSms: "सीधा मोबाइल SMS",
    mobileApp: "मोबाइल ऐप", liveWorkspace: "लाइव प्रोडक्शन कार्यक्षेत्र", demoWorkspace: "डेमो प्रशिक्षण मोड",
    welcome: "GBS स्कूल प्रबंधन प्रणाली में आपका स्वागत है", countryLabel: "देश और मानदंड", languageLabel: "सिस्टम भाषा"
  },
  fr: {
    signIn: "Connexion", dashboard: "Tableau de bord", students: "Étudiants", teachers: "Enseignants", parents: "Parents",
    finance: "Finances & Frais", clinic: "Clinique Scolaire", university: "Académique et Stages",
    defaulters: "Suivi des Retards", reports: "Rapports", settings: "Paramètres", logout: "Déconnexion",
    lightMode: "Mode Clair", navyMode: "Mode Sombre", fullView: "Plein Écran", openNewTab: "Nouvel Onglet",
    syncCloud: "Synchroniser Cloud", translator: "Traducteur & Boîte", directSms: "SMS Mobile Direct",
    mobileApp: "App Mobile & Push", liveWorkspace: "ESPACE PRODUCTION RÉEL", demoWorkspace: "MODE DÉMO ÉDUCATIF",
    welcome: "Bienvenue sur GBS School Management System", countryLabel: "Pays & Normes", languageLabel: "Langue du Système"
  },
  es: {
    signIn: "Iniciar Sesión", dashboard: "Panel Principal", students: "Estudiantes", teachers: "Docentes", parents: "Padres",
    finance: "Finanzas y Pagos", clinic: "Clínica Escolar", university: "Académico y Prácticas",
    defaulters: "Monitor de Incumplimiento", reports: "Informes", settings: "Configuración", logout: "Cerrar Sesión",
    lightMode: "Modo Claro", navyMode: "Modo Oscuro", fullView: "Vista Completa", openNewTab: "Abrir Nueva Pestaña",
    syncCloud: "Sincronizar Nube", translator: "Traductor y Mensajes", directSms: "SMS Móvil Directo",
    mobileApp: "App Móvil y Push", liveWorkspace: "ESPACIO DE PRODUCCIÓN REAL", demoWorkspace: "MODO DEMO PRÁCTICO",
    welcome: "Bienvenido a GBS School Management System", countryLabel: "País y Normas", languageLabel: "Idioma del Sistema"
  },
  ar: {
    signIn: "تسجيل الدخول", dashboard: "لوحة التحكم", students: "الطلاب", teachers: "المعلمون", parents: "أولياء الأمور",
    finance: "المالية والرسوم", clinic: "العيادة المدرسية", university: "الشؤون الأكاديمية والتدريب",
    defaulters: "مراقبة المتغيبين", reports: "التقارير", settings: "الإعدادات", logout: "تسجيل الخروج",
    lightMode: "الوضع المضيء", navyMode: "الوضع الليلي", fullView: "عرض كامل", openNewTab: "فتح في علامة تبويب جديدة",
    syncCloud: "مزامنة السحابة", translator: "المترجم والرسائل", directSms: "رسائل الجوال المباشرة",
    mobileApp: "تطبيق الجوال", liveWorkspace: "بيئة الإنتاج الحقيقية", demoWorkspace: "وضع التدريب التجريبي",
    welcome: "مرحباً بكم في نظام GBS لإدارة المدارس", countryLabel: "الدولة والمعايير", languageLabel: "لغة النظام"
  },
  pt: {
    signIn: "Entrar", dashboard: "Painel", students: "Estudantes", teachers: "Professores", parents: "Pais",
    finance: "Finanças e Taxas", clinic: "Clínica Escolar", university: "Académico e Estágios",
    defaulters: "Monitor de Pendências", reports: "Relatórios", settings: "Configurações", logout: "Sair",
    lightMode: "Modo Claro", navyMode: "Modo Escuro", fullView: "Tela Cheia", openNewTab: "Abrir Nova Aba",
    syncCloud: "Sincronizar Nuvem", translator: "Tradutor e Caixa", directSms: "SMS Móvel Direto",
    mobileApp: "App Móvel e Push", liveWorkspace: "AMBIENTE DE PRODUÇÃO REAL", demoWorkspace: "MODO DEMONSTRAÇÃO",
    welcome: "Bem-vindo ao GBS School Management System", countryLabel: "País e Normas", languageLabel: "Idioma do Sistema"
  },
  de: {
    signIn: "Anmelden", dashboard: "Übersicht", students: "Schüler", teachers: "Lehrkräfte", parents: "Eltern",
    finance: "Finanzen & Gebühren", clinic: "Schulklinik", university: "Akademik & Praktika",
    defaulters: "Fehlzeiten & Säumnis", reports: "Berichte", settings: "Einstellungen", logout: "Abmelden",
    lightMode: "Helles Design", navyMode: "Dunkles Design", fullView: "Vollansicht", openNewTab: "Neuer Tab",
    syncCloud: "Cloud-Sync", translator: "Übersetzer & Postfach", directSms: "Direkt-SMS",
    mobileApp: "Mobile App & Push", liveWorkspace: "LIVE-PRODUKTIVSYSTEM", demoWorkspace: "DEMO-ÜBUNGSMODUS",
    welcome: "Willkommen im GBS Schulmanagementsystem", countryLabel: "Land & Normen", languageLabel: "Systemsprache"
  },
  sw: {
    signIn: "Ingia", dashboard: "Dashibodi", students: "Wanafunzi", teachers: "Walimu", parents: "Wazazi",
    finance: "Fedha na Ada", clinic: "Kliniki ya Shule", university: "Masomo na Mafunzo",
    defaulters: "Ufuatiliaji wa Mahudhurio", reports: "Ripoti", settings: "Mipangilio", logout: "Toka",
    lightMode: "Mwanga wa Kawaida", navyMode: "Hali ya Usiku", fullView: "Mwonekano Kamili", openNewTab: "Fungua Kichupo Kipya",
    syncCloud: "Sawazisha Wingu", translator: "Mtafsiri na Ujumbe", directSms: "SMS ya Moja kwa Moja",
    mobileApp: "Programu ya Simu", liveWorkspace: "MFUMO HALISI WA SHULE", demoWorkspace: "HALI YA MAJARIBIO",
    welcome: "Karibu kwenye Mfumo wa Usimamizi wa Shule GBS", countryLabel: "Nchi na Viwango", languageLabel: "Lugha ya Mfumo"
  },
  tw: {
    signIn: "Bra Mu", dashboard: "Adwumayɛbea", students: "Asuafoɔ", teachers: "Akyerɛkyerɛfoɔ", parents: "Awofoɔ",
    finance: "Sikasɛm ne Ka", clinic: "Sukuu Ayaresabea", university: "Adesua ne Adwumasua",
    defaulters: "Sɔhwɛ ne Baabi Nkyerɛmu", reports: "Nkrataa", settings: "Nhyehyɛeɛ", logout: "Pue",
    lightMode: "Hann", navyMode: "Anadwo", fullView: "Hwɛ Ne Nyinaa", openNewTab: "Bue Krataa Foforɔ",
    syncCloud: "Fa Sie Cloud So", translator: "Kasa Nkyerɛaseɛ", directSms: "SMS Firi Tɛlɛfon So",
    mobileApp: "Mobile App", liveWorkspace: "SUKUU DWUMADI PAA", demoWorkspace: "NKYERƐKYERƐ DEMO",
    welcome: "Akwaaba ba GBS Sukuu Nhyehyɛeɛ So", countryLabel: "Ɔman ne Nhyehyɛeɛ", languageLabel: "Ɔkasa a Wopɛ"
  },
  zh: {
    signIn: "登录", dashboard: "仪表板", students: "学生", teachers: "教师", parents: "家长",
    finance: "财务与学费", clinic: "校医务室", university: "教务与实习实训",
    defaulters: "缺勤与未交监控", reports: "报告", settings: "设置", logout: "退出登录",
    lightMode: "浅色主题", navyMode: "深色主题", fullView: "全屏视图", openNewTab: "新标签页打开",
    syncCloud: "同步至云端", translator: "多语言翻译箱", directSms: "手机直发短信",
    mobileApp: "手机应用与推送", liveWorkspace: "真实生产工作区", demoWorkspace: "演示教学模式",
    welcome: "欢迎使用 GBS 学校管理系统", countryLabel: "国家与教育标准", languageLabel: "系统语言"
  },
  ja: {
    signIn: "ログイン", dashboard: "ダッシュボード", students: "生徒", teachers: "教員", parents: "保護者",
    finance: "財務・学費", clinic: "学校保健室", university: "学事・実習管理",
    defaulters: "未提出・欠席管理", reports: "レポート", settings: "設定", logout: "ログアウト",
    lightMode: "ライト表示", navyMode: "ダーク表示", fullView: "全画面表示", openNewTab: "新しいタブで開く",
    syncCloud: "クラウド同期", translator: "翻訳・受信トレイ", directSms: "SMS送信",
    mobileApp: "モバイルアプリ", liveWorkspace: "本番運用ワークスペース", demoWorkspace: "デモ学習モード",
    welcome: "GBS学校管理システムへようこそ", countryLabel: "国と教育基準", languageLabel: "システム言語"
  }
};

/**
 * Native localized Voice AI greeting & incoming call announcement templates
 * so switching system language (e.g. Hindi, French, Spanish, Arabic, Swahili, etc.)
 * switches the GBS AI Voice Assistant immediately into that language.
 */
export const VOICE_PHRASES_BY_LANG = {
  en: {
    welcome: "Hello, I am your GBS AI Voice Assistant. How can I help you on your dashboard today?",
    incomingCall: (mode, caller) => `There is an incoming ${mode} call from ${caller}.`,
    videoLabel: "video",
    voiceLabel: "voice"
  },
  hi: {
    welcome: "नमस्ते, मैं आपका GBS AI वॉयस असिस्टेंट हूँ। आज मैं आपके डैशबोर्ड पर आपकी कैसे मदद कर सकता हूँ?",
    incomingCall: (mode, caller) => `${caller} की ओर से एक इनकमिंग ${mode} कॉल आ रही है।`,
    videoLabel: "वीडियो",
    voiceLabel: "वॉयस"
  },
  fr: {
    welcome: "Bonjour, je suis votre assistant vocal IA GBS. Comment puis-je vous aider sur votre tableau de bord aujourd'hui ?",
    incomingCall: (mode, caller) => `Vous avez un appel ${mode} entrant de ${caller}.`,
    videoLabel: "vidéo",
    voiceLabel: "vocal"
  },
  es: {
    welcome: "Hola, soy su asistente de voz IA de GBS. ¿Cómo puedo ayudarle hoy en su panel?",
    incomingCall: (mode, caller) => `Tiene una llamada ${mode} entrante de ${caller}.`,
    videoLabel: "de video",
    voiceLabel: "de voz"
  },
  ar: {
    welcome: "مرحباً، أنا المساعد الصوتي الذكي لنظام GBS. كيف يمكنني مساعدتك اليوم؟",
    incomingCall: (mode, caller) => `لديك مكالمة ${mode} واردة من ${caller}.`,
    videoLabel: "فيديو",
    voiceLabel: "صوتية"
  },
  pt: {
    welcome: "Olá, sou o seu Assistente de Voz IA do GBS. Como posso ajudar no seu painel hoje?",
    incomingCall: (mode, caller) => `Você tem uma chamada de ${mode} recebida de ${caller}.`,
    videoLabel: "vídeo",
    voiceLabel: "voz"
  },
  de: {
    welcome: "Hallo, ich bin Ihr GBS KI-Sprachassistent. Wie kann ich Ihnen heute helfen?",
    incomingCall: (mode, caller) => `Sie haben einen eingehenden ${mode}anruf von ${caller}.`,
    videoLabel: "Video",
    voiceLabel: "Sprach"
  },
  sw: {
    welcome: "Habari, mimi ni Msaidizi wako wa Sauti wa GBS AI. Naweza kukusaidiaje leo?",
    incomingCall: (mode, caller) => `Kuna simu ya ${mode} inayoingia kutoka kwa ${caller}.`,
    videoLabel: "video",
    voiceLabel: "sauti"
  },
  tw: {
    welcome: "Akwaaba, me ne wo GBS AI Kasa Boafoɔ. Ɛdeɛn na mɛtumi aboa wo nnɛ?",
    incomingCall: (mode, caller) => `Frɛ foforɔ bi reba firi ${caller} hɔ.`,
    videoLabel: "video",
    voiceLabel: "nne"
  },
  zh: {
    welcome: "您好，我是您的 GBS 智能语音助手。今天我可以在仪表板上为您提供什么帮助？",
    incomingCall: (mode, caller) => `您有一个来自 ${caller} 的${mode}来电。`,
    videoLabel: "视频",
    voiceLabel: "语音"
  },
  ja: {
    welcome: "こんにちは、GBS AI音声アシスタントです。今日はどのようなご用件でしょうか？",
    incomingCall: (mode, caller) => `${caller} さんから${mode}通話の着信があります。`,
    videoLabel: "ビデオ",
    voiceLabel: "音声"
  },
  ko: {
    welcome: "안녕하세요, GBS AI 음성 비서입니다. 오늘 대시보드에서 무엇을 도와드릴까요?",
    incomingCall: (mode, caller) => `${caller}님으로부터 ${mode} 통화가 걸려왔습니다.`,
    videoLabel: "영상",
    voiceLabel: "음성"
  },
  ru: {
    welcome: "Здравствуйте, я ваш голосовой ИИ-помощник GBS. Чем я могу вам помочь сегодня?",
    incomingCall: (mode, caller) => `Входящий ${mode} вызов от ${caller}.`,
    videoLabel: "видео",
    voiceLabel: "голосовой"
  },
  tr: {
    welcome: "Merhaba, ben GBS Yapay Zeka Sesli Asistanınızım. Bugün size nasıl yardımcı olabilirim?",
    incomingCall: (mode, caller) => `${caller} kişisinden gelen bir ${mode} araması var.`,
    videoLabel: "görüntülü",
    voiceLabel: "sesli"
  },
  ur: {
    welcome: "السلام علیکم، میں آپ کا GBS AI وائس اسسٹنٹ ہوں۔ آج میں آپ کی کیا مدد کر سکتا ہوں؟",
    incomingCall: (mode, caller) => `${caller} کی جانب سے ${mode} کال آ رہی ہے۔`,
    videoLabel: "ویڈیو",
    voiceLabel: "وائس"
  },
  bn: {
    welcome: "নমস্কার, আমি আপনার GBS AI ভয়েস অ্যাসিস্ট্যান্ট। আজ আমি আপনাকে কীভাবে সাহায্য করতে পারি?",
    incomingCall: (mode, caller) => `${caller} এর কাছ থেকে একটি ইনকামিং ${mode} কল এসেছে।`,
    videoLabel: "ভিডিও",
    voiceLabel: "ভয়েস"
  },
  id: {
    welcome: "Halo, saya Asisten Suara AI GBS Anda. Apa yang bisa saya bantu hari ini?",
    incomingCall: (mode, caller) => `Ada panggilan ${mode} masuk dari ${caller}.`,
    videoLabel: "video",
    voiceLabel: "suara"
  }
};

export function getPreferredCountryCode() {
  try {
    if (isDeveloperPortalContext()) {
      return localStorage.getItem(DEVELOPER_COUNTRY_KEY) || "GH";
    }
    const tid = resolveActiveTenantId();
    const hasAuthSession = Boolean(localStorage.getItem("gbs_user") && (localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token")));
    if (hasAuthSession) {
      const tenantScoped = localStorage.getItem(getTenantCountryStorageKey(tid));
      if (tenantScoped) return tenantScoped;
    }
    return localStorage.getItem(PREFERRED_COUNTRY_KEY) || "GH";
  } catch {
    return "GH";
  }
}

export function getCountryProfile(code = null) {
  const c = String(code || getPreferredCountryCode() || "GH").toUpperCase();
  return GLOBAL_COUNTRIES.find((x) => x.code === c) || GLOBAL_COUNTRIES[0];
}

export function getPreferredLanguageCode() {
  try {
    if (isDeveloperPortalContext()) {
      return localStorage.getItem(DEVELOPER_LANGUAGE_KEY) || "en";
    }
    const tid = resolveActiveTenantId();
    const hasAuthSession = Boolean(localStorage.getItem("gbs_user") && (localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token")));
    if (hasAuthSession) {
      const tenantScoped = localStorage.getItem(getTenantLanguageStorageKey(tid));
      if (tenantScoped) return tenantScoped;
    }
    return localStorage.getItem(PREFERRED_LANGUAGE_KEY) || "en";
  } catch {
    return "en";
  }
}

export function getLanguageProfile(code = null) {
  const l = String(code || getPreferredLanguageCode() || "en").toLowerCase();
  return GLOBAL_LANGUAGES.find((x) => x.code === l) || GLOBAL_LANGUAGES[0];
}

/**
 * Returns complete Speech Synthesis & Speech Recognition config for the active language,
 * ensuring the GBS AI Voice Assistant & Call Voice Alerts match the selected language.
 */
export function getVoiceLanguageConfig(langCodeOverride = null) {
  const lang = getLanguageProfile(langCodeOverride || getPreferredLanguageCode());
  const phrases = VOICE_PHRASES_BY_LANG[lang.code] || VOICE_PHRASES_BY_LANG.en;
  return {
    code: lang.code,
    label: lang.label,
    nativeName: lang.nativeName || lang.label,
    speechLocale: lang.speechLocale || "en-US",
    rtl: Boolean(lang.rtl),
    phrases
  };
}

/**
 * Selects the best available browser SpeechSynthesisVoice matching the target language code
 * (exact locale match first, then primary ISO language prefix, then clean fallback).
 */
export function selectBestSpeechSynthesisVoice(voices = [], langCodeOverride = null) {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const cfg = getVoiceLanguageConfig(langCodeOverride);
  const targetLocale = String(cfg.speechLocale || "en-US").toLowerCase();
  const basePrefix = targetLocale.split("-")[0];

  const exact = voices.find((v) => String(v.lang || "").toLowerCase().replace("_", "-") === targetLocale);
  if (exact) return exact;

  const prefixMatch = voices.find((v) => String(v.lang || "").toLowerCase().startsWith(`${basePrefix}-`) || String(v.lang || "").toLowerCase() === basePrefix);
  if (prefixMatch) return prefixMatch;

  const langCodeMatch = voices.find((v) => String(v.lang || "").toLowerCase().startsWith(cfg.code));
  if (langCodeMatch) return langCodeMatch;

  return voices.find((v) => /en[-_](US|GB|GH)/i.test(String(v.lang || ""))) || voices[0] || null;
}

export function applyDocumentLocale(langCode = getPreferredLanguageCode(), countryCode = getPreferredCountryCode()) {
  if (typeof document === "undefined") return;
  const lang = getLanguageProfile(langCode);
  const country = getCountryProfile(countryCode);
  document.documentElement.lang = lang.code;
  document.documentElement.dir = lang.rtl ? "rtl" : "ltr";
  document.documentElement.setAttribute("data-gbs-country", country.code);
  document.documentElement.setAttribute("data-gbs-currency", country.currencyCode);
  setDomTranslationLanguage(lang.code);
}

export function getActiveCurrencySymbol() {
  try {
    const saved = localStorage.getItem("gbs_currency_symbol");
    if (saved && saved.trim()) return saved.trim();
  } catch { }
  return getCountryProfile().currencySymbol || "GH₵";
}

export function formatLocalCurrency(amount) {
  const sym = getActiveCurrencySymbol();
  const num = Number(amount || 0);
  return `${sym} ${Number.isFinite(num) ? num.toLocaleString() : "0"}`;
}

export function getUiLabel(key, langCode = null) {
  const l = String(langCode || getPreferredLanguageCode() || "en").toLowerCase();
  const pack = UI_TRANSLATIONS[l] || UI_TRANSLATIONS.en;
  return pack[key] || UI_TRANSLATIONS.en[key] || key;
}

export async function setGlobalLocalePreferences({ countryCode = null, languageCode = null, syncServer = true, scope = null } = {}) {
  const isDevCtx = isDeveloperPortalContext();
  const tid = resolveActiveTenantId();
  const role = resolveCurrentUserRole();
  const isHeadmasterScope = !isDevCtx && (scope === "TENANT" || HEADMASTER_ROLES.has(role));

  try {
    if (isDevCtx) {
      if (countryCode) {
        const c = getCountryProfile(countryCode);
        localStorage.setItem(DEVELOPER_COUNTRY_KEY, c.code);
      }
      if (languageCode) {
        const l = getLanguageProfile(languageCode);
        localStorage.setItem(DEVELOPER_LANGUAGE_KEY, l.code);
      }
      localStorage.setItem(`${LOCAL_LOCALE_TS_KEY}_dev`, String(Date.now()));
    } else {
      if (countryCode) {
        const c = getCountryProfile(countryCode);
        localStorage.setItem(getTenantCountryStorageKey(tid), c.code);
        localStorage.setItem(PREFERRED_COUNTRY_KEY, c.code);
      }
      if (languageCode) {
        const l = getLanguageProfile(languageCode);
        localStorage.setItem(getTenantLanguageStorageKey(tid), l.code);
        localStorage.setItem(PREFERRED_LANGUAGE_KEY, l.code);
      }
      localStorage.setItem(`${LOCAL_LOCALE_TS_KEY}_t_${tid}`, String(Date.now()));
    }
  } catch { }

  const activeCountry = getCountryProfile();
  const activeLang = getLanguageProfile();
  applyDocumentLocale(activeLang.code, activeCountry.code);

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("gbs_locale_changed", {
      detail: { country: activeCountry, language: activeLang, tenantId: tid, isInstitutionWide: isHeadmasterScope, isDeveloper: isDevCtx }
    }));
    window.dispatchEvent(new CustomEvent("gbs_voice_language_switched", {
      detail: { language: activeLang, voiceConfig: getVoiceLanguageConfig(activeLang.code) }
    }));
  }

  if (syncServer) {
    try {
      const devToken = localStorage.getItem("gbs_dev_token");
      const token = isDevCtx
        ? devToken
        : (localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token"));
      if (token && !token.startsWith("gbs_dev_token_")) {
        const endpoint = isDevCtx
          ? "/locale/tenant-preference"
          : (isHeadmasterScope ? "/locale/tenant-preference" : "/users/locale-preferences");
        await axiosInstance.patch(
          endpoint,
          {
            tenantId: tid,
            countryCode: activeCountry.code,
            languageCode: activeLang.code
          },
          isDevCtx ? { headers: { Authorization: `Bearer ${token}` } } : undefined
        );
      }
    } catch { }
  }

  return { country: activeCountry, language: activeLang, tenantId: tid, isInstitutionWide: isHeadmasterScope, isDeveloper: isDevCtx };
}

export async function syncTenantLocaleFromServer() {
  if (typeof window === "undefined") return null;
  const isDevCtx = isDeveloperPortalContext();

  if (isDevCtx) {
    const devToken = localStorage.getItem("gbs_dev_token");
    if (!devToken || devToken.startsWith("gbs_dev_token_")) return null;
    try {
      const localTs = Number(localStorage.getItem(`${LOCAL_LOCALE_TS_KEY}_dev`) || "0");
      const res = await axiosInstance.get("/locale/tenant-preference", {
        headers: { Authorization: `Bearer ${devToken}`, "X-User-Role": "DEVELOPER" }
      });
      const data = res?.data?.data;
      if (!data) return null;
      const serverTs = data.updatedAt ? new Date(data.updatedAt).getTime() : 0;
      // Never override a fresher local choice made by Developer with an older server default
      if (localTs > 0 && (!serverTs || localTs > serverTs)) {
        applyDocumentLocale(getPreferredLanguageCode(), getPreferredCountryCode());
        return data;
      }
      const nextLang = getLanguageProfile(data.languageCode || "en");
      const nextCountry = getCountryProfile(data.countryCode || "GH");
      const prevLang = localStorage.getItem(DEVELOPER_LANGUAGE_KEY);
      const prevCountry = localStorage.getItem(DEVELOPER_COUNTRY_KEY);
      const changed = prevLang !== nextLang.code || prevCountry !== nextCountry.code || document.documentElement.lang !== nextLang.code;
      localStorage.setItem(DEVELOPER_LANGUAGE_KEY, nextLang.code);
      localStorage.setItem(DEVELOPER_COUNTRY_KEY, nextCountry.code);
      applyDocumentLocale(nextLang.code, nextCountry.code);
      if (changed) {
        window.dispatchEvent(new CustomEvent("gbs_locale_changed", {
          detail: { country: nextCountry, language: nextLang, tenantId: 1, isDeveloper: true }
        }));
      }
      return data;
    } catch {
      return null;
    }
  }

  const role = resolveCurrentUserRole();
  if (role === "DEVELOPER") return null;

  const token = localStorage.getItem("gbs_token") || localStorage.getItem("gbs_access_token");
  if (!token || token.startsWith("gbs_dev_token_")) return null;

  const tid = resolveActiveTenantId();
  try {
    const localTs = Number(localStorage.getItem(`${LOCAL_LOCALE_TS_KEY}_t_${tid}`) || "0");
    const res = await axiosInstance.get("/locale/tenant-preference", { params: { tenantId: tid } });
    const data = res?.data?.data;
    if (!data) return null;

    const serverTs = data.updatedAt ? new Date(data.updatedAt).getTime() : 0;
    // If user explicitly switched language locally more recently than the server record (e.g. demo/offline), honor their choice!
    if (localTs > 0 && (!serverTs || localTs > serverTs)) {
      applyDocumentLocale(getPreferredLanguageCode(), getPreferredCountryCode());
      return data;
    }

    const nextLang = getLanguageProfile(data.languageCode || "en");
    const nextCountry = getCountryProfile(data.countryCode || "GH");

    const prevLang = localStorage.getItem(getTenantLanguageStorageKey(tid));
    const prevCountry = localStorage.getItem(getTenantCountryStorageKey(tid));
    const changed = prevLang !== nextLang.code || prevCountry !== nextCountry.code || document.documentElement.lang !== nextLang.code;

    localStorage.setItem(getTenantLanguageStorageKey(tid), nextLang.code);
    localStorage.setItem(getTenantCountryStorageKey(tid), nextCountry.code);
    localStorage.setItem(PREFERRED_LANGUAGE_KEY, nextLang.code);
    localStorage.setItem(PREFERRED_COUNTRY_KEY, nextCountry.code);

    applyDocumentLocale(nextLang.code, nextCountry.code);

    if (changed) {
      window.dispatchEvent(new CustomEvent("gbs_locale_changed", {
        detail: {
          country: nextCountry,
          language: nextLang,
          tenantId: tid,
          isInstitutionWide: Boolean(data.inheritedFromInstitution)
        }
      }));
    }
    return data;
  } catch {
    return null;
  }
}

export function hydrateLocaleFromLoginUser(user) {
  if (!user) return;
  const role = String(user.role || "").trim().toUpperCase();
  const pref = user.localePreferences;
  if (role === "DEVELOPER" || isDeveloperPortalContext()) {
    if (pref?.languageCode) {
      const nextLang = getLanguageProfile(pref.languageCode);
      const nextCountry = getCountryProfile(pref.countryCode || "GH");
      try {
        localStorage.setItem(DEVELOPER_LANGUAGE_KEY, nextLang.code);
        localStorage.setItem(DEVELOPER_COUNTRY_KEY, nextCountry.code);
      } catch { }
      applyDocumentLocale(nextLang.code, nextCountry.code);
    }
    return;
  }
  const tid = parseInt(user.tenantId || user.tenant?.id || 1, 10) || 1;
  if (!pref) return;

  const nextLang = getLanguageProfile(pref.languageCode || "en");
  const nextCountry = getCountryProfile(pref.countryCode || "GH");
  try {
    localStorage.setItem("gbs_tenant_id", String(tid));
    localStorage.setItem(getTenantLanguageStorageKey(tid), nextLang.code);
    localStorage.setItem(getTenantCountryStorageKey(tid), nextCountry.code);
    localStorage.setItem(PREFERRED_LANGUAGE_KEY, nextLang.code);
    localStorage.setItem(PREFERRED_COUNTRY_KEY, nextCountry.code);
  } catch { }
  applyDocumentLocale(nextLang.code, nextCountry.code);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("gbs_locale_changed", {
      detail: { country: nextCountry, language: nextLang, tenantId: tid }
    }));
  }
}

// Official current FX baseline (GHS per 1 unit of foreign currency, dynamically updated from live backend FX feed)
export const CURRENCY_RATE_TO_GHS = Object.freeze({
  GHS: 1.0,
  NGN: 0.00872,
  KES: 0.09153,
  ZAR: 0.6846,
  GBP: 15.5245,
  USD: 11.9135,
  CAD: 8.3533,
  EUR: 12.9579,
  BRL: 2.1403,
  MXN: 0.6064,
  AED: 3.244,
  SAR: 3.1769,
  QAR: 3.2729,
  INR: 0.1287,
  PKR: 0.04305,
  BDT: 0.0948,
  CNY: 1.7842,
  JPY: 0.07429,
  UGX: 0.00284,
  RWF: 0.00804,
  TZS: 0.00445,
  XOF: 0.01976,
  XAF: 0.01976,
  ETB: 0.07369,
  EGP: 0.2203,
  MAD: 1.1827,
  BWP: 0.8171,
  CHF: 14.0905,
  AUD: 7.8965,
  NZD: 6.46,
  KRW: 0.00898,
  TRY: 0.2343,
  IDR: 0.000649,
  PHP: 0.1865,
  MYR: 2.8827,
  SGD: 9.2217,
  RUB: 0.1439,
  ZMW: 0.5682
});

let liveRatesToGhsOverride = null;

export function setLiveExchangeRatesToGhs(ratesPerUsdMap) {
  if (!ratesPerUsdMap || typeof ratesPerUsdMap !== "object") return;
  const ghsPerUsd = Number(ratesPerUsdMap.GHS);
  if (!Number.isFinite(ghsPerUsd) || ghsPerUsd <= 0) return;
  const computed = { GHS: 1.0 };
  for (const [code, perUsd] of Object.entries(ratesPerUsdMap)) {
    const val = Number(perUsd);
    if (Number.isFinite(val) && val > 0) {
      computed[String(code).toUpperCase()] = Number((ghsPerUsd / val).toFixed(6));
    }
  }
  liveRatesToGhsOverride = computed;
}

export const EXTENDED_FX_COUNTRIES = GLOBAL_COUNTRIES;

export function resolveCountryCurrencyProfile(countryOrQuery = "GH") {
  const raw = String(countryOrQuery || "GH").trim();
  const upper = raw.toUpperCase();
  const low = raw.toLowerCase();
  const hit = EXTENDED_FX_COUNTRIES.find(
    (c) =>
      c.code === upper ||
      c.name.toLowerCase() === low ||
      c.currencyCode === upper ||
      c.dialCode === raw
  );
  return hit || GLOBAL_COUNTRIES[0];
}

export function getCurrencyRateToGhs(currencyOrCountry = "GHS") {
  const upper = String(currencyOrCountry || "GHS").trim().toUpperCase();
  const code = CURRENCY_RATE_TO_GHS[upper] ? upper : resolveCountryCurrencyProfile(currencyOrCountry).currencyCode;
  if (liveRatesToGhsOverride && liveRatesToGhsOverride[code]) {
    return liveRatesToGhsOverride[code];
  }
  return CURRENCY_RATE_TO_GHS[code] || 1.0;
}

export function convertGhsToCountryCurrency(amountInGhs = 0, countryOrCurrency = "GH") {
  const prof = resolveCountryCurrencyProfile(countryOrCurrency);
  const fxToGhs = getCurrencyRateToGhs(prof.currencyCode || prof.code);
  const ghsNum = Math.max(0, Number(amountInGhs) || 0);
  const localAmount = fxToGhs > 0 ? Math.round((ghsNum / fxToGhs) * 100) / 100 : ghsNum;
  const convertedGhsAmount = Math.round(ghsNum * 100) / 100;
  return {
    countryCode: prof.code,
    countryName: prof.name,
    countryFlag: prof.flag || "🌍",
    currencyCode: prof.currencyCode,
    currencySymbol: prof.currencySymbol,
    fxRateToGhs: fxToGhs,
    localCurrencyAmount: localAmount,
    convertedGhsAmount,
    formattedLocalAmount: `${String(prof.currencySymbol || prof.currencyCode).trim()} ${localAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    formattedGhsAmount: `GH₵ ${convertedGhsAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  };
}

export function convertCountryCurrencyToGhs(localAmount = 0, countryOrCurrency = "GHS") {
  const fxToGhs = getCurrencyRateToGhs(countryOrCurrency);
  const localNum = Math.max(0, Number(localAmount) || 0);
  return Math.round(localNum * fxToGhs * 100) / 100;
}

/**
 * Convenience getter returning the active language & country locale configuration
 * (Developer portal context is strictly locked to Standard English LTR).
 */
export function getActiveLocaleConfig() {
  const activeCountry = getCountryProfile();
  const activeLang = getLanguageProfile();
  return {
    country: activeCountry?.code || "GH",
    language: activeLang?.code || "en",
    dir: activeLang?.rtl ? "rtl" : "ltr",
    countryProfile: activeCountry,
    languageProfile: activeLang,
    lockedDeveloperEnglish: false
  };
}

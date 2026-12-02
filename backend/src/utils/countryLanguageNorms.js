'use strict';

/**
 * GBS Global Country, Currency, Grading Norms & Language Registry (v3.0)
 * Expanded to 50+ countries & 32 world languages so schools anywhere on earth
 * operate natively with local currency, dial codes, grading norms, and languages.
 */

const COUNTRY_NORMS = Object.freeze({
  GH: { code: 'GH', name: 'Ghana', flag: '🇬🇭', currencyCode: 'GHS', currencySymbol: 'GH₵', dialCode: '+233', termSystem: '3-Term Academic Year (Trimester)', gradingNorm: 'GES / WAEC (A1–F9 / BECE 1–9 / University 4.0 GPA)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en', 'tw', 'gaa', 'ee', 'ha', 'fr'] },
  NG: { code: 'NG', name: 'Nigeria', flag: '🇳🇬', currencyCode: 'NGN', currencySymbol: '₦', dialCode: '+234', termSystem: '3-Term Academic Session', gradingNorm: 'WAEC / NECO (A1–F9) & NUC 5.0 CGPA', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en', 'ha', 'yo', 'ig', 'fr'] },
  KE: { code: 'KE', name: 'Kenya', flag: '🇰🇪', currencyCode: 'KES', currencySymbol: 'KSh', dialCode: '+254', termSystem: '3-Term Academic Calendar (CBC)', gradingNorm: 'KNEC KCSE (A–E) & Exceeding/Meeting Expectations', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en', 'sw'] },
  ZA: { code: 'ZA', name: 'South Africa', flag: '🇿🇦', currencyCode: 'ZAR', currencySymbol: 'R', dialCode: '+27', termSystem: '4-Term School Calendar', gradingNorm: 'NSC Achievement Levels (1–7 / 0%–100%)', dateFormat: 'YYYY-MM-DD', defaultLanguage: 'en', supportedLanguages: ['en', 'zu'] },
  UG: { code: 'UG', name: 'Uganda', flag: '🇺🇬', currencyCode: 'UGX', currencySymbol: 'USh ', dialCode: '+256', termSystem: '3-Term Academic Year', gradingNorm: 'UNEB UCE / UACE & CGPA', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en', 'sw'] },
  TZ: { code: 'TZ', name: 'Tanzania', flag: '🇹🇿', currencyCode: 'TZS', currencySymbol: 'TSh ', dialCode: '+255', termSystem: '2-Term NECTA Calendar', gradingNorm: 'NECTA Divisions I–IV (A–F)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'sw', supportedLanguages: ['sw', 'en'] },
  RW: { code: 'RW', name: 'Rwanda', flag: '🇷🇼', currencyCode: 'RWF', currencySymbol: 'RF ', dialCode: '+250', termSystem: '3-Term REB Calendar', gradingNorm: 'NESA National Grading Scale', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en', 'fr', 'sw'] },
  ET: { code: 'ET', name: 'Ethiopia', flag: '🇪🇹', currencyCode: 'ETB', currencySymbol: 'Br ', dialCode: '+251', termSystem: '2-Semester Academic Year', gradingNorm: 'MoE Percentage & 4.0 GPA', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'am', supportedLanguages: ['am', 'en'] },
  EG: { code: 'EG', name: 'Egypt', flag: '🇪🇬', currencyCode: 'EGP', currencySymbol: 'E£', dialCode: '+20', termSystem: '2-Semester Year', gradingNorm: 'Thanaweya Amma Percentage / GPA', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'ar', supportedLanguages: ['ar', 'en', 'fr'] },
  MA: { code: 'MA', name: 'Morocco', flag: '🇲🇦', currencyCode: 'MAD', currencySymbol: 'MAD ', dialCode: '+212', termSystem: '2-Semester Year', gradingNorm: 'Baccalauréat (0–20 Scale)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'ar', supportedLanguages: ['ar', 'fr', 'en'] },
  SN: { code: 'SN', name: 'Senegal', flag: '🇸🇳', currencyCode: 'XOF', currencySymbol: 'CFA ', dialCode: '+221', termSystem: '3-Trimestre Academic Year', gradingNorm: 'BFEM / Baccalauréat (0–20)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'fr', supportedLanguages: ['fr', 'en'] },
  CI: { code: 'CI', name: "Côte d'Ivoire", flag: '🇨🇮', currencyCode: 'XOF', currencySymbol: 'CFA ', dialCode: '+225', termSystem: '3-Trimestre Academic Year', gradingNorm: 'BEPC / Baccalauréat (0–20)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'fr', supportedLanguages: ['fr', 'en'] },
  CM: { code: 'CM', name: 'Cameroon', flag: '🇨🇲', currencyCode: 'XAF', currencySymbol: 'FCFA ', dialCode: '+237', termSystem: '3-Term / 3-Trimestre Bilingual', gradingNorm: 'GCE O/A-Level & Baccalauréat (0–20)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'fr', supportedLanguages: ['fr', 'en'] },
  TG: { code: 'TG', name: 'Togo', flag: '🇹🇬', currencyCode: 'XOF', currencySymbol: 'CFA ', dialCode: '+228', termSystem: '3-Trimestre Year', gradingNorm: 'BEPC / Baccalauréat (0–20)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'fr', supportedLanguages: ['fr', 'ee', 'en'] },
  BJ: { code: 'BJ', name: 'Benin', flag: '🇧🇯', currencyCode: 'XOF', currencySymbol: 'CFA ', dialCode: '+229', termSystem: '3-Trimestre Year', gradingNorm: 'BEPC / Baccalauréat (0–20)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'fr', supportedLanguages: ['fr', 'yo', 'en'] },
  ZM: { code: 'ZM', name: 'Zambia', flag: '🇿🇲', currencyCode: 'ZMW', currencySymbol: 'ZK ', dialCode: '+260', termSystem: '3-Term ECZ Calendar', gradingNorm: 'ECZ Distinction–Fail (1–9)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en'] },
  ZW: { code: 'ZW', name: 'Zimbabwe', flag: '🇿🇼', currencyCode: 'USD', currencySymbol: '$', dialCode: '+263', termSystem: '3-Term ZIMSEC Calendar', gradingNorm: 'ZIMSEC O/A-Level (A–U)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en'] },
  BW: { code: 'BW', name: 'Botswana', flag: '🇧🇼', currencyCode: 'BWP', currencySymbol: 'P ', dialCode: '+267', termSystem: '3-Term BGCSE Calendar', gradingNorm: 'BGCSE (A*–G)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en'] },
  SL: { code: 'SL', name: 'Sierra Leone', flag: '🇸🇱', currencyCode: 'USD', currencySymbol: '$', dialCode: '+232', termSystem: '3-Term WAEC Year', gradingNorm: 'WAEC WASSCE (A1–F9)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en'] },
  LR: { code: 'LR', name: 'Liberia', flag: '🇱🇷', currencyCode: 'USD', currencySymbol: '$', dialCode: '+231', termSystem: '2-Semester WAEC Year', gradingNorm: 'WAEC WASSCE / Percentage', dateFormat: 'MM/DD/YYYY', defaultLanguage: 'en', supportedLanguages: ['en'] },
  GM: { code: 'GM', name: 'Gambia', flag: '🇬🇲', currencyCode: 'USD', currencySymbol: '$', dialCode: '+220', termSystem: '3-Term WAEC Year', gradingNorm: 'WAEC WASSCE (A1–F9)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en'] },
  GB: { code: 'GB', name: 'United Kingdom', flag: '🇬🇧', currencyCode: 'GBP', currencySymbol: '£', dialCode: '+44', termSystem: '3-Term Year (Autumn, Spring, Summer)', gradingNorm: 'GCSE (9–1) & A-Level (A*–E) / UK Honours', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en', 'fr', 'es', 'de'] },
  US: { code: 'US', name: 'United States', flag: '🇺🇸', currencyCode: 'USD', currencySymbol: '$', dialCode: '+1', termSystem: '2-Semester / 4-Quarter Year', gradingNorm: 'US Standard GPA (4.0 / A+–F)', dateFormat: 'MM/DD/YYYY', defaultLanguage: 'en', supportedLanguages: ['en', 'es', 'fr', 'zh'] },
  CA: { code: 'CA', name: 'Canada', flag: '🇨🇦', currencyCode: 'CAD', currencySymbol: 'C$', dialCode: '+1', termSystem: '2-Semester Academic Year', gradingNorm: 'Canadian Percentage & 4.0/4.3 GPA', dateFormat: 'YYYY-MM-DD', defaultLanguage: 'en', supportedLanguages: ['en', 'fr'] },
  FR: { code: 'FR', name: 'France', flag: '🇫🇷', currencyCode: 'EUR', currencySymbol: '€', dialCode: '+33', termSystem: '3-Trimestre Academic Year', gradingNorm: 'Baccalauréat Français (0–20 Scale)', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'fr', supportedLanguages: ['fr', 'en', 'es', 'de'] },
  DE: { code: 'DE', name: 'Germany', flag: '🇩🇪', currencyCode: 'EUR', currencySymbol: '€', dialCode: '+49', termSystem: '2-Semester / Halbjahr', gradingNorm: 'German 1.0 (Sehr Gut) – 6.0 Scale', dateFormat: 'DD.MM.YYYY', defaultLanguage: 'de', supportedLanguages: ['de', 'en', 'fr'] },
  ES: { code: 'ES', name: 'Spain', flag: '🇪🇸', currencyCode: 'EUR', currencySymbol: '€', dialCode: '+34', termSystem: '3-Trimestre LOMLOE Year', gradingNorm: 'Spanish 0–10 Grading Scale', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'es', supportedLanguages: ['es', 'en', 'fr', 'pt'] },
  IT: { code: 'IT', name: 'Italy', flag: '🇮🇹', currencyCode: 'EUR', currencySymbol: '€', dialCode: '+39', termSystem: '2-Quadrimestre Year', gradingNorm: 'Italian 1–10 / 30L Scale', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'it', supportedLanguages: ['it', 'en', 'fr'] },
  PT: { code: 'PT', name: 'Portugal', flag: '🇵🇹', currencyCode: 'EUR', currencySymbol: '€', dialCode: '+351', termSystem: '3-Período Academic Year', gradingNorm: 'Portuguese 0–20 Scale', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'pt', supportedLanguages: ['pt', 'es', 'en'] },
  NL: { code: 'NL', name: 'Netherlands', flag: '🇳🇱', currencyCode: 'EUR', currencySymbol: '€', dialCode: '+31', termSystem: '2-Semester / 4-Period Year', gradingNorm: 'Dutch 1–10 Grading Scale', dateFormat: 'DD-MM-YYYY', defaultLanguage: 'nl', supportedLanguages: ['nl', 'en', 'de'] },
  PL: { code: 'PL', name: 'Poland', flag: '🇵🇱', currencyCode: 'EUR', currencySymbol: '€', dialCode: '+48', termSystem: '2-Semester Year', gradingNorm: 'Polish 1–6 Grading Scale', dateFormat: 'DD.MM.YYYY', defaultLanguage: 'pl', supportedLanguages: ['pl', 'en', 'de'] },
  CH: { code: 'CH', name: 'Switzerland', flag: '🇨🇭', currencyCode: 'CHF', currencySymbol: 'CHF ', dialCode: '+41', termSystem: '2-Semester Year', gradingNorm: 'Swiss 1–6 Grading Scale', dateFormat: 'DD.MM.YYYY', defaultLanguage: 'de', supportedLanguages: ['de', 'fr', 'it', 'en'] },
  BR: { code: 'BR', name: 'Brazil', flag: '🇧🇷', currencyCode: 'BRL', currencySymbol: 'R$', dialCode: '+55', termSystem: '4-Bimestre Academic Year', gradingNorm: 'Brazilian 0–10 / Concept Scale', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'pt', supportedLanguages: ['pt', 'es', 'en'] },
  MX: { code: 'MX', name: 'Mexico', flag: '🇲🇽', currencyCode: 'MXN', currencySymbol: 'MX$', dialCode: '+52', termSystem: '3-Trimestre / 2-Semester Year', gradingNorm: 'Mexican 0–10 Grading Scale', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'es', supportedLanguages: ['es', 'en'] },
  AE: { code: 'AE', name: 'United Arab Emirates', flag: '🇦🇪', currencyCode: 'AED', currencySymbol: 'AED ', dialCode: '+971', termSystem: '3-Term Ministry / International Year', gradingNorm: 'MoE 100-Point & IB / British / US Scales', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'ar', supportedLanguages: ['ar', 'en', 'fr', 'hi', 'ur'] },
  SA: { code: 'SA', name: 'Saudi Arabia', flag: '🇸🇦', currencyCode: 'SAR', currencySymbol: 'SAR ', dialCode: '+966', termSystem: '3-Semester Saudi Academic Year', gradingNorm: 'MoE Percentage & 5.0/4.0 GPA', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'ar', supportedLanguages: ['ar', 'en'] },
  QA: { code: 'QA', name: 'Qatar', flag: '🇶🇦', currencyCode: 'QAR', currencySymbol: 'QAR ', dialCode: '+974', termSystem: '2-Semester Year', gradingNorm: 'MoEHE Percentage / IB', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'ar', supportedLanguages: ['ar', 'en'] },
  IN: { code: 'IN', name: 'India', flag: '🇮🇳', currencyCode: 'INR', currencySymbol: '₹', dialCode: '+91', termSystem: '2-Term CBSE / ICSE / Semester Year', gradingNorm: '10-Point CGPA (A1–E2) & Percentage', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'hi', supportedLanguages: ['hi', 'en', 'bn', 'ur'] },
  PK: { code: 'PK', name: 'Pakistan', flag: '🇵🇰', currencyCode: 'PKR', currencySymbol: 'Rs ', dialCode: '+92', termSystem: '2-Term / Annual Board System', gradingNorm: 'Matric / FSc Percentage & 4.0 GPA', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'ur', supportedLanguages: ['ur', 'en'] },
  BD: { code: 'BD', name: 'Bangladesh', flag: '🇧🇩', currencyCode: 'BDT', currencySymbol: '৳', dialCode: '+880', termSystem: '2-Term / Annual Board System', gradingNorm: 'SSC / HSC 5.0 GPA Scale', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'bn', supportedLanguages: ['bn', 'en'] },
  CN: { code: 'CN', name: 'China', flag: '🇨🇳', currencyCode: 'CNY', currencySymbol: '¥', dialCode: '+86', termSystem: '2-Semester Academic Year', gradingNorm: '100-Point & 4.0 University GPA', dateFormat: 'YYYY-MM-DD', defaultLanguage: 'zh', supportedLanguages: ['zh', 'en'] },
  JP: { code: 'JP', name: 'Japan', flag: '🇯🇵', currencyCode: 'JPY', currencySymbol: '¥', dialCode: '+81', termSystem: '3-Term Academic Year (Starts April)', gradingNorm: '5-Point School & S/A/B/C University Scale', dateFormat: 'YYYY-MM-DD', defaultLanguage: 'ja', supportedLanguages: ['ja', 'en'] },
  KR: { code: 'KR', name: 'South Korea', flag: '🇰🇷', currencyCode: 'KRW', currencySymbol: '₩', dialCode: '+82', termSystem: '2-Semester (Starts March)', gradingNorm: '9-Grade Stanine & 4.5 GPA', dateFormat: 'YYYY-MM-DD', defaultLanguage: 'ko', supportedLanguages: ['ko', 'en'] },
  ID: { code: 'ID', name: 'Indonesia', flag: '🇮🇩', currencyCode: 'IDR', currencySymbol: 'Rp ', dialCode: '+62', termSystem: '2-Semester Kurikulum Merdeka', gradingNorm: '0–100 & 4.0 GPA', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'id', supportedLanguages: ['id', 'en'] },
  MY: { code: 'MY', name: 'Malaysia', flag: '🇲🇾', currencyCode: 'MYR', currencySymbol: 'RM ', dialCode: '+60', termSystem: '2-Term SPM / STPM Year', gradingNorm: 'SPM (A+–G) & 4.0 CGPA', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'ms', supportedLanguages: ['ms', 'en', 'zh'] },
  PH: { code: 'PH', name: 'Philippines', flag: '🇵🇭', currencyCode: 'PHP', currencySymbol: '₱', dialCode: '+63', termSystem: '4-Quarter K-12 / 2-Semester', gradingNorm: 'DepEd 60–100 & 1.0–5.0 College Scale', dateFormat: 'MM/DD/YYYY', defaultLanguage: 'tl', supportedLanguages: ['tl', 'en'] },
  SG: { code: 'SG', name: 'Singapore', flag: '🇸🇬', currencyCode: 'SGD', currencySymbol: 'S$', dialCode: '+65', termSystem: '4-Term MOE Year', gradingNorm: 'PSLE AL1–AL8 / O-Level / 5.0 GPA', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en', 'zh', 'ms'] },
  VN: { code: 'VN', name: 'Vietnam', flag: '🇻🇳', currencyCode: 'USD', currencySymbol: '$', dialCode: '+84', termSystem: '2-Semester Academic Year', gradingNorm: 'Vietnamese 0–10 Grading Scale', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'vi', supportedLanguages: ['vi', 'en'] },
  TH: { code: 'TH', name: 'Thailand', flag: '🇹🇭', currencyCode: 'USD', currencySymbol: '$', dialCode: '+66', termSystem: '2-Semester Year', gradingNorm: 'Thai 0–4.0 GPA Scale', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'th', supportedLanguages: ['th', 'en'] },
  TR: { code: 'TR', name: 'Turkey', flag: '🇹🇷', currencyCode: 'TRY', currencySymbol: '₺', dialCode: '+90', termSystem: '2-Semester MEB Year', gradingNorm: '0–100 & 4.0 GPA', dateFormat: 'DD.MM.YYYY', defaultLanguage: 'tr', supportedLanguages: ['tr', 'en'] },
  RU: { code: 'RU', name: 'Russia', flag: '🇷🇺', currencyCode: 'RUB', currencySymbol: '₽', dialCode: '+7', termSystem: '4-Quarter / 2-Semester Year', gradingNorm: 'Russian 2–5 Grading Scale', dateFormat: 'DD.MM.YYYY', defaultLanguage: 'ru', supportedLanguages: ['ru', 'en'] },
  AU: { code: 'AU', name: 'Australia', flag: '🇦🇺', currencyCode: 'AUD', currencySymbol: 'A$', dialCode: '+61', termSystem: '4-Term School Year', gradingNorm: 'ATAR / A–E / HD–N University Scale', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en'] },
  NZ: { code: 'NZ', name: 'New Zealand', flag: '🇳🇿', currencyCode: 'NZD', currencySymbol: 'NZ$', dialCode: '+64', termSystem: '4-Term NCEA Year', gradingNorm: 'NCEA Achieved / Merit / Excellence', dateFormat: 'DD/MM/YYYY', defaultLanguage: 'en', supportedLanguages: ['en'] },
  INTL: { code: 'INTL', name: 'Global / International', flag: '🌍', currencyCode: 'USD', currencySymbol: '$', dialCode: '+', termSystem: 'Flexible 2-Semester / 3-Term Global Standard', gradingNorm: 'International Baccalaureate (1–7) / GPA / Percentage', dateFormat: 'YYYY-MM-DD', defaultLanguage: 'en', supportedLanguages: ['en', 'fr', 'es', 'ar', 'pt', 'de', 'hi', 'sw', 'zh', 'ja', 'ko', 'ru', 'tr'] }
});

const LANGUAGE_DEFINITIONS = Object.freeze({
  en: { code: 'en', name: 'English', nativeName: 'English', speechLocale: 'en-US', rtl: false },
  fr: { code: 'fr', name: 'French', nativeName: 'Français', speechLocale: 'fr-FR', rtl: false },
  es: { code: 'es', name: 'Spanish', nativeName: 'Español', speechLocale: 'es-ES', rtl: false },
  ar: { code: 'ar', name: 'Arabic', nativeName: 'العربية', speechLocale: 'ar-SA', rtl: true },
  pt: { code: 'pt', name: 'Portuguese', nativeName: 'Português', speechLocale: 'pt-BR', rtl: false },
  de: { code: 'de', name: 'German', nativeName: 'Deutsch', speechLocale: 'de-DE', rtl: false },
  it: { code: 'it', name: 'Italian', nativeName: 'Italiano', speechLocale: 'it-IT', rtl: false },
  nl: { code: 'nl', name: 'Dutch', nativeName: 'Nederlands', speechLocale: 'nl-NL', rtl: false },
  pl: { code: 'pl', name: 'Polish', nativeName: 'Polski', speechLocale: 'pl-PL', rtl: false },
  ru: { code: 'ru', name: 'Russian', nativeName: 'Русский', speechLocale: 'ru-RU', rtl: false },
  tr: { code: 'tr', name: 'Turkish', nativeName: 'Türkçe', speechLocale: 'tr-TR', rtl: false },
  sw: { code: 'sw', name: 'Swahili', nativeName: 'Kiswahili', speechLocale: 'sw-KE', rtl: false },
  tw: { code: 'tw', name: 'Twi (Akan)', nativeName: 'Twi / Akan', speechLocale: 'en-GH', rtl: false },
  gaa: { code: 'gaa', name: 'Ga', nativeName: 'Gã', speechLocale: 'en-GH', rtl: false },
  ee: { code: 'ee', name: 'Ewe', nativeName: 'Eʋegbe', speechLocale: 'en-GH', rtl: false },
  ha: { code: 'ha', name: 'Hausa', nativeName: 'Hausa', speechLocale: 'en-NG', rtl: false },
  yo: { code: 'yo', name: 'Yoruba', nativeName: 'Yorùbá', speechLocale: 'en-NG', rtl: false },
  ig: { code: 'ig', name: 'Igbo', nativeName: 'Asụsụ Igbo', speechLocale: 'en-NG', rtl: false },
  zu: { code: 'zu', name: 'Zulu', nativeName: 'isiZulu', speechLocale: 'zu-ZA', rtl: false },
  am: { code: 'am', name: 'Amharic', nativeName: 'አማርኛ', speechLocale: 'am-ET', rtl: false },
  hi: { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', speechLocale: 'hi-IN', rtl: false },
  ur: { code: 'ur', name: 'Urdu', nativeName: 'اردو', speechLocale: 'ur-PK', rtl: true },
  bn: { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', speechLocale: 'bn-BD', rtl: false },
  zh: { code: 'zh', name: 'Chinese', nativeName: '中文', speechLocale: 'zh-CN', rtl: false },
  ja: { code: 'ja', name: 'Japanese', nativeName: '日本語', speechLocale: 'ja-JP', rtl: false },
  ko: { code: 'ko', name: 'Korean', nativeName: '한국어', speechLocale: 'ko-KR', rtl: false },
  id: { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia', speechLocale: 'id-ID', rtl: false },
  ms: { code: 'ms', name: 'Malay', nativeName: 'Bahasa Melayu', speechLocale: 'ms-MY', rtl: false },
  tl: { code: 'tl', name: 'Filipino', nativeName: 'Filipino / Tagalog', speechLocale: 'fil-PH', rtl: false },
  vi: { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt', speechLocale: 'vi-VN', rtl: false },
  th: { code: 'th', name: 'Thai', nativeName: 'ไทย', speechLocale: 'th-TH', rtl: false },
  fa: { code: 'fa', name: 'Persian', nativeName: 'فارسی', speechLocale: 'fa-IR', rtl: true }
});

function resolveCountryNorm(countryCode = 'GH') {
  const raw = String(countryCode || 'GH').trim();
  const key = raw.toUpperCase();
  if (COUNTRY_NORMS[key]) return COUNTRY_NORMS[key];

  const low = raw.toLowerCase();
  const byNameOrDial = Object.values(COUNTRY_NORMS).find(
    (c) => c.name.toLowerCase() === low || c.dialCode === raw
  );
  if (byNameOrDial) return byNameOrDial;

  return COUNTRY_NORMS.GH;
}

// Official current FX baseline (GHS per 1 unit of foreign currency, synchronized live with currencyService)
const CURRENCY_RATE_TO_GHS = Object.freeze({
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

function getCurrencyRateToGhs(currencyOrCountry = 'GH') {
  const upper = String(currencyOrCountry || 'GH').trim().toUpperCase();
  const targetCode = CURRENCY_RATE_TO_GHS[upper] ? upper : resolveCountryNorm(currencyOrCountry).currencyCode;
  if (targetCode === 'GHS') return 1.0;

  // Prefer live synced official rates from currencyService whenever available
  try {
    const currencyService = require('../modules/currency/currency.service');
    const snap = currencyService.getEffectiveRatesSnapshot();
    const ghsPerUsd = Number(snap?.rates?.GHS);
    const unitPerUsd = Number(snap?.rates?.[targetCode]);
    if (Number.isFinite(ghsPerUsd) && ghsPerUsd > 0 && Number.isFinite(unitPerUsd) && unitPerUsd > 0) {
      return Number((ghsPerUsd / unitPerUsd).toFixed(6));
    }
  } catch { }

  return CURRENCY_RATE_TO_GHS[targetCode] || 1.0;
}

function convertGhsToCountryCurrency(amountInGhs = 0, countryQuery = 'GH') {
  const country = resolveCountryNorm(countryQuery);
  const fxToGhs = getCurrencyRateToGhs(country.currencyCode || country.code);
  const ghsNum = Math.max(0, Number(amountInGhs) || 0);
  const localAmount = fxToGhs > 0 ? Math.round((ghsNum / fxToGhs) * 100) / 100 : ghsNum;
  return {
    countryCode: country.code,
    countryName: country.name,
    countryFlag: country.flag || '🌍',
    currencyCode: country.currencyCode,
    currencySymbol: country.currencySymbol,
    fxRateToGhs: fxToGhs,
    localCurrencyAmount: localAmount,
    convertedGhsAmount: Math.round(ghsNum * 100) / 100,
    formattedLocalAmount: `${country.currencySymbol.trim()} ${localAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    formattedGhsAmount: `GH₵ ${(Math.round(ghsNum * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  };
}

function convertCountryCurrencyToGhs(localAmount = 0, countryOrCurrency = 'GHS') {
  const fxToGhs = getCurrencyRateToGhs(countryOrCurrency);
  const localNum = Math.max(0, Number(localAmount) || 0);
  return Math.round(localNum * fxToGhs * 100) / 100;
}

function resolveLanguageSpec(langCode = 'en') {
  const key = String(langCode || 'en').trim().toLowerCase();
  return LANGUAGE_DEFINITIONS[key] || LANGUAGE_DEFINITIONS.en;
}

module.exports = {
  COUNTRY_NORMS,
  LANGUAGE_DEFINITIONS,
  CURRENCY_RATE_TO_GHS,
  resolveCountryNorm,
  resolveLanguageSpec,
  getCurrencyRateToGhs,
  convertGhsToCountryCurrency,
  convertCountryCurrencyToGhs
};

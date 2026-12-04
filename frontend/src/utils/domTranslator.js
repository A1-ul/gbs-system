import { resolveApiUrl } from "../api/client/apiConfig";

const CACHE_STORAGE_PREFIX = "gbs_ui_tr_cache_v1_";
const MAX_LOCAL_CACHE_ENTRIES = 1600;

// Curated instant dictionary (aligned case-insensitively) for immediate 0ms translation even before batch API resolves or offline
const INSTANT_PHRASES = {
  fr: {
    "headmaster command center": "Centre de Commandement du Directeur",
    "teacher portal": "Portail Enseignant",
    "student learning portal": "Portail d'Apprentissage Étudiant",
    "student hub": "Espace Étudiant",
    "parent portal": "Portail des Parents",
    "finance & bursar portal": "Portail Finances et Économat",
    "accountant desk": "Bureau du Comptable",
    "staff operations portal": "Portail des Opérations du Personnel",
    "staff ops": "Opérations Personnel",
    "hr portal": "Portail RH",
    "alumni hub": "Espace Anciens Élèves",
    "dashboard": "Tableau de bord",
    "overview": "Aperçu",
    "students": "Étudiants",
    "teachers": "Enseignants",
    "parents": "Parents",
    "attendance": "Présence",
    "examinations": "Examens",
    "examinations & schedule": "Examens et Calendrier",
    "school clinic": "Clinique Scolaire",
    "school clinic & medical registry": "Clinique Scolaire et Registre Médical",
    "school clinic & medical file": "Clinique Scolaire et Dossier Médical",
    "school clinic & health billing ledger": "Clinique Scolaire et Facturation Santé",
    "university operations": "Opérations Universitaires",
    "academics & placements": "Académique et Stages",
    "academic classes & curriculum": "Classes Académiques et Programme",
    "admissions pipeline & intake": "Pipeline des Admissions",
    "financial statements & audit engine": "États Financiers et Moteur d'Audit",
    "student invoicing & arrears": "Facturation Étudiants et Arriérés",
    "debtor registry & arrears holds": "Registre des Débiteurs",
    "fee schedules & hostel tiers": "Barèmes des Frais et Internat",
    "payment verification & reconciliations": "Vérification des Paiements",
    "operating expense ledger & archive": "Registre des Dépenses",
    "my class timetable": "Mon Emploi du Temps",
    "homework & submissions": "Devoirs et Soumissions",
    "verified report card": "Bulletin de Notes Vérifié",
    "course & class registration": "Inscription aux Cours et Classes",
    "digital library & e-books": "Bibliothèque Numérique et E-Books",
    "lifetime fee history & receipts (day 1)": "Historique Complet des Frais et Reçus",
    "peer chat & study circle": "Discussion et Cercle d'Étude",
    "live classes & references": "Cours en Direct et Références",
    "teacher topic videos (play & watch)": "Vidéos Thématiques des Enseignants",
    "sign out": "Déconnexion",
    "sign in": "Connexion",
    "back": "Retour",
    "blueprint light": "Mode Clair",
    "navy mode": "Mode Bleu Marine",
    "full view": "Plein Écran",
    "open tab full page": "Ouvrir en Pleine Page",
    "full display": "Affichage Complet",
    "open new tab": "Nouvel Onglet",
    "sync to cloud & backup": "Synchroniser Cloud et Sauvegarde",
    "language translator & inbox": "Traducteur et Boîte de Réception",
    "direct mobile sms": "SMS Mobile Direct",
    "global educational news": "Actualités Éducatives Mondiales",
    "mobile app & push": "Application Mobile et Notifications",
    "install gbs app now": "Installer l'App GBS Maintenant",
    "clear test data": "Effacer les Données de Test",
    "reset demo data": "Réinitialiser la Démo",
    "onboard your educational institution / school": "Enregistrer Votre Établissement Scolaire",
    "onboard school": "Inscrire École",
    "presentation video": "Vidéo de Présentation",
    "operating guide": "Guide d'Utilisation",
    "quick actions": "Actions Rapides",
    "recent activities": "Activités Récentes",
    "academic performance": "Performance Académique",
    "settings": "Paramètres",
    "reports": "Rapports",
    "save": "Enregistrer",
    "cancel": "Annuler",
    "submit": "Soumettre",
    "search": "Rechercher",
    "send message": "Envoyer le Message",
    "online (cloud ready)": "En ligne (Cloud Prêt)",
    "demo sandbox mode": "MODE DÉMO ÉDUCATIF",
    "live production workspace": "ESPACE DE PRODUCTION RÉEL",
    "official tenant institution": "ÉTABLISSEMENT OFFICIEL",
    "intelligence talks to wisdom": "L'INTELLIGENCE PARLE À LA SAGESSE",
    "enterprise management system — master blueprint": "SYSTÈME DE GESTION D'ENTREPRISE — PLAN DIRECTEUR",
    "welcome back": "Bon retour",
    "welcome back,": "Bon retour,",
    "switch module": "Changer de Module",
    "dark theme": "Thème Sombre",
    "white theme": "Thème Clair",
    "my id card": "Ma Carte d'Identité",
    "dashboard overview": "Aperçu du Tableau de Bord",
    "return to previous page": "Retour à la Page Précédente",
    "back to top": "Haut de Page",
    "privacy": "Confidentialité",
    "terms": "Conditions",
    "support": "Assistance",
    "powered by": "Propulsé par",
    "filter menu sections...": "Filtrer les sections du menu...",
    "search menus, students, staff, reports...": "Rechercher menus, étudiants, personnel, rapports...",
    "live cameras": "Caméras en Direct",
    "saved evidence vault": "Coffre des Preuves Enregistrées",
    "send to student": "Envoyer à l'Étudiant",
    "personal daily attendance record": "Relevé Quotidien de Présence Personnel",
    "integrated school clinic": "Clinique Scolaire Intégrée",
    "need help?": "Besoin d'Aide ?",
    "contact support": "Contacter le Support",
    "industrial internships": "Stages Industriels",
    "academic & field attachments": "Stages Académiques et de Terrain",
    "my personal health & medical dossier": "Mon Dossier Médical et de Santé Personnel",
    "all staff & student health profiles": "Profils de Santé de Tout le Personnel et des Étudiants"
  },
  es: {
    "headmaster command center": "Centro de Mando del Director",
    "teacher portal": "Portal del Docente",
    "student learning portal": "Portal de Aprendizaje Estudiantil",
    "student hub": "Centro Estudiantil",
    "parent portal": "Portal de Padres",
    "finance & bursar portal": "Portal de Finanzas y Tesorería",
    "accountant desk": "Oficina Contable",
    "staff operations portal": "Portal de Operaciones del Personal",
    "staff ops": "Operaciones Personal",
    "hr portal": "Portal de Recursos Humanos",
    "alumni hub": "Comunidad de Egresados",
    "dashboard": "Panel Principal",
    "overview": "Resumen",
    "students": "Estudiantes",
    "teachers": "Docentes",
    "parents": "Padres",
    "attendance": "Asistencia",
    "examinations": "Exámenes",
    "examinations & schedule": "Exámenes y Horarios",
    "school clinic": "Clínica Escolar",
    "school clinic & medical registry": "Clínica Escolar y Registro Médico",
    "my class timetable": "Mi Horario de Clases",
    "homework & submissions": "Tareas y Entregas",
    "verified report card": "Boleta de Calificaciones Verificada",
    "sign out": "Cerrar Sesión",
    "sign in": "Iniciar Sesión",
    "back": "Volver",
    "blueprint light": "Modo Claro",
    "navy mode": "Modo Azul Marino",
    "full view": "Vista Completa",
    "open new tab": "Abrir Nueva Pestaña",
    "sync to cloud & backup": "Sincronizar Nube y Respaldo",
    "language translator & inbox": "Traductor y Bandeja",
    "direct mobile sms": "SMS Móvil Directo",
    "global educational news": "Noticias Educativas Mundiales",
    "mobile app & push": "App Móvil y Notificaciones",
    "install gbs app now": "Instalar App GBS Ahora",
    "quick actions": "Acciones Rápidas",
    "recent activities": "Actividades Recientes",
    "settings": "Configuración",
    "reports": "Informes",
    "save": "Guardar",
    "cancel": "Cancelar",
    "submit": "Enviar",
    "search": "Buscar",
    "online (cloud ready)": "En línea (Nube Lista)",
    "welcome back": "Bienvenido de nuevo",
    "welcome back,": "Bienvenido de nuevo,",
    "switch module": "Cambiar Módulo",
    "dark theme": "Tema Oscuro",
    "white theme": "Tema Claro",
    "my id card": "Mi Tarjeta ID",
    "operating guide": "Guía de Operación",
    "dashboard overview": "Resumen del Panel",
    "privacy": "Privacidad",
    "terms": "Términos",
    "support": "Soporte",
    "powered by": "Impulsado por",
    "demo sandbox mode": "MODO DEMO PRÁCTICO",
    "live production workspace": "ESPACIO DE PRODUCCIÓN REAL",
    "personal daily attendance record": "Registro Diario de Asistencia Personal",
    "integrated school clinic": "Clínica Escolar Integrada",
    "industrial internships": "Pasantías Industriales",
    "academic & field attachments": "Prácticas Académicas y de Campo",
    "my personal health & medical dossier": "Mi Historial Personal de Salud y Médico",
    "all staff & student health profiles": "Perfiles de Salud de Todo el Personal y Estudiantes"
  },
  ar: {
    "headmaster command center": "مركز قيادة مدير المدرسة",
    "teacher portal": "بوابة المعلم",
    "student learning portal": "بوابة تعلم الطالب",
    "student hub": "مركز الطلاب",
    "parent portal": "بوابة أولياء الأمور",
    "finance & bursar portal": "بوابة المالية والمحاسبة",
    "accountant desk": "مكتب المحاسب",
    "staff operations portal": "بوابة عمليات الموظفين",
    "staff ops": "عمليات الموظفين",
    "hr portal": "بوابة الموارد البشرية",
    "alumni hub": "بوابة الخريجين",
    "dashboard": "لوحة التحكم",
    "overview": "نظرة عامة",
    "students": "الطلاب",
    "teachers": "المعلمون",
    "parents": "أولياء الأمور",
    "attendance": "الحضور والغياب",
    "examinations": "الاختبارات",
    "examinations & schedule": "الاختبارات والجدول",
    "school clinic": "العيادة المدرسية",
    "school clinic & medical registry": "العيادة المدرسية والسجل الطبي",
    "my class timetable": "جدول حصصي",
    "homework & submissions": "الواجبات والتسليمات",
    "verified report card": "كشف الدرجات المعتمد",
    "sign out": "تسجيل الخروج",
    "sign in": "تسجيل الدخول",
    "back": "رجوع",
    "blueprint light": "الوضع المضيء",
    "navy mode": "الوضع الليلي",
    "full view": "عرض كامل",
    "open new tab": "فتح علامة تبويب جديدة",
    "sync to cloud & backup": "مزامنة السحابة والنسخ الاحتياطي",
    "language translator & inbox": "المترجم وصندوق الوارد",
    "direct mobile sms": "رسائل الجوال المباشرة",
    "global educational news": "الأخبار التعليمية العالمية",
    "mobile app & push": "تطبيق الجوال والإشعارات",
    "install gbs app now": "تثبيت تطبيق GBS الآن",
    "quick actions": "إجراءات سريعة",
    "recent activities": "الأنشطة الأخيرة",
    "settings": "الإعدادات",
    "reports": "التقارير",
    "save": "حفظ",
    "cancel": "إلغاء",
    "submit": "إرسال",
    "search": "بحث",
    "online (cloud ready)": "متصل (جاهز للسحابة)",
    "welcome back": "مرحباً بعودتك",
    "welcome back,": "مرحباً بعودتك،",
    "switch module": "تبديل الوحدة",
    "dark theme": "الوضع الداكن",
    "white theme": "الوضع الفاتح",
    "my id card": "بطاقتي التعريفية",
    "operating guide": "دليل التشغيل",
    "dashboard overview": "نظرة عامة على اللوحة",
    "privacy": "الخصوصية",
    "terms": "الشروط",
    "support": "الدعم",
    "powered by": "بدعم من",
    "demo sandbox mode": "وضع التدريب التجريبي",
    "live production workspace": "بيئة الإنتاج الحقيقية",
    "personal daily attendance record": "سجل الحضور اليومي الشخصي",
    "integrated school clinic": "العيادة المدرسية المتكاملة",
    "industrial internships": "التدريب الصناعي",
    "academic & field attachments": "التطبيق الأكاديمي والميداني",
    "my personal health & medical dossier": "ملفي الصحي والطبي الشخصي",
    "all staff & student health profiles": "الملفات الصحية لجميع الموظفين والطلاب"
  },
  pt: {
    "headmaster command center": "Centro de Comando do Diretor",
    "teacher portal": "Portal do Professor",
    "student learning portal": "Portal de Aprendizagem do Aluno",
    "parent portal": "Portal dos Pais",
    "finance & bursar portal": "Portal Financeiro e Tesouraria",
    "accountant desk": "Mesa do Contador",
    "hr portal": "Portal de RH",
    "alumni hub": "Rede de Ex-Alunos",
    "dashboard": "Painel",
    "students": "Estudantes",
    "teachers": "Professores",
    "attendance": "Frequência",
    "examinations": "Exames",
    "school clinic": "Clínica Escolar",
    "sign out": "Sair",
    "sign in": "Entrar",
    "welcome back": "Bem-vindo de volta",
    "welcome back,": "Bem-vindo de volta,",
    "switch module": "Alternar Módulo",
    "dark theme": "Tema Escuro",
    "white theme": "Tema Claro",
    "my id card": "Meu Cartão ID",
    "operating guide": "Guia de Operação",
    "back": "Voltar"
  },
  de: {
    "headmaster command center": "Schulleitung-Kommandozentrale",
    "teacher portal": "Lehrerportal",
    "student learning portal": "Schüler-Lernportal",
    "parent portal": "Elternportal",
    "finance & bursar portal": "Finanz- und Kassenportal",
    "accountant desk": "Buchhaltung",
    "hr portal": "Personalportal",
    "alumni hub": "Alumni-Netzwerk",
    "dashboard": "Übersicht",
    "students": "Schüler",
    "teachers": "Lehrkräfte",
    "attendance": "Anwesenheit",
    "examinations": "Prüfungen",
    "school clinic": "Schulklinik",
    "sign out": "Abmelden",
    "sign in": "Anmelden",
    "welcome back": "Willkommen zurück",
    "welcome back,": "Willkommen zurück,",
    "switch module": "Modul wechseln",
    "dark theme": "Dunkles Design",
    "white theme": "Helles Design",
    "my id card": "Mein Ausweis",
    "operating guide": "Bedienungsanleitung",
    "back": "Zurück"
  },
  sw: {
    "headmaster command center": "Kituo cha Uongozi cha Mkuu wa Shule",
    "teacher portal": "Lango la Mwalimu",
    "student learning portal": "Lango la Kujifunza la Mwanafunzi",
    "parent portal": "Lango la Mzazi",
    "finance & bursar portal": "Lango la Fedha na Mhasibu",
    "accountant desk": "Dawati la Mhasibu",
    "hr portal": "Lango la Rasilimali Watu",
    "dashboard": "Dashibodi",
    "students": "Wanafunzi",
    "teachers": "Walimu",
    "attendance": "Mahudhurio",
    "examinations": "Mitihani",
    "school clinic": "Kliniki ya Shule",
    "sign out": "Ondoka",
    "sign in": "Ingia",
    "welcome back": "Karibu Tena",
    "welcome back,": "Karibu Tena,",
    "switch module": "Badilisha Moduli",
    "dark theme": "Mandhari ya Giza",
    "white theme": "Mandhari ya Mwanga",
    "my id card": "Kitambulisho Changu",
    "operating guide": "Mwongozo wa Matumizi",
    "back": "Rudi"
  },
  tw: {
    "headmaster command center": "Sukuu Panin Adwumayɛbea",
    "teacher portal": "Ɔkyerɛkyerɛni Adwumayɛbea",
    "student learning portal": "Osuani Adesua Beae",
    "parent portal": "Ɔwofoɔ Nkitahodi Beae",
    "finance & bursar portal": "Sikasɛm ne Ka Adwumayɛbea",
    "accountant desk": "Sikasɛm Adwumayɛbea",
    "hr portal": "Adwumayɛfoɔ Nhyehyɛeɛ",
    "dashboard": "Adwumayɛbea",
    "students": "Asuafoɔ",
    "teachers": "Akyerɛkyerɛfoɔ",
    "attendance": "Sukuu Ba ne Kɔ",
    "examinations": "Sɔhwɛ",
    "school clinic": "Sukuu Ayaresabea",
    "sign out": "Pue",
    "sign in": "Bra Mu",
    "welcome back": "Akwaaba Bio",
    "welcome back,": "Akwaaba Bio,",
    "switch module": "Sesa Dwumadi",
    "dark theme": "Anadwo Ahosuo",
    "white theme": "Hann Ahosuo",
    "my id card": "Me ID Krataa",
    "operating guide": "Dwumadi Akwankyerɛ",
    "back": "San Akyi"
  },
  zh: {
    "headmaster command center": "校长指挥中心",
    "teacher portal": "教师门户",
    "student learning portal": "学生学习门户",
    "parent portal": "家长门户",
    "finance & bursar portal": "财务与会计门户",
    "accountant desk": "财务处",
    "hr portal": "人事门户",
    "alumni hub": "校友中心",
    "dashboard": "仪表板",
    "students": "学生",
    "teachers": "教师",
    "attendance": "考勤记录",
    "examinations": "考试管理",
    "school clinic": "校医务室",
    "sign out": "退出登录",
    "sign in": "登录",
    "welcome back": "欢迎回来",
    "welcome back,": "欢迎回来，",
    "switch module": "切换模块",
    "dark theme": "深色主题",
    "white theme": "浅色主题",
    "my id card": "我的证件卡",
    "operating guide": "操作指南",
    "back": "返回"
  },
  hi: {
    "headmaster command center": "प्रधानाचार्य कमान केंद्र",
    "teacher portal": "शिक्षक पोर्टल",
    "student learning portal": "छात्र शिक्षण पोर्टल",
    "parent portal": "अभिभावक पोर्टल",
    "dashboard": "डैशबोर्ड",
    "students": "छात्र",
    "teachers": "शिक्षक",
    "attendance": "उपस्थिति",
    "examinations": "परीक्षाएं",
    "school clinic": "स्कूल क्लिनिक",
    "sign out": "लॉग आउट",
    "sign in": "लॉग इन करें",
    "welcome back": "वापस स्वागत है",
    "welcome back,": "वापस स्वागत है,",
    "switch module": "मॉड्यूल बदलें",
    "dark theme": "डार्क थीम",
    "white theme": "लाइट थीम",
    "my id card": "मेरा आईडी कार्ड",
    "operating guide": "संचालन मार्गदर्शिका",
    "back": "वापस"
  },
  ja: {
    "headmaster command center": "校長管理センター",
    "teacher portal": "教員ポータル",
    "student learning portal": "生徒学習ポータル",
    "parent portal": "保護者ポータル",
    "dashboard": "ダッシュボード",
    "students": "生徒",
    "teachers": "教員",
    "attendance": "出欠記録",
    "examinations": "試験管理",
    "school clinic": "学校保健室",
    "sign out": "ログアウト",
    "sign in": "ログイン",
    "welcome back": "おかえりなさい",
    "welcome back,": "おかえりなさい、",
    "switch module": "モジュール切替",
    "dark theme": "ダークテーマ",
    "white theme": "ライトテーマ",
    "my id card": "マイIDカード",
    "operating guide": "操作ガイド",
    "back": "戻る"
  }
};

const SKIP_TAGS = new Set([
  "SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "CODE", "PRE", "KBD", "SAMP", "TEXTAREA", "CANVAS", "VIDEO", "AUDIO"
]);
const TRANSLATABLE_ATTRS = ["placeholder", "aria-label"];

const memoryCachesByLang = new Map(); // lang -> Map<coreString, translatedCore>
const textNodeState = new WeakMap();  // Text -> { source, applied, prefix, core, suffix, lang }
const elementAttrState = new WeakMap(); // Element -> Map<attrName, { source, applied, prefix, core, suffix, lang }>
const trackedTextNodes = new Set();   // Set<Text>
const trackedAttrElements = new Set(); // Set<Element>

let activeLanguageCode = "en";
let observerInstance = null;
let flushTimer = null;
let batchQueueTimer = null;
const pendingStrings = new Set();
const inFlightStrings = new Set();
const failedCooldownByKey = new Map(); // `${lang}|${core}` -> timestampMs
let activeBatchRequests = 0;
const MAX_CONCURRENT_BATCHES = 3;
let isWritingDom = false;

export function isDeveloperRouteOrDomActive() {
  if (typeof window === "undefined") return false;
  const pathname = String(window.location?.pathname || "").toLowerCase();
  if (pathname === "/developer" || pathname.startsWith("/developer/") || pathname.startsWith("/developer-control-center")) {
    return true;
  }
  if (typeof document !== "undefined" && document.querySelector('[data-gbs-developer-portal="true"]')) {
    return true;
  }
  return false;
}

function getLangCache(langCode) {
  const clean = String(langCode || "en").toLowerCase();
  if (memoryCachesByLang.has(clean)) return memoryCachesByLang.get(clean);
  const map = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(`${CACHE_STORAGE_PREFIX}${clean}`) || "{}");
    if (raw && typeof raw === "object") {
      Object.entries(raw).forEach(([k, v]) => {
        if (k && v) map.set(k, v);
      });
    }
  } catch { }
  memoryCachesByLang.set(clean, map);
  return map;
}

function persistLangCache(langCode, map) {
  const clean = String(langCode || "en").toLowerCase();
  try {
    if (map.size > MAX_LOCAL_CACHE_ENTRIES) {
      const entries = Array.from(map.entries()).slice(-MAX_LOCAL_CACHE_ENTRIES);
      map.clear();
      entries.forEach(([k, v]) => map.set(k, v));
    }
    localStorage.setItem(`${CACHE_STORAGE_PREFIX}${clean}`, JSON.stringify(Object.fromEntries(map.entries())));
  } catch { }
}

function lookupCachedTranslation(core, langCode) {
  const lowerLang = String(langCode || "en").toLowerCase();
  if (lowerLang === "en") return core;

  const mem = getLangCache(lowerLang);
  if (mem.has(core)) return mem.get(core);

  const pack = INSTANT_PHRASES[lowerLang];
  if (pack) {
    const normalized = core.replace(/\s+/g, " ").trim().toLowerCase();
    if (pack[normalized]) {
      mem.set(core, pack[normalized]);
      return pack[normalized];
    }
  }
  return null;
}

function splitEdgeDecorators(rawText) {
  const raw = String(rawText || "");
  if (!raw.trim()) return { prefix: raw, core: "", suffix: "" };

  // Match leading whitespace, bullets, pictographic icons, arrows, or variation selectors while keeping words cleanly inside `core`
  const leadRe = /^([\s\p{Extended_Pictographic}\p{Emoji_Presentation}\u200D\uFE0F\u2600-\u27BF•·►▶▸★☆✓✔✕✖→↗←⬇⬆⛶]+)(?=\s*\S)/u;
  const leadMatch = raw.match(leadRe);
  const prefix = leadMatch ? leadMatch[1] : (raw.match(/^\s+/)?.[0] || "");
  let rest = raw.slice(prefix.length);

  const trailRe = /([\s•·►▶▸★☆✓✔✕→↗←⬇⬆\p{Extended_Pictographic}\uFE0F]+)$/u;
  const trailMatch = rest.match(trailRe);
  let suffix = "";
  if (trailMatch && trailMatch[1].length < rest.length) {
    suffix = trailMatch[1];
    rest = rest.slice(0, rest.length - suffix.length);
  }

  return { prefix, core: rest.trim(), suffix };
}

function isSkippableCore(core) {
  if (!core || core.length < 2 || core.length > 1500) return true;
  // Require at least two alphabetic letters so pure numbers, dates, currencies & symbols skip
  const letters = core.match(/[A-Za-z]/g);
  if (!letters || letters.length < 2) return true;
  if (/^\S+@\S+\.\S+$/.test(core)) return true; // emails
  if (/^https?:\/\//i.test(core)) return true; // URLs
  if (/^[A-Z]{2,5}\s*[₹$€£¥₦₵]/i.test(core)) return true; // pure currency tokens
  if (/^v\d+\.\d+(\.\d+)?$/i.test(core)) return true; // version tags like v3.0.0
  if (/^(CTRL|CMD|ALT)\s*\+\s*[A-Z0-9]$/i.test(core)) return true; // keyboard shortcuts
  // Skip structured serial/record IDs like STU-2026-0001, GBS-1001, SHA-256, TRN-2026-4411 (contains digits + hyphens/underscores)
  if (/^[A-Z0-9_/-]{2,24}$/.test(core) && /\d/.test(core) && !/\s/.test(core)) return true;
  // Skip short 2-4 letter technical acronyms like PDF, SMS, CSV, GPS, CCTV, API, URL, JWT, ID, HR, GHS, USD, EUR
  if (/^(PDF|SMS|CSV|GPS|CCTV|API|URL|JWT|ID|HR|GHS|USD|EUR|GBP|NGN|KES|ZAR|LTR|RTL|UTC|ISO|OTP|QR|OMR|AI|FX|KB|MB|GB|OK|AM|PM|N\/A)$/i.test(core)) return true;
  return false;
}

function isNodeExcluded(node) {
  let el = node?.nodeType === 1 ? node : node?.parentElement;
  while (el) {
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (
      el.getAttribute("data-gbs-no-translate") === "true" ||
      el.getAttribute("translate") === "no"
    ) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

function applyTranslatedTextToNode(node, langCode) {
  if (!node || !node.isConnected || isNodeExcluded(node)) return;
  const currentVal = node.nodeValue || "";
  if (!currentVal.trim()) return;

  let rec = textNodeState.get(node);
  if (!rec) {
    const parts = splitEdgeDecorators(currentVal);
    rec = {
      source: currentVal,
      applied: currentVal,
      prefix: parts.prefix,
      core: parts.core,
      suffix: parts.suffix,
      lang: "en"
    };
    textNodeState.set(node, rec);
    trackedTextNodes.add(node);
  } else if (currentVal !== rec.applied) {
    // React updated this node naturally; record the new authoritative English source
    const parts = splitEdgeDecorators(currentVal);
    rec.source = currentVal;
    rec.applied = currentVal;
    rec.prefix = parts.prefix;
    rec.core = parts.core;
    rec.suffix = parts.suffix;
    rec.lang = "en";
  }

  if (langCode === "en") {
    if (node.nodeValue !== rec.source) {
      isWritingDom = true;
      node.nodeValue = rec.source;
      isWritingDom = false;
    }
    rec.applied = rec.source;
    rec.lang = "en";
    return;
  }

  if (isSkippableCore(rec.core)) return;

  const hit = lookupCachedTranslation(rec.core, langCode);
  if (hit) {
    const nextValue = `${rec.prefix}${hit}${rec.suffix}`;
    if (node.nodeValue !== nextValue) {
      isWritingDom = true;
      node.nodeValue = nextValue;
      isWritingDom = false;
    }
    rec.applied = nextValue;
    rec.lang = langCode;
  } else {
    const failKey = `${langCode}|${rec.core}`;
    const cooldownUntil = failedCooldownByKey.get(failKey) || 0;
    if (Date.now() >= cooldownUntil && !inFlightStrings.has(failKey)) {
      pendingStrings.add(rec.core);
    }
  }
}

function applyTranslatedAttrsToElement(el, langCode) {
  if (!el || !el.isConnected || el.nodeType !== 1 || isNodeExcluded(el)) return;

  let attrMap = elementAttrState.get(el);
  const attrsToCheck = [...TRANSLATABLE_ATTRS];
  if (el.tagName === "INPUT" && (el.type === "button" || el.type === "submit")) {
    attrsToCheck.push("value");
  }
  if (el.tagName === "OPTGROUP") {
    attrsToCheck.push("label");
  }

  for (const attr of attrsToCheck) {
    const currentAttrVal = el.getAttribute(attr);
    if (!currentAttrVal || !currentAttrVal.trim()) continue;

    if (!attrMap) {
      attrMap = new Map();
      elementAttrState.set(el, attrMap);
      trackedAttrElements.add(el);
    }

    let rec = attrMap.get(attr);
    if (!rec) {
      const parts = splitEdgeDecorators(currentAttrVal);
      rec = {
        source: currentAttrVal,
        applied: currentAttrVal,
        prefix: parts.prefix,
        core: parts.core,
        suffix: parts.suffix,
        lang: "en"
      };
      attrMap.set(attr, rec);
    } else if (currentAttrVal !== rec.applied) {
      const parts = splitEdgeDecorators(currentAttrVal);
      rec.source = currentAttrVal;
      rec.applied = currentAttrVal;
      rec.prefix = parts.prefix;
      rec.core = parts.core;
      rec.suffix = parts.suffix;
      rec.lang = "en";
    }

    if (langCode === "en") {
      if (el.getAttribute(attr) !== rec.source) {
        isWritingDom = true;
        el.setAttribute(attr, rec.source);
        isWritingDom = false;
      }
      rec.applied = rec.source;
      rec.lang = "en";
      continue;
    }

    if (isSkippableCore(rec.core)) continue;
    const hit = lookupCachedTranslation(rec.core, langCode);
    if (hit) {
      const nextVal = `${rec.prefix}${hit}${rec.suffix}`;
      if (el.getAttribute(attr) !== nextVal) {
        isWritingDom = true;
        el.setAttribute(attr, nextVal);
        isWritingDom = false;
      }
      rec.applied = nextVal;
      rec.lang = langCode;
    } else {
      const failKey = `${langCode}|${rec.core}`;
      const cooldownUntil = failedCooldownByKey.get(failKey) || 0;
      if (Date.now() >= cooldownUntil && !inFlightStrings.has(failKey)) {
        pendingStrings.add(rec.core);
      }
    }
  }
}

function scanSubtree(root, langCode) {
  if (typeof document === "undefined" || !root) return;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let cur = walker.currentNode;
  while (cur) {
    if (cur.nodeType === 3) {
      applyTranslatedTextToNode(cur, langCode);
    } else if (cur.nodeType === 1) {
      applyTranslatedAttrsToElement(cur, langCode);
    }
    cur = walker.nextNode();
  }
}

async function flushPendingTranslations(langCode) {
  if (!langCode || langCode === "en") {
    pendingStrings.clear();
    return;
  }

  while (activeBatchRequests < MAX_CONCURRENT_BATCHES && pendingStrings.size > 0) {
    const batch = [];
    const now = Date.now();
    for (const s of Array.from(pendingStrings)) {
      pendingStrings.delete(s);
      const fk = `${langCode}|${s}`;
      const cooldown = failedCooldownByKey.get(fk) || 0;
      if (!inFlightStrings.has(fk) && now >= cooldown) {
        batch.push(s);
        inFlightStrings.add(fk);
        if (batch.length >= 80) break;
      }
    }
    if (batch.length === 0) break;

    activeBatchRequests++;
    (async () => {
      try {
        const res = await fetch(resolveApiUrl("/translate/batch"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ texts: batch, targetLang: langCode })
        });
        const mem = getLangCache(langCode);
        const resolvedSet = new Set();
        if (res.ok) {
          const payload = await res.json();
          const map = payload?.data?.translations || {};
          let added = 0;
          Object.entries(map).forEach(([orig, tr]) => {
            if (orig && tr && String(tr).trim()) {
              mem.set(orig, String(tr).trim());
              resolvedSet.add(orig);
              failedCooldownByKey.delete(`${langCode}|${orig}`);
              added++;
            }
          });
          if (added > 0) {
            persistLangCache(langCode, mem);
          }
        }
        // Any string that failed or returned empty gets a 20s cooldown so we NEVER spin in a 429 retry storm
        const cooldownAt = Date.now() + 20000;
        for (const orig of batch) {
          if (!resolvedSet.has(orig) && !mem.has(orig)) {
            failedCooldownByKey.set(`${langCode}|${orig}`, cooldownAt);
          }
        }
      } catch {
        const cooldownAt = Date.now() + 20000;
        for (const orig of batch) {
          failedCooldownByKey.set(`${langCode}|${orig}`, cooldownAt);
        }
      } finally {
        batch.forEach((s) => inFlightStrings.delete(`${langCode}|${s}`));
        activeBatchRequests = Math.max(0, activeBatchRequests - 1);
      }

      if (activeLanguageCode === langCode) {
        scanSubtree(document.body, langCode);
        if (pendingStrings.size > 0) {
          scheduleBatchFlush(langCode);
        }
      }
    })();
  }
}

function scheduleBatchFlush(langCode) {
  if (batchQueueTimer) clearTimeout(batchQueueTimer);
  batchQueueTimer = setTimeout(() => {
    flushPendingTranslations(langCode);
  }, 18);
}

export function restoreAllToEnglish() {
  if (typeof document === "undefined") return;
  isWritingDom = true;
  try {
    for (const node of trackedTextNodes) {
      if (!node.isConnected) {
        trackedTextNodes.delete(node);
        continue;
      }
      const rec = textNodeState.get(node);
      if (rec && node.nodeValue === rec.applied && node.nodeValue !== rec.source) {
        node.nodeValue = rec.source;
      }
      if (rec) {
        rec.applied = rec.source;
        rec.lang = "en";
      }
    }

    for (const el of trackedAttrElements) {
      if (!el.isConnected) {
        trackedAttrElements.delete(el);
        continue;
      }
      const attrMap = elementAttrState.get(el);
      if (!attrMap) continue;
      for (const [attr, rec] of attrMap.entries()) {
        if (el.getAttribute(attr) === rec.applied && el.getAttribute(attr) !== rec.source) {
          el.setAttribute(attr, rec.source);
        }
        rec.applied = rec.source;
        rec.lang = "en";
      }
    }
  } finally {
    isWritingDom = false;
  }
  pendingStrings.clear();
}

function ensureObserverRunning() {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined" || observerInstance) return;
  observerInstance = new MutationObserver(() => {
    if (isWritingDom) return;
    if (activeLanguageCode === "en") return;
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      if (activeLanguageCode !== "en") {
        scanSubtree(document.body, activeLanguageCode);
        if (pendingStrings.size > 0) scheduleBatchFlush(activeLanguageCode);
      }
    }, 30);
  });
  observerInstance.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["placeholder", "aria-label"]
  });
}

export function setDomTranslationLanguage(langCode = "en") {
  if (typeof document === "undefined") return;
  const clean = String(langCode || "en").toLowerCase();

  if (clean === "en") {
    activeLanguageCode = "en";
    if (observerInstance) {
      observerInstance.disconnect();
      observerInstance = null;
    }
    restoreAllToEnglish();
    return;
  }

  activeLanguageCode = clean;
  pendingStrings.clear();
  scanSubtree(document.body, clean);
  if (pendingStrings.size > 0) {
    scheduleBatchFlush(clean);
  }
  ensureObserverRunning();
  // Follow-up sweep catches portals, lazy tabs & async renders shortly after language switch
  setTimeout(() => {
    if (activeLanguageCode === clean && document.body) {
      scanSubtree(document.body, clean);
      if (pendingStrings.size > 0) scheduleBatchFlush(clean);
    }
  }, 220);
  setTimeout(() => {
    if (activeLanguageCode === clean && document.body) {
      scanSubtree(document.body, clean);
      if (pendingStrings.size > 0) scheduleBatchFlush(clean);
    }
  }, 750);
}

export function stopAndRestoreEnglishForDeveloper() {
  // Preserved as a safe reset utility (restores English LTR when explicitly invoked)
  activeLanguageCode = "en";
  if (observerInstance) {
    observerInstance.disconnect();
    observerInstance = null;
  }
  restoreAllToEnglish();
  if (typeof document !== "undefined") {
    document.documentElement.lang = "en";
    document.documentElement.dir = "ltr";
  }
}

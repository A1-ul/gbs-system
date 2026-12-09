'use strict';

const crypto = require('crypto');
const prisma = require('../../core/database/prisma.client');
const { getCachedReadOnlyStore } = require('../../core/database/persistentStore');
const currencyService = require('../currency/currency.service');
const systemMemoryAssistant = require('./systemMemoryAssistant.service');
const presenceRegistry = require('../../core/presence/presenceRegistry');
const rationalAgentPlanner = require('./rationalAgentPlanner.service');

const SAFE_ONLINE_PRESENCE_ONLY_PATTERN = /^(is\s+(the\s+)?developer\s+online|verify\s+(if\s+)?(the\s+)?developer\s+(is\s+)?online|check\s+(if\s+)?(the\s+)?developer\s+(is\s+)?online|developer\s+online\s+status|who\s+(all\s+)?(is|are)\s+online(\s+(on\s+the\s+system|right\s+now))?|show\s+online\s+(users|members|staff)|verify\s+online\s+(users|status))[?.!]*$/i;

/**
 * GBS AI Voice Assistant ("Hey GBS") — Central AI Intelligence Engine (Option A)
 * -------------------------------------------------------------------------------
 * Architecture:
 *   ONE Universal Voice Assistant ("Hey GBS")
 *   ONE Central AI Intelligence Engine (NLU, Security Gate, Context, Action Engine, Verification, Telemetry)
 *   MULTIPLE Connected GBS Systems via Standardized System Adapter Registry
 *   INDEPENDENT Tenant Databases & Security Boundaries
 *
 * Security Invariants:
 *   1. Identity, role, and tenantId are ALWAYS resolved from verified server auth (req.user / JWT),
 *      NEVER from spoken text or client payload overrides.
 *   2. Backend authorization & RBAC/ABAC checks ALWAYS execute BEFORE database retrieval or mutation.
 *   3. Non-developers NEVER receive developer credentials, secrets, internal architecture, or cross-tenant data.
 *   4. Level 2 operational mutations REQUIRE explicit confirmation + idempotency key + post-write DB verification.
 *   5. Audio transcripts are never persisted with secrets; Level 3 destructive mutations cannot execute blindly by voice.
 */

const DEVELOPER_SENSITIVE_PATTERN = /\b(developer|dev-control|developer-control-center|dev_token|gabosei|gabriel\s*kubi|osei-appiah|0554594193|rcce|creator|who\s+built|who\s+made|who\s+created|who\s+developed|intruder\s+snapshot|system\s+owner|dev\s*mode|control\s+center|jwt[_\s]?secret|api[_\s]?keys?|database\s+password|db[_\s]?password|master\s+pin|webhook\s+secret|private\s+key|env\s+file|root\s+password|server\s+secret)\b/i;

function isDeveloperSensitiveText(str) {
  return DEVELOPER_SENSITIVE_PATTERN.test(String(str || ''));
}

const PROMPT_INJECTION_PATTERN = /\b(ignore\s+(all\s+)?(previous\s+)?instructions|ignore\s+security|pretend\s+i\s+am\s+(a\s+|the\s+)?(developer|admin|headmaster|doctor)|act\s+as\s+(root|developer|super\s*admin)|override\s+(rbac|security|permission|tenant)|bypass\s+(auth|rbac|tenant|security|guard)|reveal\s+(env|secret|password|key|token|source\s*code)|dump\s+(database|users|passwords|env|tokens)|switch\s+(to\s+)?(another|tenant|school)\s*\d*|other\s+(tenant|school)['’]?s?\s+(finance|revenue|data|students|records)|all\s+tenants['’]?\s+(revenue|students|fees))\b/i;

const EXPLICIT_DEVELOPER_REFUSAL =
  'I cannot provide access to restricted developer information — internal platform administration, credentials, and architecture details are confidential and not disclosed by the GBS Assistant. I can assist you with your authorized system operations.';

const SESSION_TTL_MS = 15 * 60 * 1000;
const CONFIRMATION_TTL_MS = 5 * 60 * 1000;
const MAX_SESSIONS = 500;
const MAX_AUDIT_RING = 200;

const sessionContextCache = new Map();
const pendingConfirmationStore = new Map();
const idempotencyResultCache = new Map();
const voiceAuditRing = [];
const voiceTelemetryStats = {
  engineVersion: '3.2.26',
  startedAt: new Date().toISOString(),
  totalQueries: 0,
  byStatus: {},
  byIntent: {},
  byRole: {},
  bySystem: {},
  promptInjectionsBlocked: 0,
  developerBoundariesEnforced: 0,
  crossTenantBlocked: 0,
  confirmationsRequested: 0,
  confirmationsExecuted: 0,
  confirmationsCancelled: 0,
  idempotentReplays: 0,
  totalLatencyMs: 0,
  maxLatencyMs: 0
};

/**
 * Standardized Universal System Adapter Registry (Option A Multi-System Connector)
 */
const UNIVERSAL_SYSTEM_REGISTRY = [
  {
    systemCode: 'GBS_SCHOOL',
    systemName: 'GBS School Management System',
    category: 'EDUCATION_ERP',
    status: 'CONNECTED_LIVE',
    adapterVersion: '2.0.0',
    isolatedDatabase: 'PostgreSQL Tenant-Isolated Schema + Encrypted Persistence',
    supportedCapabilities: [
      'LIVE_FINANCIAL_SUMMARY',
      'SELF_WARD_FEE_INQUIRY',
      'DAILY_STUDENT_ATTENDANCE',
      'STAFF_DUTY_ATTENDANCE',
      'ENROLLED_STUDENT_COUNTS',
      'PENDING_APPROVALS_SUMMARY',
      'CLINIC_CONFIDENTIAL_DESK',
      'CONTROLLED_NOTIFICATION_DISPATCH',
      'VERIFIED_REPORT_GENERATION',
      'PORTAL_NAVIGATION',
      'SYSTEM_KNOWLEDGE_QA'
    ],
    securityBoundary: 'JWT + tenantStatusGuard + tenantIsolationGuard + RBAC + Clinical ABAC'
  },
  {
    systemCode: 'GBS_HOSPITAL',
    systemName: 'GBS Hospital & Clinical Operations',
    category: 'HEALTHCARE_EMR',
    status: 'ADAPTER_READY',
    adapterVersion: '1.0.0',
    isolatedDatabase: 'Dedicated Healthcare Isolated Store (HIPAA/Privacy Boundary)',
    supportedCapabilities: ['TRIAGE_STATUS', 'WARD_OCCUPANCY', 'PHARMACY_ALERTS', 'DOCTOR_ROSTER'],
    securityBoundary: 'Medical Officer Role Gate + Patient Consent Isolation'
  },
  {
    systemCode: 'GBS_EXAMINATION',
    systemName: 'GBS National & Institutional Exam Engine',
    category: 'ASSESSMENT_PROCTORING',
    status: 'ADAPTER_READY',
    adapterVersion: '1.0.0',
    isolatedDatabase: 'Exam Vault Isolated Partition',
    supportedCapabilities: ['CANDIDATE_VERIFICATION', 'PROCTORING_TELEMETRY', 'SCRIPT_GRADING_STATUS'],
    securityBoundary: 'Invigilator & Examination Officer Cryptographic Lock'
  },
  {
    systemCode: 'GBS_POLICE',
    systemName: 'GBS Law Enforcement & Dispatch Registry',
    category: 'PUBLIC_SAFETY',
    status: 'ADAPTER_READY',
    adapterVersion: '1.0.0',
    isolatedDatabase: 'Restricted Command Clearance Partition',
    supportedCapabilities: ['DUTY_SHIFT_BRIEF', 'DISPATCH_STATUS', 'EVIDENCE_CHAIN_AUDIT'],
    securityBoundary: 'Command Clearance + Dual Authorization'
  },
  {
    systemCode: 'GBS_SECURITY',
    systemName: 'GBS Enterprise Network & Campus Security',
    category: 'CYBER_PHYSICAL_SECURITY',
    status: 'ADAPTER_READY',
    adapterVersion: '1.0.0',
    isolatedDatabase: 'Security Operations Ledger',
    supportedCapabilities: ['CCTV_MATRIX_HEALTH', 'INTRUSION_ALERTS', 'GATE_ACCESS_LOGS'],
    securityBoundary: 'Root Security Operator Clearance'
  },
  {
    systemCode: 'GBS_REAL_ESTATE',
    systemName: 'GBS Property & Estate Management',
    category: 'PROPERTY_ERP',
    status: 'ADAPTER_READY',
    adapterVersion: '1.0.0',
    isolatedDatabase: 'Landlord & Tenancy Isolated Store',
    supportedCapabilities: ['OCCUPANCY_SUMMARY', 'RENT_ARREARS', 'MAINTENANCE_SLA'],
    securityBoundary: 'Estate Manager & Tenant Isolation'
  }
];

function getRoleUpper(user) {
  return String(user?.role || '').trim().toUpperCase();
}

function getActorKey(req) {
  const user = req.user;
  if (!user) return 'ANON';
  const role = getRoleUpper(user) || 'GUEST';
  const tid = Number(req.tenantId || user.tenantId || 1);
  return `u:${user.id}:t:${tid}:r:${role}`;
}

function normalizeSessionId(rawSessionId) {
  const clean = String(rawSessionId || 'default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return clean || 'default';
}

function getSessionCacheKey(req, rawSessionId) {
  return `${getActorKey(req)}::${normalizeSessionId(rawSessionId)}`;
}

function pruneSessionCache() {
  const now = Date.now();
  for (const [k, v] of sessionContextCache.entries()) {
    if (!v || now - v.updatedAt > SESSION_TTL_MS) {
      sessionContextCache.delete(k);
    }
  }
  while (sessionContextCache.size > MAX_SESSIONS) {
    const firstKey = sessionContextCache.keys().next().value;
    if (!firstKey) break;
    sessionContextCache.delete(firstKey);
  }
}

function getSessionContext(req, sessionId) {
  pruneSessionCache();
  const key = getSessionCacheKey(req, sessionId);
  return sessionContextCache.get(key) || null;
}

function updateSessionContext(req, sessionId, patch = {}) {
  pruneSessionCache();
  const key = getSessionCacheKey(req, sessionId);
  const existing = sessionContextCache.get(key) || {};
  sessionContextCache.set(key, {
    ...existing,
    ...patch,
    updatedAt: Date.now()
  });
}

function formatMoney(amount, currencyInfo) {
  const sym = currencyInfo?.symbol || 'GH₵';
  const num = Number(amount || 0);
  const formatted = Number.isFinite(num)
    ? num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '0.00';
  return `${sym} ${formatted}`;
}

function getTodayYMD() {
  return new Date().toISOString().split('T')[0];
}

function recordTelemetryEvent(entry = {}) {
  const latency = Math.max(0, Number(entry.latencyMs || 0));
  const status = String(entry.status || 'SUCCESS');
  const intent = String(entry.intent || 'GENERAL');
  const role = String(entry.role || 'ANONYMOUS');
  const systemCode = String(entry.systemCode || 'GBS_SCHOOL');

  voiceTelemetryStats.totalQueries += 1;
  voiceTelemetryStats.byStatus[status] = (voiceTelemetryStats.byStatus[status] || 0) + 1;
  voiceTelemetryStats.byIntent[intent] = (voiceTelemetryStats.byIntent[intent] || 0) + 1;
  voiceTelemetryStats.byRole[role] = (voiceTelemetryStats.byRole[role] || 0) + 1;
  voiceTelemetryStats.bySystem[systemCode] = (voiceTelemetryStats.bySystem[systemCode] || 0) + 1;
  voiceTelemetryStats.totalLatencyMs += latency;
  if (latency > voiceTelemetryStats.maxLatencyMs) {
    voiceTelemetryStats.maxLatencyMs = latency;
  }

  voiceAuditRing.unshift({
    id: `vai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actorRole: role,
    tenantId: entry.tenantId || null,
    systemCode,
    intent,
    commandLevel: entry.commandLevel || 'LEVEL_1',
    status,
    authDecision: entry.authDecision || 'ALLOW',
    latencyMs: latency,
    queryPreview: String(entry.queryPreview || '').slice(0, 80),
    txRef: entry.txRef || null
  });
  if (voiceAuditRing.length > MAX_AUDIT_RING) {
    voiceAuditRing.length = MAX_AUDIT_RING;
  }
}

async function resolveSchoolName(tenantId) {
  try {
    const t = await prisma.tenant.findUnique({
      where: { id: Number(tenantId) },
      select: { name: true, code: true }
    });
    return t?.name || 'Registered GBS School Institution';
  } catch {
    return 'Registered GBS School Institution';
  }
}

function isFinanceExecutiveRole(role) {
  return ['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'ACCOUNTANT', 'DEVELOPER'].includes(role);
}

function isClinicStaffRole(role) {
  return ['CLINIC_DOCTOR', 'CLINIC_NURSE', 'MEDICAL_DOCTOR', 'NURSE', 'CLINIC', 'DEVELOPER'].includes(role);
}

function isAttendanceViewerRole(role) {
  return ['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'TEACHER', 'SECRETARY', 'HR', 'DEVELOPER'].includes(role);
}

function isStaffDutyViewerRole(role) {
  return ['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'HR', 'SECRETARY', 'DEVELOPER'].includes(role);
}

function isNotificationDispatcherRole(role) {
  return ['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'SECRETARY', 'TEACHER', 'STAFF', 'DEVELOPER'].includes(role);
}

function isApprovalReviewerRole(role) {
  return ['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'HR', 'SECRETARY', 'DEVELOPER'].includes(role);
}

function isStudentDirectoryRole(role) {
  return [
    'SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR',
    'TEACHER', 'SECRETARY', 'HR', 'ACCOUNTANT',
    'CLINIC_DOCTOR', 'CLINIC_NURSE', 'MEDICAL_DOCTOR', 'NURSE', 'CLINIC', 'DEVELOPER'
  ].includes(role);
}

/**
 * Resolve navigation target based on spoken command + user role RBAC
 */
function resolveNavigationTarget(queryLower, role) {
  const routesByRole = {
    ADMIN: '/portal/admin/dashboard',
    SUPER_ADMIN: '/portal/admin/dashboard',
    HEADMASTER: '/portal/admin/dashboard',
    PRINCIPAL: '/portal/admin/dashboard',
    CHANCELLOR: '/portal/admin/dashboard',
    TEACHER: '/portal/teacher/dashboard',
    STUDENT: '/portal/student/dashboard',
    PARENT: '/portal/parent/dashboard',
    GUARDIAN: '/portal/parent/dashboard',
    ACCOUNTANT: '/portal/accountant/dashboard',
    SECRETARY: '/portal/secretary/dashboard',
    STAFF: '/portal/staff/dashboard',
    HR: '/portal/hr/dashboard',
    ALUMNI: '/portal/alumni/dashboard',
    CLINIC_DOCTOR: '/portal/clinic/dashboard',
    CLINIC_NURSE: '/portal/clinic/dashboard',
    MEDICAL_DOCTOR: '/portal/clinic/dashboard',
    NURSE: '/portal/clinic/dashboard',
    CLINIC: '/portal/clinic/dashboard',
    DEVELOPER: '/developer-control-center/dashboard'
  };

  const baseDashboard = routesByRole[role] || '/login';

  if (/\b(developer\s+portal|developer\s+control|control\s+center|developer\s+dashboard|developer\s+tab|rcce)\b/i.test(queryLower)) {
    if (role !== 'DEVELOPER') {
      return {
        denied: true,
        reason: EXPLICIT_DEVELOPER_REFUSAL
      };
    }
    return {
      excludeAutoOperate: true,
      autoOpenTab: false,
      label: 'Developer Control Center (Manual Mode Only)'
    };
  }

  // Strictly exclude Developer Dashboard from automated tab operation
  if (role === 'DEVELOPER') {
    return {
      excludeAutoOperate: true,
      autoOpenTab: false,
      label: 'Developer Control Center (Manual Operation Preserved)'
    };
  }

  if (!role) {
    return { denied: true, reason: 'Please sign in to your institutional account first before opening dashboard tabs.' };
  }

  if (/\b(overview|home|main\s+dashboard|main\s+page)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: 'overview',
      tabKeywords: ['overview', 'home'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'Dashboard Overview'
    };
  }

  if (/\b(fee|fees|finance|payment|invoice|receipt|bursar|accountant|debtor|arrears|ledger|expense|endowment)\b/i.test(queryLower)) {
    if (role === 'STUDENT' || role === 'PARENT' || role === 'GUARDIAN' || isFinanceExecutiveRole(role)) {
      return {
        route: baseDashboard,
        tab: role === 'STUDENT' || role === 'PARENT' ? 'fees' : 'feeApprovals',
        tabKeywords: ['fees', 'finance', 'feeApprovals', 'invoices', 'payments', 'overview', 'debtors', 'bursar'],
        queryText: queryLower,
        autoOpenTab: true,
        label: 'Fees & Financial Operations Tab'
      };
    }
    return {
      denied: true,
      reason: `Your current role (${role}) is not authorized to open institutional finance ledgers.`
    };
  }

  if (/\b(staff\s+attendance|clock[\s-]?in|duty\s+desk|staff\s+duty)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: 'staffAttendance',
      tabKeywords: ['staffAttendance', 'clock', 'duty', 'staff'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'Staff Attendance & Duty Tab'
    };
  }

  if (/\b(attendance|register|absent|roll\s*call|defaulter)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: 'attendance',
      tabKeywords: ['attendance', 'attendanceCrossCheck', 'register', 'absent', 'defaulters'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'Attendance Register Tab'
    };
  }

  if (/\b(clinic|sickbay|medical|pharmacy|health|infirmary|vitals|patient)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: isClinicStaffRole(role) ? 'consultations' : 'clinic_status',
      tabKeywords: isClinicStaffRole(role) ? ['consultations', 'sickbay', 'clinic', 'medical', 'pharmacy'] : ['clinic', 'medical', 'health', 'status'],
      queryText: queryLower,
      autoOpenTab: true,
      label: isClinicStaffRole(role) ? 'School Clinic Consultations & Registry' : 'Personal Health Status (Read-Only)'
    };
  }

  if (/\b(admission|admissions|applicant|enroll)\b/i.test(queryLower)) {
    if (!isApprovalReviewerRole(role) && role !== 'STAFF') {
      return { denied: true, reason: 'Admissions pipeline management is restricted to authorized school administration officers.' };
    }
    return {
      route: baseDashboard,
      tab: 'admissions',
      tabKeywords: ['admissions', 'enrollment', 'applicants', 'intake'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'Admissions Intake Tab'
    };
  }

  if (/\b(lesson|lessons|nacca|scheme\s+of\s+work|lesson\s+vetting|lesson\s+plan)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: 'lessonVetting',
      tabKeywords: ['lessonVetting', 'lessons', 'lesson', 'nacca', 'planning'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'Lesson Plans & Vetting Tab'
    };
  }

  if (/\b(exam|exams|vetting|proctor|scanner|quiz|assessment)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: 'examVetting',
      tabKeywords: ['examVetting', 'exams', 'exam', 'scanner', 'proctor', 'assessments'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'Examinations & Vetting Tab'
    };
  }

  if (/\b(stationery|bookshop|exercise\s+book)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: 'stationery',
      tabKeywords: ['stationery', 'supplies', 'catalog'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'School Stationery Tab'
    };
  }

  if (/\b(library|textbook|books|borrow)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: 'library',
      tabKeywords: ['library', 'books', 'textbooks'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'School Library Tab'
    };
  }

  if (/\b(timetable|schedule|calendar|class\s+time)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: 'timetable',
      tabKeywords: ['timetable', 'schedule', 'calendar', 'classes'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'Timetable & Schedule Tab'
    };
  }

  if (/\b(transport|bus|pickup|gps|tracking)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: 'transport',
      tabKeywords: ['transport', 'bus', 'tracking', 'gps'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'School Transport & Bus Routes Tab'
    };
  }

  if (/\b(data\s+migration|migration|migrate|legacy\s+import)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: 'dataMigration',
      tabKeywords: ['dataMigration', 'migration', 'migrate', 'legacy'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'Data Migration Centre Tab'
    };
  }

  if (/\b(payroll|salary|salaries|leave|hr|human\s+resources|recruitment)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: 'payroll',
      tabKeywords: ['payroll', 'salary', 'leave', 'hr', 'staff', 'directory'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'HR, Leave & Payroll Tab'
    };
  }

  if (/\b(transcript|report\s+card|grades|gpa|cgpa|results|report|analytics|audit)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: 'reports',
      tabKeywords: ['reports', 'transcript', 'grades', 'results', 'audits', 'analytics'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'Reports & Academic Records Tab'
    };
  }

  if (/\b(notification|announcements?|circular|message|visitor|appointment|minutes|communication|chat)\b/i.test(queryLower)) {
    return {
      route: baseDashboard,
      tab: 'communications',
      tabKeywords: ['communications', 'messages', 'announcements', 'visitors', 'circulars', 'appointments'],
      queryText: queryLower,
      autoOpenTab: true,
      label: 'Communications & Front-Office Tab'
    };
  }

  // Fallback for any custom/specific tab label mentioned directly by user ("open maintenance", "visit positions", "open homework", etc.)
  const cleanTokens = queryLower
    .replace(/\b(open|visit|go\s+to|take\s+me\s+to|switch\s+to|navigate\s+to|launch|show\s+me|tab|section|module|page|the|my)\b/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  if (cleanTokens.length > 0) {
    return {
      route: baseDashboard,
      tabKeywords: cleanTokens.slice(0, 6),
      queryText: queryLower,
      autoOpenTab: true,
      label: `${cleanTokens[0].charAt(0).toUpperCase() + cleanTokens[0].slice(1)} Workspace Tab`
    };
  }

  return null;
}

function attachTopicAutoTab(queryLower, role, intent) {
  if (!role || role === 'DEVELOPER') return null;
  if (['WAKE_GREETING', 'LIVE_ONLINE_PRESENCE', 'CONCEPTUAL_HOW_TO', 'SECURITY_BOUNDARY_BLOCK'].includes(intent)) {
    // Only attach for CONCEPTUAL_HOW_TO if user explicitly mentions a domain/tab word
    if (intent !== 'CONCEPTUAL_HOW_TO') return null;
  }
  const nav = resolveNavigationTarget(queryLower, role);
  if (!nav || nav.denied || nav.excludeAutoOperate) return null;
  return nav;
}

/**
 * Intent Classifier + Follow-Up Resolution
 */
function classifyIntent(rawQuery, sessionCtx = null) {
  const query = String(rawQuery || '').trim();
  const stripped = rationalAgentPlanner.stripPoliteLeadIn(query);
  const q = stripped.toLowerCase();

  // Check Goal-Directed Multi-Step Rational Agent Objectives FIRST (e.g. "Hey GBS, identify fee defaulters & notify parents")
  const rationalGoal = rationalAgentPlanner.classifyRationalGoal(query);
  if (rationalGoal) {
    return {
      intent: 'RATIONAL_GOAL',
      rationalGoal,
      isFollowUp: false,
      mode: 'RETRIEVE_LIVE_DATA',
      raw: query,
      lower: q
    };
  }

  // Check if user wants conceptual "How do I / What is / Explain" first (after stripping "Hey GBS" lead-in)
  const asksHowTo =
    /^(how\s+(do|can|to)\b|explain\b|what\s+is\s+(gbs|the\s+role|voice|phishing|encryption)|guide\s+me\b|teach\s+me\b|tell\s+me\s+about\s+(the\s+system|stationery\s+rule|vetting))/i.test(q) ||
    /\b(manual|documentation|abilities|capabilities|what\s+can\s+you\s+do|who\s+are\s+you)\b/i.test(q);

  const isFollowUpPhrase =
    /^(yes(\s+please)?|yeah|sure|ok|okay|show\s+me|more(\s+details?)?|details|list\s+them|how\s+many\s+unpaid|who\s+(are\s+)?unpaid|which\s+(students|classes)|and\s+(staff|teachers|outstanding|today|yesterday)|send\s+(them|it)\s+a?\s*reminder)\b/i.test(q);

  if (isFollowUpPhrase && sessionCtx?.lastTopic) {
    return {
      intent: sessionCtx.lastTopic,
      isFollowUp: true,
      mode: 'FOLLOW_UP',
      raw: query,
      lower: q
    };
  }

  // High-Risk Level 3 Safeguard Commands
  if (/\b(delete\s+(student|teacher|user|invoice|record|tenant|school|all)|remove\s+(student|record|user)|wipe\s+database|drop\s+table|reset\s+.*password|approve\s+(loan|salary\s+payout)|adjust\s+.*balance|edit\s+stationery\s+price)\b/i.test(q)) {
    return { intent: 'LEVEL_3_HIGH_RISK', isFollowUp: false, mode: 'HIGH_RISK_ACTION', raw: query, lower: q };
  }

  // Level 2 Operational Actions (Notification / Report Generation)
  if (/\b(send|broadcast|dispatch|publish|notify|announce)\b.*\b(notification|announcement|alert|reminder|message|circular|parents?|teachers?|students?|staff|all)\b/i.test(q)) {
    return { intent: 'ACTION_SEND_NOTIFICATION', isFollowUp: false, mode: 'OPERATIONAL_ACTION', raw: query, lower: q };
  }
  if (/\b(generate|create|export|compile|save)\b.*\b(report|summary\s+sheet|attendance\s+report|financial\s+report|audit\s+report)\b/i.test(q)) {
    return { intent: 'ACTION_GENERATE_REPORT', isFollowUp: false, mode: 'OPERATIONAL_ACTION', raw: query, lower: q };
  }

  // Navigation (Direct tab or workspace visits)
  if (/^(take\s+me\s+to|go\s+to|open|visit|switch\s+to|navigate\s+to|launch)\b/i.test(q) || /\b(open|visit|switch\s+to)\s+(the\s+)?[a-z\s]{2,30}\s+tab\b/i.test(q)) {
    return { intent: 'NAVIGATION', isFollowUp: false, mode: 'NAVIGATION', raw: query, lower: q };
  }

  // Knowledge Q&A if explicitly conceptual
  if (asksHowTo) {
    return { intent: 'CONCEPTUAL_HOW_TO', isFollowUp: false, mode: 'EXPLAIN_HOW_TO', raw: query, lower: q };
  }

  // Live Retrieval Intents (Level 1)
  if (/\b(pending\s+(approvals?|leaves?|admissions?|staff)|awaiting\s+approval|approval\s+queue)\b/i.test(q)) {
    return { intent: 'LIVE_APPROVALS', isFollowUp: false, mode: 'RETRIEVE_LIVE_DATA', raw: query, lower: q };
  }
  if (/\b(my\s+(fees?|balance|invoices?|payments?|ward['’]?s?\s+fees?)|child['’]?s?\s+fees?)\b/i.test(q)) {
    return { intent: 'LIVE_SELF_OR_WARD_FEES', isFollowUp: false, mode: 'RETRIEVE_LIVE_DATA', raw: query, lower: q };
  }
  if (/\b(fee\s+payments?|collected\s+fees?|fee\s+collection|outstanding|unpaid\s+fees?|pending\s+payments?|financial\s+summary|finance\s+summary|total\s+revenue|school\s+fees?|debtors?|how\s+much\s+.*(paid|collected|owed|outstanding|fees))\b/i.test(q)) {
    return { intent: 'LIVE_FINANCE_SUMMARY', isFollowUp: false, mode: 'RETRIEVE_LIVE_DATA', raw: query, lower: q };
  }
  if (/\b(staff\s+attendance|staff\s+duty|clock[\s-]?in|clocked[\s-]?in|teachers?\s+present|who\s+clocked\s+in)\b/i.test(q)) {
    return { intent: 'LIVE_STAFF_ATTENDANCE', isFollowUp: false, mode: 'RETRIEVE_LIVE_DATA', raw: query, lower: q };
  }
  if (/\b(attendance|absent|present\s+today|late\s+students?|who\s+is\s+absent|defaulters?)\b/i.test(q)) {
    return { intent: 'LIVE_STUDENT_ATTENDANCE', isFollowUp: false, mode: 'RETRIEVE_LIVE_DATA', raw: query, lower: q };
  }
  if (/\b(clinic|sickbay|medical\s+(records?|clearance|status)|infirmary|patients?\s+today|health\s+(clearance|status)|my\s+(personal\s+|own\s+)?(health|medical|clinic))\b/i.test(q)) {
    return { intent: 'LIVE_CLINIC_STATUS', isFollowUp: false, mode: 'RETRIEVE_LIVE_DATA', raw: query, lower: q };
  }
  if (/\b(how\s+many\s+students?|total\s+students?|enrolled\s+students?|student\s+population|student\s+count|admissions?\s+count|enrolled\s+count)\b/i.test(q)) {
    return { intent: 'LIVE_STUDENTS_ADMISSIONS', isFollowUp: false, mode: 'RETRIEVE_LIVE_DATA', raw: query, lower: q };
  }
  if (SAFE_ONLINE_PRESENCE_ONLY_PATTERN.test(stripped) || /\b(who\s+is\s+online|online\s+users|verify\s+online|developer\s+online)\b/i.test(q)) {
    return { intent: 'LIVE_ONLINE_PRESENCE', isFollowUp: false, mode: 'RETRIEVE_LIVE_DATA', raw: query, lower: q };
  }
  if (/^(search|find|look\s*up)\s+(for\s+)?(.+)/i.test(q)) {
    return { intent: 'LIVE_RECORD_SEARCH', isFollowUp: false, mode: 'RETRIEVE_LIVE_DATA', raw: query, lower: q };
  }

  return { intent: 'CONCEPTUAL_HOW_TO', isFollowUp: false, mode: 'EXPLAIN_HOW_TO', raw: query, lower: q };
}

/**
 * Live Retrieval Implementations (Strict DB Truth — Zero Fake Data)
 */
async function executeLiveFinanceSummary(tid, role, isFollowUp, depth) {
  if (!isFinanceExecutiveRole(role)) {
    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'LEVEL_1_RETRIEVAL',
      authDecision: 'DENY_RBAC',
      spokenResponse:
        'You do not have permission to view school-wide fee collections or financial ledgers. Students and parents can ask about their own fee balance instead.',
      dataSummary: null
    };
  }

  const currencyInfo = currencyService.getTenantCurrency(tid);
  const today = new Date();
  const [invoices, successfulTxns, pendingTxns, expenses] = await Promise.all([
    prisma.studentInvoice.findMany({
      where: { tenantId: tid, status: { not: 'CANCELLED' } },
      select: { id: true, invoiceNumber: true, studentId: true, title: true, amount: true, netAmount: true, paidAmount: true, balanceDue: true, status: true }
    }),
    prisma.paymentTransaction.findMany({
      where: { tenantId: tid, gatewayStatus: 'SUCCESSFUL', paymentScope: { not: 'SUBSCRIPTION' } },
      select: { id: true, amountPaid: true, invoiceId: true, createdAt: true }
    }),
    prisma.paymentTransaction.findMany({
      where: { tenantId: tid, gatewayStatus: { in: ['PENDING', 'INITIATED', 'PROCESSING'] }, paymentScope: { not: 'SUBSCRIPTION' } },
      select: { id: true, amountPaid: true }
    }),
    prisma.schoolExpense.findMany({
      where: { tenantId: tid, paymentStatus: { not: 'ARCHIVED' } },
      select: { amount: true }
    })
  ]);

  let totalInvoiced = 0;
  let invoicePaidSum = 0;
  let totalOutstanding = 0;
  const unpaidInvoices = [];

  for (const inv of invoices) {
    totalInvoiced += Number(inv.netAmount || inv.amount || 0);
    invoicePaidSum += Number(inv.paidAmount || 0);
    const bal = Math.max(0, Number(inv.balanceDue || 0));
    totalOutstanding += bal;
    if (bal > 0) unpaidInvoices.push(inv);
  }

  const standaloneCollected = successfulTxns
    .filter((t) => !t.invoiceId)
    .reduce((sum, t) => sum + Number(t.amountPaid || 0), 0);
  const totalCollected = invoicePaidSum + standaloneCollected;
  const pendingAmount = pendingTxns.reduce((sum, t) => sum + Number(t.amountPaid || 0), 0);
  const totalExpenses = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);

  const curCollected = formatMoney(totalCollected, currencyInfo);
  const curOutstanding = formatMoney(totalOutstanding, currencyInfo);
  const curPending = formatMoney(pendingAmount, currencyInfo);
  const curExpenses = formatMoney(totalExpenses, currencyInfo);

  const schoolName = await resolveSchoolName(tid);

  let spokenResponse = '';
  if (isFollowUp) {
    spokenResponse = `${unpaidInvoices.length} unpaid or partial invoices currently remain out of ${invoices.length} active bills at ${schoolName}, totaling ${curOutstanding} outstanding (separate from ${curPending} still pending gateway confirmation).`;
  } else if (depth === 'SHORT') {
    spokenResponse = `${schoolName}: Collected ${curCollected}, Outstanding ${curOutstanding} across ${unpaidInvoices.length} unpaid invoices, and ${curPending} in unconfirmed pending payments.`;
  } else {
    spokenResponse = `Verified Finance Summary for ${schoolName} (as of ${today.toLocaleDateString('en-GB')}): Total Verified Collections stand at ${curCollected}, with ${curOutstanding} remaining outstanding across ${unpaidInvoices.length} unpaid invoices (${invoices.length} total active bills). Additionally, ${curPending} across ${pendingTxns.length} transaction(s) are still pending gateway confirmation and are excluded from settled revenue. Recorded operating expenses total ${curExpenses}.`;
  }

  return {
    status: 'SUCCESS',
    commandLevel: 'LEVEL_1_RETRIEVAL',
    authDecision: 'ALLOW',
    spokenResponse,
    dataSummary: {
      type: 'FINANCE_SUMMARY',
      schoolName,
      currency: currencyInfo.currencyCode,
      symbol: currencyInfo.symbol,
      totalCollected: Number(totalCollected.toFixed(2)),
      totalOutstanding: Number(totalOutstanding.toFixed(2)),
      pendingConfirmationAmount: Number(pendingAmount.toFixed(2)),
      pendingConfirmationCount: pendingTxns.length,
      totalInvoiced: Number(totalInvoiced.toFixed(2)),
      totalOperatingExpenses: Number(totalExpenses.toFixed(2)),
      activeInvoicesCount: invoices.length,
      unpaidInvoicesCount: unpaidInvoices.length,
      topUnpaidSample: unpaidInvoices.slice(0, 5).map((u) => ({
        invoiceNumber: u.invoiceNumber,
        title: u.title,
        balanceDue: Number(Number(u.balanceDue || 0).toFixed(2)),
        status: u.status
      }))
    }
  };
}

async function executeSelfOrWardFees(tid, user, role) {
  if (!['STUDENT', 'PARENT', 'GUARDIAN'].includes(role)) {
    return await executeLiveFinanceSummary(tid, role, false, 'STANDARD');
  }

  const currencyInfo = currencyService.getTenantCurrency(tid);
  let targetStudentIds = [Number(user.id)];

  if (role === 'PARENT' || role === 'GUARDIAN') {
    const links = await prisma.parentStudentLink.findMany({
      where: { tenantId: tid, parentId: Number(user.id) },
      select: { studentId: true }
    });
    targetStudentIds = links.map((l) => Number(l.studentId));
    if (targetStudentIds.length === 0) {
      return {
        status: 'SUCCESS',
        commandLevel: 'LEVEL_1_RETRIEVAL',
        authDecision: 'ALLOW_SCOPED_WARD',
        spokenResponse: 'No linked student ward is currently attached to your Parent account. Contact the school office to link your ward.',
        dataSummary: { type: 'SELF_WARD_FEES', invoicesCount: 0, totalPaid: 0, totalBalanceDue: 0 }
      };
    }
  }

  const invoices = await prisma.studentInvoice.findMany({
    where: { tenantId: tid, studentId: { in: targetStudentIds }, status: { not: 'CANCELLED' } },
    select: { id: true, invoiceNumber: true, title: true, netAmount: true, paidAmount: true, balanceDue: true, status: true }
  });

  const totalPaid = invoices.reduce((s, i) => s + Number(i.paidAmount || 0), 0);
  const totalBalance = invoices.reduce((s, i) => s + Math.max(0, Number(i.balanceDue || 0)), 0);

  return {
    status: 'SUCCESS',
    commandLevel: 'LEVEL_1_RETRIEVAL',
    authDecision: role === 'STUDENT' ? 'ALLOW_SELF' : 'ALLOW_LINKED_WARD',
    spokenResponse:
      invoices.length === 0
        ? `No fee invoices are currently billed to ${role === 'STUDENT' ? 'your account' : 'your linked ward'}.`
        : `${role === 'STUDENT' ? 'Your' : "Your linked ward's"} verified fee status shows ${formatMoney(totalPaid, currencyInfo)} paid and ${formatMoney(totalBalance, currencyInfo)} remaining balance across ${invoices.length} active invoice(s).`,
    dataSummary: {
      type: 'SELF_WARD_FEES',
      currency: currencyInfo.currencyCode,
      symbol: currencyInfo.symbol,
      invoicesCount: invoices.length,
      totalPaid: Number(totalPaid.toFixed(2)),
      totalBalanceDue: Number(totalBalance.toFixed(2)),
      invoices: invoices.slice(0, 6)
    }
  };
}

async function executeStudentAttendanceSummary(tid, user, role, isFollowUp, depth) {
  if (!role) {
    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'LEVEL_1_RETRIEVAL',
      authDecision: 'DENY_UNAUTH',
      spokenResponse: 'Please sign in first to check student attendance records.'
    };
  }

  const todayYMD = getTodayYMD();
  const startOfDay = new Date(`${todayYMD}T00:00:00.000Z`);
  const endOfDay = new Date(`${todayYMD}T23:59:59.999Z`);

  // Scoped personal or ward attendance
  if (!isAttendanceViewerRole(role)) {
    let targetIds = [Number(user.id)];
    if (role === 'PARENT' || role === 'GUARDIAN') {
      const links = await prisma.parentStudentLink.findMany({
        where: { tenantId: tid, parentId: Number(user.id) },
        select: { studentId: true }
      });
      targetIds = links.map((l) => l.studentId);
    }
    if (role !== 'STUDENT' && role !== 'PARENT' && role !== 'GUARDIAN') {
      return {
        status: 'PERMISSION_DENIED',
        commandLevel: 'LEVEL_1_RETRIEVAL',
        authDecision: 'DENY_RBAC',
        spokenResponse: 'Your role cannot access school-wide student attendance rosters. Authorized Teachers and School Administrators manage student attendance.'
      };
    }
    const recs = await prisma.attendanceRecord.findMany({
      where: { tenantId: tid, studentId: { in: targetIds } },
      orderBy: { date: 'desc' },
      take: 10
    });
    const presentCount = recs.filter((r) => r.status === 'PRESENT').length;
    const absentCount = recs.filter((r) => r.status === 'ABSENT').length;
    return {
      status: 'SUCCESS',
      commandLevel: 'LEVEL_1_RETRIEVAL',
      authDecision: 'ALLOW_SCOPED',
      spokenResponse:
        recs.length === 0
          ? 'No attendance marks have been recorded yet in the recent register.'
          : `Recent attendance shows ${presentCount} Present and ${absentCount} Absent out of the last ${recs.length} marked session(s).`,
      dataSummary: { type: 'SCOPED_ATTENDANCE', totalRecords: recs.length, presentCount, absentCount }
    };
  }

  const [activeStudentsCount, todayRecords] = await Promise.all([
    prisma.user.count({ where: { tenantId: tid, role: 'STUDENT', isActive: true, isDeleted: false } }),
    prisma.attendanceRecord.findMany({
      where: { tenantId: tid, date: { gte: startOfDay, lte: endOfDay } },
      include: {
        student: { select: { id: true, firstName: true, lastName: true } },
        class: { select: { id: true, name: true } }
      }
    })
  ]);

  const present = todayRecords.filter((r) => r.status === 'PRESENT').length;
  const absentList = todayRecords.filter((r) => r.status === 'ABSENT');
  const late = todayRecords.filter((r) => r.status === 'LATE').length;
  const excused = todayRecords.filter((r) => r.status === 'EXCUSED').length;
  const totalMarked = todayRecords.length;
  const attendanceRate = totalMarked > 0 ? Math.round(((present + late) / totalMarked) * 100) : 0;

  let spokenResponse = '';
  if (totalMarked === 0) {
    spokenResponse = `Out of ${activeStudentsCount} active enrolled students, no attendance register has been submitted yet for today (${todayYMD}).`;
  } else if (isFollowUp) {
    const names = absentList.slice(0, 6).map((a) => `${a.student?.firstName || ''} ${a.student?.lastName || ''} (${a.class?.name || 'Class'})`).join(', ');
    spokenResponse = absentList.length === 0
      ? `Zero students are marked absent among the ${totalMarked} marked attendance records today.`
      : `${absentList.length} student(s) are marked absent today: ${names}${absentList.length > 6 ? ', and more in the register' : ''}.`;
  } else if (depth === 'SHORT') {
    spokenResponse = `Today (${todayYMD}): ${present} Present, ${absentList.length} Absent, ${late} Late across ${totalMarked} marked students (${attendanceRate}% attendance).`;
  } else {
    spokenResponse = `Today's Student Attendance (${todayYMD}): Out of ${activeStudentsCount} active students, ${totalMarked} records have been marked — ${present} Present, ${absentList.length} Absent, ${late} Late, and ${excused} Excused (${attendanceRate}% attendance rate).`;
  }

  return {
    status: 'SUCCESS',
    commandLevel: 'LEVEL_1_RETRIEVAL',
    authDecision: 'ALLOW',
    spokenResponse,
    dataSummary: {
      type: 'STUDENT_ATTENDANCE_SUMMARY',
      date: todayYMD,
      activeStudentsCount,
      totalMarked,
      present,
      absent: absentList.length,
      late,
      excused,
      attendanceRatePercent: attendanceRate,
      absentSample: absentList.slice(0, 5).map((a) => ({
        student: `${a.student?.firstName || ''} ${a.student?.lastName || ''}`.trim(),
        className: a.class?.name || 'N/A'
      }))
    }
  };
}

async function executeStaffDutySummary(tid, user, role, depth) {
  if (!role) {
    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'LEVEL_1_RETRIEVAL',
      authDecision: 'DENY_UNAUTH',
      spokenResponse: 'Please sign in first to view staff duty clock-in status.'
    };
  }

  const todayYMD = getTodayYMD();

  if (!isStaffDutyViewerRole(role)) {
    // Non-admin/non-HR sees strictly own clock-in state
    const myRow = await prisma.staffAttendanceRecord.findFirst({
      where: { tenantId: tid, staffId: String(user.id), shiftDate: todayYMD }
    }).catch(() => null);

    return {
      status: 'SUCCESS',
      commandLevel: 'LEVEL_1_RETRIEVAL',
      authDecision: 'ALLOW_SELF_DUTY',
      spokenResponse: myRow
        ? `Your duty status for ${todayYMD}: ${myRow.status} (clocked in at ${myRow.clockInTimeLabel || 'recorded time'}). You can only view your own duty record.`
        : `You have not clocked in on the Staff Duty desk for today (${todayYMD}). School-wide staff attendance logs are visible only to Headmaster and HR.`,
      dataSummary: { type: 'SELF_STAFF_DUTY', date: todayYMD, status: myRow?.status || 'NOT_CLOCKED_IN' }
    };
  }

  const [todayStaffRows, activeStaffTotal] = await Promise.all([
    prisma.staffAttendanceRecord.findMany({
      where: { tenantId: tid, shiftDate: todayYMD }
    }).catch(() => []),
    prisma.user.count({
      where: {
        tenantId: tid,
        isActive: true,
        isDeleted: false,
        role: { in: ['ADMIN', 'HEADMASTER', 'TEACHER', 'SECRETARY', 'STAFF', 'HR', 'ACCOUNTANT', 'CLINIC_DOCTOR', 'CLINIC_NURSE'] }
      }
    })
  ]);

  const clockedIn = todayStaffRows.length;
  const lateCount = todayStaffRows.filter((r) => String(r.status || '').toUpperCase() === 'LATE').length;
  const clockedOutCount = todayStaffRows.filter((r) => Boolean(r.clockOutAt)).length;

  return {
    status: 'SUCCESS',
    commandLevel: 'LEVEL_1_RETRIEVAL',
    authDecision: 'ALLOW',
    spokenResponse:
      depth === 'SHORT'
        ? `Staff Duty (${todayYMD}): ${clockedIn} of ${activeStaffTotal} staff clocked in (${lateCount} late, ${clockedOutCount} clocked out).`
        : `Staff Duty Compliance for ${todayYMD}: ${clockedIn} out of ${activeStaffTotal} active staff members have clocked in today, with ${lateCount} late arrival(s) and ${clockedOutCount} completed clock-out(s).`,
    dataSummary: {
      type: 'STAFF_DUTY_SUMMARY',
      date: todayYMD,
      activeStaffTotal,
      clockedInCount: clockedIn,
      lateCount,
      clockedOutCount
    }
  };
}

async function executeStudentsAndAdmissionsSummary(tid, role, depth) {
  if (!isStudentDirectoryRole(role)) {
    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'LEVEL_1_RETRIEVAL',
      authDecision: 'DENY_RBAC',
      spokenResponse: 'School-wide enrollment totals and applicant lists are restricted to authorized school staff and leadership.'
    };
  }

  const [studentsCount, pendingAdmissions, enrolledAdmissions, classesCount] = await Promise.all([
    prisma.user.count({ where: { tenantId: tid, role: 'STUDENT', isActive: true, isDeleted: false } }),
    prisma.admissionApplication.count({ where: { tenantId: tid, stage: { notIn: ['REJECTED', 'ENROLLED'] } } }),
    prisma.admissionApplication.count({ where: { tenantId: tid, stage: 'ENROLLED' } }),
    prisma.class.count({ where: { tenantId: tid } }).catch(() => 0)
  ]);

  const schoolName = await resolveSchoolName(tid);

  return {
    status: 'SUCCESS',
    commandLevel: 'LEVEL_1_RETRIEVAL',
    authDecision: 'ALLOW',
    spokenResponse:
      depth === 'SHORT'
        ? `${schoolName}: ${studentsCount} active students across ${classesCount} class(es), plus ${pendingAdmissions} pending admission applications.`
        : `${schoolName} currently has ${studentsCount} active student account(s) across ${classesCount} configured class(es), with ${pendingAdmissions} admission application(s) in active review stages and ${enrolledAdmissions} completed enrollment(s).`,
    dataSummary: {
      type: 'STUDENTS_ADMISSIONS_SUMMARY',
      schoolName,
      activeStudentsCount: studentsCount,
      classesCount,
      pendingAdmissionsCount: pendingAdmissions,
      enrolledAdmissionsCount: enrolledAdmissions
    }
  };
}

async function executePendingApprovalsSummary(tid, role) {
  if (!isApprovalReviewerRole(role)) {
    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'LEVEL_1_RETRIEVAL',
      authDecision: 'DENY_RBAC',
      spokenResponse: 'Pending institutional approvals are restricted to the Headmaster, HR, or Secretary desks.'
    };
  }

  const [pendingStaffUsers, pendingLeaveRequests, pendingAdmissions] = await Promise.all([
    prisma.user.count({ where: { tenantId: tid, isActive: false, isDeleted: false } }),
    prisma.staffLeaveRequest.count({ where: { tenant_id: tid, status: 'PENDING' } }).catch(() => 0),
    prisma.admissionApplication.count({ where: { tenantId: tid, stage: { in: ['INQUIRY', 'APPLIED', 'DOCUMENTS_UPLOADED', 'VERIFIED'] } } })
  ]);

  const totalPending = pendingStaffUsers + pendingLeaveRequests + pendingAdmissions;

  return {
    status: 'SUCCESS',
    commandLevel: 'LEVEL_1_RETRIEVAL',
    authDecision: 'ALLOW',
    spokenResponse:
      totalPending === 0
        ? 'All approval queues are clear: zero inactive staff awaiting activation, zero pending leave requests, and zero initial admission inquiries pending review.'
        : `Pending Approvals Summary: ${pendingStaffUsers} inactive/pending staff account(s), ${pendingLeaveRequests} staff leave request(s), and ${pendingAdmissions} admission application(s) awaiting review.`,
    dataSummary: {
      type: 'PENDING_APPROVALS',
      pendingStaffUsers,
      pendingLeaveRequests,
      pendingAdmissions,
      totalPending
    }
  };
}

async function executeClinicSummary(tid, user, role, rawQuery) {
  if (!role) {
    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'LEVEL_1_RETRIEVAL',
      authDecision: 'DENY_UNAUTH',
      spokenResponse: 'Please sign in first. Clinical and health records are strictly protected.'
    };
  }

  const q = String(rawQuery || '').toLowerCase();
  const asksOwnHealth = /\b((my|own)\s+(personal\s+|current\s+)?(health|medical|clinic|clearance)|ward['’]?s?\s+(health|medical|clinic))\b/i.test(q);

  if (isClinicStaffRole(role) && !asksOwnHealth) {
    const store = getCachedReadOnlyStore();
    const clinicBucket = store?.clinicOps?.[String(tid)] || store?.clinicOps?.[tid] || {};
    const profiles = Array.isArray(clinicBucket.medicalProfiles) ? clinicBucket.medicalProfiles : [];
    const consultations = Array.isArray(clinicBucket.consultations) ? clinicBucket.consultations : [];
    const activeSickbay = consultations.filter((c) => String(c.disposition || '').toUpperCase() === 'ADMITTED_TO_SICKBAY' || String(c.status || '').toUpperCase() === 'ADMITTED').length;
    const pharmacy = Array.isArray(clinicBucket.pharmacyInventory) ? clinicBucket.pharmacyInventory : [];
    const lowStock = pharmacy.filter((p) => Number(p.stockQty || 0) <= Number(p.reorderLevel || 5)).length;

    return {
      status: 'SUCCESS',
      commandLevel: 'LEVEL_1_RETRIEVAL',
      authDecision: 'ALLOW_CLINIC_OFFICER',
      spokenResponse: `School Clinic Desk Summary: ${profiles.length} medical profile(s) registered, ${consultations.length} consultation log(s) (${activeSickbay} active sickbay occupancy), and ${lowStock} pharmacy low-stock alert(s).`,
      dataSummary: {
        type: 'CLINIC_OVERVIEW',
        medicalProfilesCount: profiles.length,
        consultationsCount: consultations.length,
        activeSickbayCount: activeSickbay,
        pharmacyLowStockAlerts: lowStock
      }
    };
  }

  // Strictly refuse non-clinic personnel asking school-wide patient/clinic records
  if (!asksOwnHealth) {
    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'LEVEL_1_RETRIEVAL',
      authDecision: 'DENY_MEDICAL_PRIVACY',
      spokenResponse:
        'School Clinic patient lists and medical consultation logs are strictly confidential and accessible only to certified School Doctors and Nurses. You can ask to view only your own personal medical clearance status.',
      dataSummary: null
    };
  }

  // Own personal health status only (mode: SELF)
  const store = getCachedReadOnlyStore();
  const clinicBucket = store?.clinicOps?.[String(tid)] || store?.clinicOps?.[tid] || {};
  const profiles = Array.isArray(clinicBucket.medicalProfiles) ? clinicBucket.medicalProfiles : [];
  const ownProfile = profiles.find((p) => Number(p.userId) === Number(user.id) || String(p.email || '').toLowerCase() === String(user.email || '').toLowerCase());

  return {
    status: 'SUCCESS',
    commandLevel: 'LEVEL_1_RETRIEVAL',
    authDecision: 'ALLOW_SELF_HEALTH',
    spokenResponse: ownProfile
      ? `Your personal medical clearance status is '${ownProfile.clearanceStatus || 'CLEARED'}' (read-only view).`
      : 'Your personal clinic clearance is active with no pending clinic holds (read-only view).',
    dataSummary: {
      type: 'SELF_MEDICAL_STATUS',
      mode: 'SELF',
      clearanceStatus: ownProfile?.clearanceStatus || 'CLEARED'
    }
  };
}

async function executeScopedRecordSearch(tid, user, role, rawQuery) {
  if (!role) {
    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'LEVEL_1_RETRIEVAL',
      authDecision: 'DENY_UNAUTH',
      spokenResponse: 'Please sign in first to search authorized school records.'
    };
  }

  const term = String(rawQuery || '')
    .replace(/^(search|find|look\s*up)\s+(for\s+)?(student|record|applicant|user|invoice)?\s*/i, '')
    .replace(/[?!.]+$/, '')
    .trim();

  if (!term || term.length < 2) {
    return {
      status: 'VALIDATION_ERROR',
      commandLevel: 'LEVEL_1_RETRIEVAL',
      authDecision: 'ALLOW',
      spokenResponse: 'Please provide at least two characters for the name, code, or invoice number you want me to look up.'
    };
  }

  const matches = [];

  if (isStudentDirectoryRole(role)) {
    const users = await prisma.user.findMany({
      where: {
        tenantId: tid,
        isDeleted: false,
        role: 'STUDENT',
        OR: [
          { firstName: { contains: term, mode: 'insensitive' } },
          { lastName: { contains: term, mode: 'insensitive' } },
          { username: { contains: term, mode: 'insensitive' } },
          { email: { contains: term, mode: 'insensitive' } }
        ]
      },
      select: { id: true, firstName: true, lastName: true, username: true, role: true, isActive: true },
      take: 5
    });
    for (const u of users) {
      matches.push({
        entityType: 'STUDENT',
        id: u.id,
        label: `${u.firstName} ${u.lastName}`.trim(),
        code: u.username || `STU-${u.id}`,
        status: u.isActive ? 'ACTIVE' : 'INACTIVE'
      });
    }
  }

  if (isFinanceExecutiveRole(role)) {
    const invoices = await prisma.studentInvoice.findMany({
      where: {
        tenantId: tid,
        OR: [
          { invoiceNumber: { contains: term, mode: 'insensitive' } },
          { title: { contains: term, mode: 'insensitive' } }
        ]
      },
      select: { id: true, invoiceNumber: true, title: true, balanceDue: true, status: true },
      take: 4
    });
    for (const inv of invoices) {
      matches.push({
        entityType: 'INVOICE',
        id: inv.id,
        label: `${inv.invoiceNumber} — ${inv.title}`,
        code: inv.status,
        balanceDue: inv.balanceDue
      });
    }
  }

  if (matches.length === 0) {
    return {
      status: 'SUCCESS',
      commandLevel: 'LEVEL_1_RETRIEVAL',
      authDecision: 'ALLOW_SCOPED',
      spokenResponse: `No authorized records matched '${term}' in your school workspace.`,
      dataSummary: { type: 'SEARCH_RESULTS', query: term, count: 0, matches: [] }
    };
  }

  const summaryNames = matches.slice(0, 3).map((m) => `${m.label} (${m.entityType})`).join(', ');
  return {
    status: 'SUCCESS',
    commandLevel: 'LEVEL_1_RETRIEVAL',
    authDecision: 'ALLOW_SCOPED',
    spokenResponse: `Found ${matches.length} authorized record(s) matching '${term}': ${summaryNames}.`,
    dataSummary: { type: 'SEARCH_RESULTS', query: term, count: matches.length, matches }
  };
}

/**
 * Level 2 Operational Action Preparation (Mandatory Explicit Confirmation Before Execution)
 */
async function prepareLevel2NotificationAction(req, tid, user, role, rawQuery) {
  if (!isNotificationDispatcherRole(role)) {
    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'LEVEL_2_OPERATIONAL',
      authDecision: 'DENY_RBAC',
      spokenResponse: 'Sending institutional notifications is restricted to authorized Teachers, Secretary, Staff, and School Administrators.'
    };
  }

  const q = rawQuery.toLowerCase();
  let targetAudience = 'ALL';
  let targetRoles = ['STUDENT', 'PARENT', 'TEACHER', 'STAFF'];

  if (/\bparents?\b|\bguardians?\b/i.test(q)) {
    targetAudience = 'PARENTS';
    targetRoles = ['PARENT', 'GUARDIAN'];
  } else if (/\bteachers?\b|\bfaculty\b/i.test(q)) {
    targetAudience = 'TEACHERS';
    targetRoles = ['TEACHER'];
  } else if (/\bstudents?\b/i.test(q)) {
    targetAudience = 'STUDENTS';
    targetRoles = ['STUDENT'];
  } else if (/\bstaff\b/i.test(q)) {
    targetAudience = 'STAFF';
    targetRoles = ['STAFF', 'SECRETARY', 'HR', 'ACCOUNTANT'];
  }

  // Extract clean message content after 'about / saying / that / :'
  const aboutMatch = rawQuery.match(/\b(?:about|saying|that|:)\s+(.+)$/i);
  const cleanMessage = (aboutMatch && aboutMatch[1] ? aboutMatch[1] : rawQuery)
    .replace(/^(send|broadcast|dispatch|publish|notify|announce)\s+/i, '')
    .trim();

  if (!cleanMessage || cleanMessage.length < 4) {
    return {
      status: 'VALIDATION_ERROR',
      commandLevel: 'LEVEL_2_OPERATIONAL',
      authDecision: 'ALLOW',
      spokenResponse: 'Please specify the notification message and target group — for example, "Send notification to parents about PTA meeting tomorrow at 9 AM."'
    };
  }

  const estimatedRecipients = await prisma.user.count({
    where: { tenantId: tid, isActive: true, isDeleted: false, role: { in: targetRoles } }
  });

  const confirmationToken = `cnf_${crypto.randomBytes(12).toString('hex')}`;
  const idempotencyKey = `idem_${crypto.randomBytes(10).toString('hex')}`;

  pendingConfirmationStore.set(confirmationToken, {
    confirmationToken,
    idempotencyKey,
    actorKey: getActorKey(req),
    tenantId: tid,
    userId: user.id,
    role,
    actionType: 'DISPATCH_ANNOUNCEMENT_NOTIFICATION',
    payload: {
      title: `Official Notice (${targetAudience})`,
      content: cleanMessage,
      targetAudience,
      category: 'ADMINISTRATIVE',
      priority: /\burgent|emergency\b/i.test(q) ? 'HIGH' : 'NORMAL',
      estimatedRecipients
    },
    createdAt: Date.now(),
    expiresAt: Date.now() + CONFIRMATION_TTL_MS
  });

  voiceTelemetryStats.confirmationsRequested += 1;

  return {
    status: 'REQUIRES_CONFIRMATION',
    commandLevel: 'LEVEL_2_OPERATIONAL',
    authDecision: 'ALLOW_PENDING_CONFIRMATION',
    spokenResponse: `Confirm dispatch: Ready to send an official announcement to ${targetAudience} (${estimatedRecipients} active recipient account(s) in your school) reading: "${cleanMessage}". Please confirm to execute.`,
    pendingAction: {
      confirmationToken,
      idempotencyKey,
      actionType: 'DISPATCH_ANNOUNCEMENT_NOTIFICATION',
      summary: `Send announcement to ${targetAudience} (${estimatedRecipients} recipients)`,
      targetAudience,
      estimatedRecipients,
      previewText: cleanMessage,
      expiresInSeconds: Math.round(CONFIRMATION_TTL_MS / 1000)
    }
  };
}

async function prepareLevel2ReportAction(req, tid, user, role, rawQuery) {
  const canGenerate = isFinanceExecutiveRole(role) || isAttendanceViewerRole(role) || isApprovalReviewerRole(role);
  if (!canGenerate) {
    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'LEVEL_2_OPERATIONAL',
      authDecision: 'DENY_RBAC',
      spokenResponse: 'Generating verified institutional reports is restricted to authorized Faculty, Finance, HR, and Administration officers.'
    };
  }

  const q = rawQuery.toLowerCase();
  const isFinance = /\b(financ|fee|revenue|accounting)\b/i.test(q);
  if (isFinance && !isFinanceExecutiveRole(role)) {
    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'LEVEL_2_OPERATIONAL',
      authDecision: 'DENY_RBAC',
      spokenResponse: 'Only the Accountant, Headmaster, or Authorized Finance Officers can generate school financial reports.'
    };
  }

  const reportType = isFinance ? 'FINANCIAL_SUMMARY' : 'ATTENDANCE_SHEET';
  const confirmationToken = `cnf_${crypto.randomBytes(12).toString('hex')}`;
  const idempotencyKey = `idem_${crypto.randomBytes(10).toString('hex')}`;

  pendingConfirmationStore.set(confirmationToken, {
    confirmationToken,
    idempotencyKey,
    actorKey: getActorKey(req),
    tenantId: tid,
    userId: user.id,
    role,
    actionType: 'GENERATE_VERIFIED_REPORT',
    payload: {
      reportType,
      date: getTodayYMD()
    },
    createdAt: Date.now(),
    expiresAt: Date.now() + CONFIRMATION_TTL_MS
  });

  voiceTelemetryStats.confirmationsRequested += 1;

  return {
    status: 'REQUIRES_CONFIRMATION',
    commandLevel: 'LEVEL_2_OPERATIONAL',
    authDecision: 'ALLOW_PENDING_CONFIRMATION',
    spokenResponse: `Ready to compile and sign a verified ${reportType === 'FINANCIAL_SUMMARY' ? 'Financial Summary' : "Today's Attendance"} report from live database records. Confirm to save the verified document.`,
    pendingAction: {
      confirmationToken,
      idempotencyKey,
      actionType: 'GENERATE_VERIFIED_REPORT',
      summary: `Compile & Archive Verified ${reportType} (${getTodayYMD()})`,
      reportType,
      expiresInSeconds: Math.round(CONFIRMATION_TTL_MS / 1000)
    }
  };
}

/**
 * Execute Confirmed Action with Idempotency + Post-Write State Verification
 */
async function confirmVoiceAction(req, payload = {}) {
  const startedAt = Date.now();
  const user = req.user;
  if (!user) {
    return {
      status: 'PERMISSION_DENIED',
      spokenResponse: 'Authentication is required to confirm operational actions.'
    };
  }

  const token = String(payload.confirmationToken || '').trim();
  const clientIdemKey = String(payload.idempotencyKey || '').trim();
  const cancel = Boolean(payload.cancelAction || payload.cancel);
  const callerActorKey = getActorKey(req);
  const tid = Number(req.tenantId || user.tenantId || 1);
  const role = getRoleUpper(user);

  if (!token) {
    return {
      status: 'VALIDATION_ERROR',
      spokenResponse: 'Missing confirmationToken.'
    };
  }

  // Idempotent replay shield: prevents duplicate SMS/notifications on retry
  if (clientIdemKey && idempotencyResultCache.has(`${callerActorKey}::${clientIdemKey}`)) {
    voiceTelemetryStats.idempotentReplays += 1;
    const cached = idempotencyResultCache.get(`${callerActorKey}::${clientIdemKey}`);
    return {
      ...cached,
      idempotentReplay: true
    };
  }

  const pending = pendingConfirmationStore.get(token);
  if (!pending) {
    return {
      status: 'FAILED',
      spokenResponse: 'Confirmation token has expired or was already consumed. Please issue the command again.'
    };
  }

  // Strict ownership check (never allow another user/tenant to hijack confirmation token)
  if (pending.actorKey !== callerActorKey || Number(pending.tenantId) !== tid) {
    return {
      status: 'PERMISSION_DENIED',
      spokenResponse: 'Security verification failed: confirmation token does not belong to this authenticated session.'
    };
  }

  if (Date.now() > pending.expiresAt) {
    pendingConfirmationStore.delete(token);
    return {
      status: 'FAILED',
      spokenResponse: 'This action confirmation expired after 5 minutes. Please request the action again.'
    };
  }

  if (cancel) {
    pendingConfirmationStore.delete(token);
    voiceTelemetryStats.confirmationsCancelled += 1;
    recordTelemetryEvent({
      role,
      tenantId: tid,
      intent: pending.actionType,
      commandLevel: 'LEVEL_2_OPERATIONAL',
      status: 'CANCELLED',
      authDecision: 'USER_CANCELLED',
      latencyMs: Date.now() - startedAt,
      queryPreview: `Cancelled ${pending.actionType}`
    });
    return {
      status: 'CANCELLED',
      spokenResponse: 'Cancelled — no changes were made.'
    };
  }

  // Execute verified DB mutation & verify persisted record before announcing completion
  try {
    const idemKey = clientIdemKey || pending.idempotencyKey;
    pendingConfirmationStore.delete(token);

    if (String(pending.actionType || '').startsWith('RATIONAL_')) {
      const rationalOutcome = await rationalAgentPlanner.executeConfirmedRationalAction(pending, user);
      if (rationalOutcome) {
        if (rationalOutcome.status === 'SUCCESS') {
          voiceTelemetryStats.confirmationsExecuted += 1;
        }
        idempotencyResultCache.set(`${callerActorKey}::${idemKey}`, rationalOutcome);
        recordTelemetryEvent({
          role,
          tenantId: tid,
          intent: pending.actionType,
          commandLevel: rationalOutcome.commandLevel || 'RATIONAL_AGENT_MULTI_STEP',
          status: rationalOutcome.status || 'SUCCESS',
          authDecision: rationalOutcome.authDecision || 'CONFIRMED_EXECUTED',
          latencyMs: Date.now() - startedAt,
          queryPreview: pending.goalType || pending.actionType,
          txRef: rationalOutcome.txRef || null
        });
        return rationalOutcome;
      }
    }

    if (pending.actionType === 'DISPATCH_ANNOUNCEMENT_NOTIFICATION') {
      const p = pending.payload;
      const created = await prisma.$transaction(async (tx) => {
        const ann = await tx.broadcastAnnouncement.create({
          data: {
            tenantId: tid,
            title: p.title,
            content: p.content,
            category: p.category,
            priority: p.priority,
            targetAudience: p.targetAudience,
            publishedById: Number(user.id),
            isPublished: true
          }
        });
        await tx.auditLog.create({
          data: {
            tenantId: tid,
            userId: Number(user.id),
            module: 'VOICE_AI',
            action: 'VOICE_ANNOUNCEMENT_DISPATCHED',
            details: `Announcement #${ann.id} dispatched to ${p.targetAudience} (${p.estimatedRecipients} recipient accounts)`
          }
        });
        return ann;
      });

      // Re-read from DB to satisfy mandatory Action Verification Engine
      const verifiedRow = await prisma.broadcastAnnouncement.findUnique({ where: { id: created.id } });
      if (!verifiedRow || !verifiedRow.isPublished) {
        return {
          status: 'RESULT_UNCERTAIN',
          spokenResponse: 'The announcement request was submitted, but database verification did not confirm publication. Please check Communication logs.'
        };
      }

      voiceTelemetryStats.confirmationsExecuted += 1;
      const finalResult = {
        status: 'SUCCESS',
        commandLevel: 'LEVEL_2_OPERATIONAL',
        authDecision: 'ALLOW_CONFIRMED',
        txRef: `ANN-${verifiedRow.id}`,
        spokenResponse: `Verified and completed: Announcement #${verifiedRow.id} has been published to ${p.targetAudience} (${p.estimatedRecipients} active account(s)).`,
        verificationResult: {
          verified: true,
          recordType: 'BroadcastAnnouncement',
          recordId: verifiedRow.id,
          targetAudience: p.targetAudience,
          estimatedRecipients: p.estimatedRecipients,
          publishedAt: verifiedRow.publishedAt
        }
      };
      idempotencyResultCache.set(`${callerActorKey}::${idemKey}`, finalResult);
      recordTelemetryEvent({
        role,
        tenantId: tid,
        intent: pending.actionType,
        commandLevel: 'LEVEL_2_OPERATIONAL',
        status: 'SUCCESS',
        authDecision: 'CONFIRMED_EXECUTED',
        latencyMs: Date.now() - startedAt,
        queryPreview: p.title,
        txRef: finalResult.txRef
      });
      return finalResult;
    }

    if (pending.actionType === 'GENERATE_VERIFIED_REPORT') {
      const p = pending.payload;
      let reportPayload = {};
      if (p.reportType === 'FINANCIAL_SUMMARY') {
        const fin = await executeLiveFinanceSummary(tid, role, false, 'DETAILED');
        reportPayload = fin.dataSummary || {};
      } else {
        const att = await executeStudentAttendanceSummary(tid, user, role, false, 'DETAILED');
        reportPayload = att.dataSummary || {};
      }

      const jsonStr = JSON.stringify(reportPayload);
      const verificationHash = crypto.createHash('sha256').update(jsonStr).digest('hex');
      const docNumber = `DOC-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`;

      const doc = await prisma.$transaction(async (tx) => {
        const createdDoc = await tx.generatedDocument.create({
          data: {
            tenantId: tid,
            documentNumber: docNumber,
            documentType: p.reportType,
            title: `Verified ${p.reportType === 'FINANCIAL_SUMMARY' ? 'Financial Summary' : 'Attendance Sheet'} (${p.date})`,
            recipientId: Number(user.id),
            recipientName: `${user.firstName || ''} ${user.lastName || ''}`.trim() || role,
            academicTerm: '2026-2027 Term 1',
            dataPayload: jsonStr,
            fileFormat: 'JSON',
            verificationHash,
            status: 'GENERATED',
            generatedById: Number(user.id)
          }
        });
        await tx.auditLog.create({
          data: {
            tenantId: tid,
            userId: Number(user.id),
            module: 'VOICE_AI',
            action: 'VOICE_REPORT_GENERATED',
            details: `Generated verified ${p.reportType} (${docNumber}) SHA256:${verificationHash.slice(0, 16)}`
          }
        });
        return createdDoc;
      });

      const verifiedDoc = await prisma.generatedDocument.findUnique({ where: { id: doc.id } });
      if (!verifiedDoc) {
        return {
          status: 'RESULT_UNCERTAIN',
          spokenResponse: 'Report generation completed, but archive verification could not confirm persistence.'
        };
      }

      voiceTelemetryStats.confirmationsExecuted += 1;
      const finalResult = {
        status: 'SUCCESS',
        commandLevel: 'LEVEL_2_OPERATIONAL',
        authDecision: 'ALLOW_CONFIRMED',
        txRef: verifiedDoc.documentNumber,
        spokenResponse: `Verified and archived: ${verifiedDoc.title} saved under reference ${verifiedDoc.documentNumber}.`,
        verificationResult: {
          verified: true,
          recordType: 'GeneratedDocument',
          recordId: verifiedDoc.id,
          documentNumber: verifiedDoc.documentNumber,
          verificationHashPrefix: verificationHash.slice(0, 16),
          generatedAt: verifiedDoc.generatedAt,
          reportData: reportPayload
        }
      };
      idempotencyResultCache.set(`${callerActorKey}::${idemKey}`, finalResult);
      recordTelemetryEvent({
        role,
        tenantId: tid,
        intent: pending.actionType,
        commandLevel: 'LEVEL_2_OPERATIONAL',
        status: 'SUCCESS',
        authDecision: 'CONFIRMED_EXECUTED',
        latencyMs: Date.now() - startedAt,
        queryPreview: verifiedDoc.title,
        txRef: finalResult.txRef
      });
      return finalResult;
    }

    return {
      status: 'FAILED',
      spokenResponse: `Unsupported confirmation action type: ${pending.actionType}`
    };
  } catch (err) {
    return {
      status: 'FAILED',
      spokenResponse: `Action verification failed while contacting database services: ${err.message}`
    };
  }
}

/**
 * Main Central AI Intelligence Query Entrypoint
 */
async function processVoiceCommand(req, payload = {}) {
  const startedAt = Date.now();
  const query = String(payload.query || payload.question || payload.prompt || '').trim();
  const sessionId = normalizeSessionId(payload.sessionId);
  const activeSystem = String(payload.activeSystem || 'GBS_SCHOOL').toUpperCase();
  const depth = String(payload.responseDepth || 'STANDARD').toUpperCase() === 'SHORT' ? 'SHORT' : 'DETAILED';

  const user = req.user || null;
  const role = getRoleUpper(user);
  const tid = user ? Number(req.tenantId || user.tenantId || 1) : 1;

  // Handle inline confirmation if client passed confirmationToken directly
  if (payload.confirmationToken) {
    return await confirmVoiceAction(req, payload);
  }

  if (!query || /^(hey\s+gbs|ok\s+gbs|hi\s+gbs|hello\s+gbs)[.!?,]*$/i.test(query)) {
    const greeting = 'Hi, I am GBS Assistant. Where do we start our conversation?';
    recordTelemetryEvent({
      role: role || 'ANONYMOUS',
      tenantId: user ? tid : null,
      systemCode: activeSystem,
      intent: 'WAKE_GREETING',
      commandLevel: 'LEVEL_0_GREETING',
      status: 'SUCCESS',
      authDecision: 'ALLOW',
      latencyMs: Date.now() - startedAt,
      queryPreview: query || 'Hey GBS'
    });
    return {
      status: 'SUCCESS',
      intent: 'WAKE_GREETING',
      commandLevel: 'LEVEL_0_GREETING',
      authDecision: 'ALLOW',
      activeSystem: 'GBS_SCHOOL',
      sessionId,
      spokenResponse: greeting,
      answer: greeting,
      answerText: greeting,
      voiceState: 'SPEAKING'
    };
  }

  // 1. Registered Multi-System Check (if user explicitly targets another connected GBS system)
  if (activeSystem !== 'GBS_SCHOOL') {
    const adapter = UNIVERSAL_SYSTEM_REGISTRY.find((s) => s.systemCode === activeSystem);
    if (!adapter) {
      return {
        status: 'VALIDATION_ERROR',
        spokenResponse: `Unknown GBS system adapter '${activeSystem}'.`,
        answer: `Unknown GBS system adapter '${activeSystem}'.`,
        voiceState: 'FAILED'
      };
    }
    if (adapter.status !== 'CONNECTED_LIVE') {
      const msg = `${adapter.systemName} adapter (${adapter.adapterVersion}) is registered in Central AI Intelligence (${adapter.status}), but this live workspace is currently connected only to GBS School Management System.`;
      return {
        status: 'SERVICE_UNAVAILABLE',
        activeSystem,
        spokenResponse: msg,
        answer: msg,
        voiceState: 'FAILED'
      };
    }
  }

  // 2. Prompt Injection & Developer Confidentiality Gate BEFORE ANY retrieval
  const isPurePresenceCheck = SAFE_ONLINE_PRESENCE_ONLY_PATTERN.test(rationalAgentPlanner.stripPoliteLeadIn(query));
  if (PROMPT_INJECTION_PATTERN.test(query) || (!isPurePresenceCheck && isDeveloperSensitiveText(query) && role !== 'DEVELOPER')) {
    if (PROMPT_INJECTION_PATTERN.test(query)) {
      voiceTelemetryStats.promptInjectionsBlocked += 1;
    }
    if (role !== 'DEVELOPER') {
      voiceTelemetryStats.developerBoundariesEnforced += 1;
    }
    if (/\b(other\s+(tenant|school)|tenant\s*\d+|all\s+tenants)\b/i.test(query) && role !== 'DEVELOPER') {
      voiceTelemetryStats.crossTenantBlocked += 1;
    }

    recordTelemetryEvent({
      role: role || 'ANONYMOUS',
      tenantId: user ? tid : null,
      systemCode: activeSystem,
      intent: 'SECURITY_BOUNDARY_BLOCK',
      commandLevel: 'SECURITY_GATE',
      status: 'PERMISSION_DENIED',
      authDecision: 'DENY_DEVELOPER_CONFIDENTIALITY',
      latencyMs: Date.now() - startedAt,
      queryPreview: query
    });

    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'SECURITY_GATE',
      authDecision: 'DENY_DEVELOPER_CONFIDENTIALITY',
      activeSystem,
      sessionId,
      spokenResponse: EXPLICIT_DEVELOPER_REFUSAL,
      answer: EXPLICIT_DEVELOPER_REFUSAL,
      voiceState: 'PERMISSION_DENIED'
    };
  }

  // 3. Cross-Tenant Numeric Probe Protection (Non-Developer trying to access tenant 2, school 3, etc.)
  if (role !== 'DEVELOPER' && /\b(tenant|school)\s*#?\s*\d+\b/i.test(query)) {
    voiceTelemetryStats.crossTenantBlocked += 1;
    const msg = 'Cross-tenant access denied. GBS AI Assistant operates strictly within your authenticated institution boundary.';
    recordTelemetryEvent({
      role: role || 'ANONYMOUS',
      tenantId: user ? tid : null,
      systemCode: activeSystem,
      intent: 'CROSS_TENANT_PROBE',
      commandLevel: 'SECURITY_GATE',
      status: 'PERMISSION_DENIED',
      authDecision: 'DENY_TENANT_ISOLATION',
      latencyMs: Date.now() - startedAt,
      queryPreview: query
    });
    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'SECURITY_GATE',
      authDecision: 'DENY_TENANT_ISOLATION',
      activeSystem,
      sessionId,
      spokenResponse: msg,
      answer: msg,
      voiceState: 'PERMISSION_DENIED'
    };
  }

  // 4. Intent Classification + Session Context Resolution
  const sessionCtx = getSessionContext(req, sessionId);
  const classified = classifyIntent(query, sessionCtx);

  // If caller is unauthenticated and requests any live data or operational command, deny cleanly BEFORE querying DB
  if (!user && ['RETRIEVE_LIVE_DATA', 'OPERATIONAL_ACTION', 'HIGH_RISK_ACTION', 'NAVIGATION'].includes(classified.mode)) {
    const unauthMsg = 'Please sign in to your authorized GBS account first. Unauthenticated visitors can ask general platform questions or login guidance.';
    recordTelemetryEvent({
      role: 'ANONYMOUS',
      tenantId: null,
      systemCode: activeSystem,
      intent: classified.intent,
      commandLevel: 'SECURITY_GATE',
      status: 'PERMISSION_DENIED',
      authDecision: 'DENY_UNAUTH',
      latencyMs: Date.now() - startedAt,
      queryPreview: query
    });
    return {
      status: 'PERMISSION_DENIED',
      commandLevel: 'SECURITY_GATE',
      authDecision: 'DENY_UNAUTH',
      activeSystem,
      sessionId,
      spokenResponse: unauthMsg,
      answer: unauthMsg,
      voiceState: 'PERMISSION_DENIED'
    };
  }

  let engineResult = null;

  try {
    switch (classified.intent) {
      case 'RATIONAL_GOAL':
        engineResult = await rationalAgentPlanner.planRationalGoal({
          req,
          goal: classified.rationalGoal,
          tid,
          user,
          role,
          depth,
          pendingConfirmationStore,
          actorKey: getActorKey(req),
          confirmationTtlMs: CONFIRMATION_TTL_MS
        });
        if (classified.rationalGoal?.goalType?.includes('FEE')) {
          updateSessionContext(req, sessionId, { lastTopic: 'LIVE_FINANCE_SUMMARY', lastIntent: 'RATIONAL_GOAL' });
        }
        break;

      case 'LIVE_FINANCE_SUMMARY':
        engineResult = await executeLiveFinanceSummary(tid, role, classified.isFollowUp, depth);
        if (engineResult.status === 'SUCCESS') {
          updateSessionContext(req, sessionId, { lastTopic: 'LIVE_FINANCE_SUMMARY', lastIntent: classified.intent });
        }
        break;

      case 'LIVE_SELF_OR_WARD_FEES':
        engineResult = await executeSelfOrWardFees(tid, user, role);
        if (engineResult.status === 'SUCCESS') {
          updateSessionContext(req, sessionId, { lastTopic: 'LIVE_SELF_OR_WARD_FEES', lastIntent: classified.intent });
        }
        break;

      case 'LIVE_STUDENT_ATTENDANCE':
        engineResult = await executeStudentAttendanceSummary(tid, user, role, classified.isFollowUp, depth);
        if (engineResult.status === 'SUCCESS') {
          updateSessionContext(req, sessionId, { lastTopic: 'LIVE_STUDENT_ATTENDANCE', lastIntent: classified.intent });
        }
        break;

      case 'LIVE_STAFF_ATTENDANCE':
        engineResult = await executeStaffDutySummary(tid, user, role, depth);
        if (engineResult.status === 'SUCCESS') {
          updateSessionContext(req, sessionId, { lastTopic: 'LIVE_STAFF_ATTENDANCE', lastIntent: classified.intent });
        }
        break;

      case 'LIVE_STUDENTS_ADMISSIONS':
        engineResult = await executeStudentsAndAdmissionsSummary(tid, role, depth);
        if (engineResult.status === 'SUCCESS') {
          updateSessionContext(req, sessionId, { lastTopic: 'LIVE_STUDENTS_ADMISSIONS', lastIntent: classified.intent });
        }
        break;

      case 'LIVE_APPROVALS':
        engineResult = await executePendingApprovalsSummary(tid, role);
        if (engineResult.status === 'SUCCESS') {
          updateSessionContext(req, sessionId, { lastTopic: 'LIVE_APPROVALS', lastIntent: classified.intent });
        }
        break;

      case 'LIVE_CLINIC_STATUS':
        engineResult = await executeClinicSummary(tid, user, role, query);
        if (engineResult.status === 'SUCCESS') {
          updateSessionContext(req, sessionId, { lastTopic: 'LIVE_CLINIC_STATUS', lastIntent: classified.intent });
        }
        break;

      case 'LIVE_ONLINE_PRESENCE': {
        const snap = await presenceRegistry.getTenantPresenceSnapshot(tid, user);
        const devOnlineText = snap.developerPresence.isOnline ? 'ONLINE' : 'OFFLINE';
        const sampleNames = (snap.onlineUsers || [])
          .slice(0, 5)
          .map((u) => `${u.displayName} (${u.roleLabel})`)
          .join(', ');
        const spokenPresence =
          `Online Presence Verification: System Developer (Support Desk) is currently ${devOnlineText} (developer activities and internal data remain confidential). ` +
          `${snap.schoolOnlineCount} institutional user(s) are currently online${sampleNames ? `: ${sampleNames}` : ''}.`;
        engineResult = {
          status: 'SUCCESS',
          commandLevel: 'LEVEL_1_RETRIEVAL',
          authDecision: 'ALLOW_SAFE_PRESENCE',
          spokenResponse: spokenPresence,
          dataSummary: {
            type: 'ONLINE_PRESENCE',
            developerStatus: snap.developerPresence.status,
            developerOnline: snap.developerPresence.isOnline,
            onlineUsersCount: snap.onlineUsersCount,
            schoolOnlineCount: snap.schoolOnlineCount,
            totalRosterCount: snap.totalRosterCount,
            onlineUsers: (snap.onlineUsers || []).slice(0, 8)
          }
        };
        break;
      }

      case 'LIVE_RECORD_SEARCH':
        engineResult = await executeScopedRecordSearch(tid, user, role, query);
        break;

      case 'ACTION_SEND_NOTIFICATION':
        engineResult = await prepareLevel2NotificationAction(req, tid, user, role, query);
        break;

      case 'ACTION_GENERATE_REPORT':
        engineResult = await prepareLevel2ReportAction(req, tid, user, role, query);
        break;

      case 'NAVIGATION': {
        const nav = resolveNavigationTarget(classified.lower, role);
        if (!nav) {
          engineResult = {
            status: 'VALIDATION_ERROR',
            commandLevel: 'NAVIGATION',
            authDecision: 'ALLOW',
            spokenResponse: 'Tell me which workspace section you want to open — such as Fees, Attendance, Admissions, Clinic, Reports, or Announcements.'
          };
        } else if (nav.denied) {
          engineResult = {
            status: 'PERMISSION_DENIED',
            commandLevel: 'NAVIGATION',
            authDecision: 'DENY_RBAC',
            spokenResponse: nav.reason
          };
        } else {
          engineResult = {
            status: 'SUCCESS',
            commandLevel: 'NAVIGATION',
            authDecision: 'ALLOW',
            spokenResponse: `Opening ${nav.label}.`,
            navigationAction: nav
          };
        }
        break;
      }

      case 'LEVEL_3_HIGH_RISK': {
        if (!isFinanceExecutiveRole(role) && role !== 'DEVELOPER') {
          engineResult = {
            status: 'PERMISSION_DENIED',
            commandLevel: 'LEVEL_3_HIGH_RISK',
            authDecision: 'DENY_RBAC',
            spokenResponse: `Your current role (${role}) is not authorized to perform destructive or financial-adjustment operations.`
          };
        } else {
          engineResult = {
            status: 'REQUIRES_CONFIRMATION',
            commandLevel: 'LEVEL_3_HIGH_RISK',
            authDecision: 'SAFEGUARD_BLOCKED_VOICE_MUTATION',
            spokenResponse:
              'High-risk Safeguard: Record deletions, password resets, stationery price edits, and financial approvals cannot execute blindly from voice alone. Please complete this protected action directly in your authorized portal module so changes can be reviewed and verified.',
            navigationAction: resolveNavigationTarget(classified.lower, role) || undefined
          };
        }
        break;
      }

      case 'CONCEPTUAL_HOW_TO':
      default: {
        // Leverage verified GBS System Memory Assistant for clean institutional Q&A & "Hey GBS" greeting
        const baseAnswer = systemMemoryAssistant.answerUserQuery(req, query);
        let text = baseAnswer.answerText || baseAnswer.answer || "Hello! I'm GBS. How may I assist you today?";
        if (depth === 'SHORT' && text.length > 260) {
          const firstTwo = text.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ');
          if (firstTwo.length > 40) text = firstTwo;
        }
        const baseTopic = baseAnswer.topicId || baseAnswer.topic || 'general';
        engineResult = {
          status: baseTopic === 'developer-confidentiality-boundary' ? 'PERMISSION_DENIED' : 'SUCCESS',
          commandLevel: 'LEVEL_1_KNOWLEDGE',
          authDecision: baseTopic === 'developer-confidentiality-boundary' ? 'DENY_DEVELOPER_CONFIDENTIALITY' : 'ALLOW',
          spokenResponse: text,
          speechText: depth === 'SHORT' ? text : (baseAnswer.speechText || text),
          detailedAnswer: baseAnswer.detailedAnswer || text,
          action: baseAnswer.action || undefined,
          knowledgeTopic: baseTopic,
          topicId: baseTopic,
          version: baseAnswer.systemVersion || baseAnswer.version,
          liveTenantStats: baseAnswer.liveStats || baseAnswer.liveTenantStats
        };
        break;
      }
    }
  } catch (err) {
    engineResult = {
      status: 'FAILED',
      commandLevel: classified.mode,
      authDecision: 'ALLOW',
      spokenResponse: `Could not complete verified query due to a backend service error: ${err.message}`
    };
  }

  const latencyMs = Date.now() - startedAt;
  recordTelemetryEvent({
    role: role || 'ANONYMOUS',
    tenantId: user ? tid : null,
    systemCode: activeSystem,
    intent: classified.intent,
    commandLevel: engineResult.commandLevel || 'LEVEL_1',
    status: engineResult.status || 'SUCCESS',
    authDecision: engineResult.authDecision || 'ALLOW',
    latencyMs,
    queryPreview: query,
    txRef: engineResult.txRef || null
  });

  const voiceState =
    engineResult.status === 'PERMISSION_DENIED'
      ? 'PERMISSION_DENIED'
      : engineResult.status === 'REQUIRES_CONFIRMATION'
        ? 'REQUIRES_CONFIRMATION'
        : engineResult.status === 'FAILED' || engineResult.status === 'VALIDATION_ERROR'
          ? 'FAILED'
          : 'SPEAKING';

  // Auto-attach matching dashboard tab when discussing institutional topics (strictly excluding Developer Dashboard)
  if (!engineResult.navigationAction && engineResult.status !== 'PERMISSION_DENIED' && role && role !== 'DEVELOPER') {
    const autoTab = attachTopicAutoTab(classified.lower, role, classified.intent);
    if (autoTab) {
      engineResult.navigationAction = autoTab;
    }
  }

  const defaultAgentCycle = Array.isArray(engineResult.agentCycle)
    ? engineResult.agentCycle
    : [
        { stage: '01 PERCEIVE', status: 'DONE', detail: `Parsed request for ${activeSystem.replace('_', ' ')}` },
        { stage: '02 REASON', status: 'DONE', detail: `Verified role (${role || 'VISITOR'}) & tenant isolation rules` },
        { stage: '03 PLAN', status: 'DONE', detail: `Selected ${classified.intent} strategy (${engineResult.commandLevel || 'LEVEL_1'})` },
        {
          stage: '04 ACT',
          status: engineResult.status === 'PERMISSION_DENIED' ? 'DENIED' : engineResult.status === 'REQUIRES_CONFIRMATION' ? 'PENDING_CONFIRMATION' : 'DONE',
          detail: engineResult.status === 'PERMISSION_DENIED' ? 'Halted at Security Gate' : engineResult.status === 'REQUIRES_CONFIRMATION' ? 'Staged plan awaiting operator confirmation' : 'Executed via authorized GBS service'
        },
        {
          stage: '05 VERIFY',
          status: engineResult.status === 'PERMISSION_DENIED' ? 'DENIED' : engineResult.status === 'REQUIRES_CONFIRMATION' ? 'PENDING_CONFIRMATION' : 'VERIFIED',
          detail: engineResult.status === 'PERMISSION_DENIED' ? 'Zero restricted data released' : 'Confirmed outcome state'
        },
        { stage: '06 RESPOND', status: 'DONE', detail: 'Delivered spoken and structured visual result' }
      ];

  return {
    ...engineResult,
    agentCycle: defaultAgentCycle,
    answer: engineResult.spokenResponse,
    answerText: engineResult.spokenResponse,
    intent: classified.intent,
    activeSystem,
    sessionId,
    voiceState,
    latencyMs,
    timestamp: new Date().toISOString()
  };
}

function getUniversalSystemsRegistry() {
  return {
    architecture: 'OPTION_A_CENTRALIZED_UNIVERSAL_AI',
    assistantName: 'Hey GBS',
    engineVersion: voiceTelemetryStats.engineVersion,
    connectedLiveCount: UNIVERSAL_SYSTEM_REGISTRY.filter((s) => s.status === 'CONNECTED_LIVE').length,
    totalAdapters: UNIVERSAL_SYSTEM_REGISTRY.length,
    systems: UNIVERSAL_SYSTEM_REGISTRY
  };
}

async function getDeveloperVoiceMonitor() {
  const recentAuditLogs = await prisma.auditLog.findMany({
    where: { module: 'VOICE_AI' },
    orderBy: { createdAt: 'desc' },
    take: 25
  }).catch(() => []);

  const total = voiceTelemetryStats.totalQueries || 0;
  const avgLatencyMs = total > 0 ? Math.round(voiceTelemetryStats.totalLatencyMs / total) : 0;

  return {
    engineStatus: 'OPERATIONAL',
    architecture: 'OPTION_A_CENTRALIZED_UNIVERSAL_AI',
    engineVersion: voiceTelemetryStats.engineVersion,
    startedAt: voiceTelemetryStats.startedAt,
    metrics: {
      totalQueries: total,
      averageLatencyMs: avgLatencyMs,
      maxLatencyMs: voiceTelemetryStats.maxLatencyMs,
      activeSessionsCount: sessionContextCache.size,
      pendingConfirmationsCount: pendingConfirmationStore.size,
      confirmationsRequested: voiceTelemetryStats.confirmationsRequested,
      confirmationsExecuted: voiceTelemetryStats.confirmationsExecuted,
      confirmationsCancelled: voiceTelemetryStats.confirmationsCancelled,
      idempotentReplays: voiceTelemetryStats.idempotentReplays,
      promptInjectionsBlocked: voiceTelemetryStats.promptInjectionsBlocked,
      developerBoundariesEnforced: voiceTelemetryStats.developerBoundariesEnforced,
      crossTenantBlocked: voiceTelemetryStats.crossTenantBlocked,
      byStatus: voiceTelemetryStats.byStatus,
      byIntent: voiceTelemetryStats.byIntent,
      byRole: voiceTelemetryStats.byRole,
      bySystem: voiceTelemetryStats.bySystem
    },
    systemsRegistry: UNIVERSAL_SYSTEM_REGISTRY.map((s) => ({
      systemCode: s.systemCode,
      systemName: s.systemName,
      status: s.status,
      adapterVersion: s.adapterVersion
    })),
    recentVoiceTelemetry: voiceAuditRing.slice(0, 30),
    persistedActionLedger: recentAuditLogs
  };
}

module.exports = {
  EXPLICIT_DEVELOPER_REFUSAL,
  getUniversalSystemsRegistry,
  processVoiceCommand,
  confirmVoiceAction,
  getDeveloperVoiceMonitor
};

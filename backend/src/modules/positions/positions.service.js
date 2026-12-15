'use strict';

const bcrypt = require('bcryptjs');
const prisma = require('../../core/database/prisma.client');
const { AppError } = require('../../middleware/error.middleware');
const {
  readPersistentStore,
  writePersistentStore
} = require('../../core/database/persistentStore');

/**
 * GBS Institutional Positions & Delegated Authority Engine
 *
 * Allows Headmasters, Principals, Rectors, and Chancellors to create custom
 * institutional positions (e.g., Assistant Headmaster, Vice Chancellor,
 * Head of Department, Head of Academics, Dean of Students, Examinations Officer, etc.),
 * appoint existing staff or provision officeholders, grant specific real operational
 * capabilities, and oversee departmental directives & reports — all strictly tenant-isolated.
 */

const POSITION_CAPABILITIES = [
  {
    id: 'EXECUTIVE_DELEGATION',
    label: 'Deputy Executive Oversight',
    category: 'Executive Governance',
    description: 'Act on behalf of the Headmaster / Chancellor for institutional coordination, directory review, and endorsing departmental reports.'
  },
  {
    id: 'ACADEMICS_CLASSES',
    label: 'Classes, Curriculum & Academic Planning',
    category: 'Academics',
    description: 'Manage classes, subjects, curriculum structure, timetables, and tier-native academic operations.'
  },
  {
    id: 'EXAM_VETTING',
    label: 'Examination Vetting & Confirmation',
    category: 'Academics',
    description: 'Inspect teacher-submitted exam papers, confirm exams for ongoing sessions, or request revisions.'
  },
  {
    id: 'LESSON_VETTING',
    label: 'Lesson Notes & Schemes Vetting',
    category: 'Academics',
    description: 'Review and approve weekly teacher lesson plans and instructional directives.'
  },
  {
    id: 'ATTENDANCE_AUDIT',
    label: 'Attendance & Staff Clock-In Verification',
    category: 'Operations',
    description: 'Verify staff daily arrival clock-ins, workplace photo proofs, and weekly student attendance summaries.'
  },
  {
    id: 'ADMISSIONS_INTAKE',
    label: 'Admissions Intake & Enrollment Review',
    category: 'Governance',
    description: 'Review prospective student applications, verify intake details, and approve/process admissions.'
  },
  {
    id: 'STAFF_APPLICATIONS',
    label: 'Staff Applications & Faculty Supervision',
    category: 'Governance',
    description: 'Inspect staff directory, review pending staff applications, and supervise faculty compliance.'
  },
  {
    id: 'DEFAULTERS_COMPLIANCE',
    label: 'Defaulters & Academic Compliance Monitor',
    category: 'Academics',
    description: 'Track students who missed exams, skipped assignments, or were absent and dispatch follow-ups.'
  },
  {
    id: 'CIRCULARS_COMMS',
    label: 'Official Circulars & Institutional Broadcasts',
    category: 'Communications',
    description: 'Publish official school/university circulars, notices, and direct SMS/inbox announcements.'
  },
  {
    id: 'FINANCE_OVERSIGHT',
    label: 'Financial Invoices & Audit Visibility',
    category: 'Finance',
    description: 'Review student invoices, fee schedules, and institutional financial audit summaries.'
  },
  {
    id: 'STATIONERY_DESK',
    label: 'Stationery & Supplies Oversight',
    category: 'Operations',
    description: 'Inspect institutional stationery items, listed prices, and student/staff stationery requests.'
  },
  {
    id: 'CAMPUS_SAFETY_CCTV',
    label: 'Campus CCTV Surveillance & Safety Desk',
    category: 'Safety',
    description: 'Monitor campus CCTV feeds, auto-recorded security footage vault, and gate access events.'
  },
  {
    id: 'DEPARTMENT_WORKFLOW',
    label: 'Departmental Directives & Executive Reporting',
    category: 'Core Position Duty',
    description: 'Issue departmental instructions, track assigned duties, and submit official reports to Headmaster / Chancellor.'
  }
];

const VALID_CAPABILITY_IDS = new Set(POSITION_CAPABILITIES.map((c) => c.id));

const POSITION_PRESETS = [
  {
    key: 'ASSISTANT_HEADMASTER_ACADEMICS',
    title: 'Assistant Headmaster (Academics)',
    universityTitle: 'Vice Chancellor (Academic Affairs)',
    codePrefix: 'AHM-ACAD',
    category: 'EXECUTIVE_LEADERSHIP',
    department: 'Academic Affairs & Curriculum',
    reportsTo: 'Headmaster / Chancellor',
    mandate: 'Deputize for the Headmaster/Chancellor on all academic operations, examination vetting, curriculum compliance, teacher lesson plans, and academic performance tracking.',
    capabilities: ['EXECUTIVE_DELEGATION', 'ACADEMICS_CLASSES', 'EXAM_VETTING', 'LESSON_VETTING', 'DEFAULTERS_COMPLIANCE', 'CIRCULARS_COMMS', 'DEPARTMENT_WORKFLOW']
  },
  {
    key: 'ASSISTANT_HEADMASTER_ADMIN',
    title: 'Assistant Headmaster (Administration)',
    universityTitle: 'Pro-Vice Chancellor (Administration)',
    codePrefix: 'AHM-ADM',
    category: 'EXECUTIVE_LEADERSHIP',
    department: 'Central Administration',
    reportsTo: 'Headmaster / Chancellor',
    mandate: 'Oversee day-to-day institutional administration, staff clock-in compliance, admissions intake, student welfare, campus CCTV security, and executive correspondence.',
    capabilities: ['EXECUTIVE_DELEGATION', 'STAFF_APPLICATIONS', 'ATTENDANCE_AUDIT', 'ADMISSIONS_INTAKE', 'CIRCULARS_COMMS', 'CAMPUS_SAFETY_CCTV', 'FINANCE_OVERSIGHT', 'DEPARTMENT_WORKFLOW']
  },
  {
    key: 'VICE_CHANCELLOR',
    title: 'Vice Chancellor',
    universityTitle: 'Vice Chancellor',
    codePrefix: 'VC',
    category: 'EXECUTIVE_LEADERSHIP',
    department: 'Office of the Vice Chancellor',
    reportsTo: 'Chancellor / Governing Council',
    mandate: 'Chief Academic and Executive Officer responsible for faculty governance, examination standards, admissions, institutional circulars, compliance audits, and strategic directives.',
    capabilities: ['EXECUTIVE_DELEGATION', 'ACADEMICS_CLASSES', 'EXAM_VETTING', 'LESSON_VETTING', 'STAFF_APPLICATIONS', 'ATTENDANCE_AUDIT', 'ADMISSIONS_INTAKE', 'DEFAULTERS_COMPLIANCE', 'CIRCULARS_COMMS', 'FINANCE_OVERSIGHT', 'CAMPUS_SAFETY_CCTV', 'DEPARTMENT_WORKFLOW']
  },
  {
    key: 'HEAD_OF_ACADEMICS',
    title: 'Head of Academics',
    universityTitle: 'Dean of Academic Affairs',
    codePrefix: 'HOA',
    category: 'ACADEMIC_GOVERNANCE',
    department: 'Academic Directorate',
    reportsTo: 'Headmaster / Vice Chancellor',
    mandate: 'Supervise class allocations, syllabi, end-of-term/semester exam vetting, lesson plan quality assurance, and academic defaulter interventions.',
    capabilities: ['ACADEMICS_CLASSES', 'EXAM_VETTING', 'LESSON_VETTING', 'DEFAULTERS_COMPLIANCE', 'CIRCULARS_COMMS', 'DEPARTMENT_WORKFLOW']
  },
  {
    key: 'HEAD_OF_DEPARTMENT',
    title: 'Head of Department (HOD)',
    universityTitle: 'Head of Academic Department (HOD)',
    codePrefix: 'HOD',
    category: 'DEPARTMENT_HEAD',
    department: 'Sciences / Mathematics / Humanities / Faculty Dept.',
    reportsTo: 'Head of Academics / Headmaster',
    mandate: 'Lead departmental teachers/lecturers, verify lesson notes and examination scripts for the department, monitor student attendance & performance, and submit departmental reports.',
    capabilities: ['ACADEMICS_CLASSES', 'EXAM_VETTING', 'LESSON_VETTING', 'DEFAULTERS_COMPLIANCE', 'DEPARTMENT_WORKFLOW']
  },
  {
    key: 'EXAMINATIONS_OFFICER',
    title: 'Examinations Officer',
    universityTitle: 'Director of Examinations & Assessment',
    codePrefix: 'EXM-OFF',
    category: 'ACADEMIC_GOVERNANCE',
    department: 'Examinations & Assessment Unit',
    reportsTo: 'Head of Academics / Headmaster',
    mandate: 'Coordinate examination timetables, vet question papers, track exam absentees/defaulters, and guarantee academic assessment integrity.',
    capabilities: ['EXAM_VETTING', 'DEFAULTERS_COMPLIANCE', 'ACADEMICS_CLASSES', 'CIRCULARS_COMMS', 'DEPARTMENT_WORKFLOW']
  },
  {
    key: 'SENIOR_HOUSEMASTER',
    title: 'Senior Housemaster / Housemistress',
    universityTitle: 'Dean of Student Affairs',
    codePrefix: 'SHM',
    category: 'STUDENT_WELFARE',
    department: 'Student Welfare & Discipline',
    reportsTo: 'Headmaster / Vice Chancellor',
    mandate: 'Supervise student welfare, boarding/campus discipline, attendance follow-ups, safety alerts, and student notices.',
    capabilities: ['ATTENDANCE_AUDIT', 'DEFAULTERS_COMPLIANCE', 'CIRCULARS_COMMS', 'CAMPUS_SAFETY_CCTV', 'DEPARTMENT_WORKFLOW']
  },
  {
    key: 'ADMISSIONS_REGISTRAR',
    title: 'Admissions & Records Coordinator',
    universityTitle: 'Academic Registrar',
    codePrefix: 'REG',
    category: 'OPERATIONS_ADMIN',
    department: 'Admissions & Institutional Registry',
    reportsTo: 'Headmaster / Chancellor',
    mandate: 'Coordinate prospective student intake, review enrollment applications, maintain institutional directories, and publish official circulars.',
    capabilities: ['ADMISSIONS_INTAKE', 'ACADEMICS_CLASSES', 'CIRCULARS_COMMS', 'STATIONERY_DESK', 'DEPARTMENT_WORKFLOW']
  },
  {
    key: 'SECURITY_CCTV_COORDINATOR',
    title: 'Campus Security & CCTV Coordinator',
    universityTitle: 'Director of Campus Security',
    codePrefix: 'SEC-CCTV',
    category: 'OPERATIONS_ADMIN',
    department: 'Campus Security & Surveillance',
    reportsTo: 'Headmaster / Chancellor',
    mandate: 'Supervise campus perimeter security, live CCTV feeds, automatic recording archives, and daily campus safety reporting.',
    capabilities: ['CAMPUS_SAFETY_CCTV', 'ATTENDANCE_AUDIT', 'DEPARTMENT_WORKFLOW']
  }
];

const CAPABILITY_ROUTE_RULES = {
  EXECUTIVE_DELEGATION: [
    { prefix: '/api/v1/users', methods: ['GET'] },
    { prefix: '/api/v1/reporting', methods: ['GET'] },
    { prefix: '/api/v1/reports', methods: ['GET'] },
    { prefix: '/api/v1/analytics', methods: ['GET'] },
    { prefix: '/api/v1/positions/work-logs', methods: ['GET', 'POST', 'PATCH'] },
    { prefix: '/api/v1/institutional-positions/work-logs', methods: ['GET', 'POST', 'PATCH'] }
  ],
  ACADEMICS_CLASSES: [
    { prefix: '/api/v1/academics', methods: ['GET', 'POST', 'PUT', 'PATCH'] },
    { prefix: '/api/v1/academic', methods: ['GET', 'POST', 'PUT', 'PATCH'] },
    { prefix: '/api/v1/institution', methods: ['GET', 'POST', 'PUT', 'PATCH'] },
    { prefix: '/api/v1/university', methods: ['GET', 'POST', 'PUT', 'PATCH'] },
    { prefix: '/api/v1/timetables', methods: ['GET', 'POST', 'PUT', 'PATCH'] },
    { prefix: '/api/v1/timetable', methods: ['GET', 'POST', 'PUT', 'PATCH'] }
  ],
  EXAM_VETTING: [
    { prefix: '/api/v1/ai-exam', methods: ['GET', 'POST', 'PUT', 'PATCH'] },
    { prefix: '/api/v1/exams', methods: ['GET', 'POST', 'PUT', 'PATCH'] }
  ],
  LESSON_VETTING: [
    { prefix: '/api/v1/academics/lesson-plans', methods: ['GET', 'POST', 'PUT', 'PATCH'] },
    { prefix: '/api/v1/academic/lesson-plans', methods: ['GET', 'POST', 'PUT', 'PATCH'] }
  ],
  ATTENDANCE_AUDIT: [
    { prefix: '/api/v1/staff-attendance', methods: ['GET', 'POST', 'PUT', 'PATCH'] },
    { prefix: '/api/v1/attendance', methods: ['GET', 'POST', 'PUT', 'PATCH'] }
  ],
  ADMISSIONS_INTAKE: [
    { prefix: '/api/v1/admissions', methods: ['GET', 'POST', 'PUT', 'PATCH'] },
    { prefix: '/api/v1/admission', methods: ['GET', 'POST', 'PUT', 'PATCH'] }
  ],
  STAFF_APPLICATIONS: [
    { prefix: '/api/v1/users/pending-staff', methods: ['GET'] },
    { prefix: '/api/v1/users/staff-applications', methods: ['GET'] },
    { prefix: '/api/v1/users/approve-staff', methods: ['POST'] },
    { prefix: '/api/v1/users/reinterview-staff', methods: ['POST'] },
    { prefix: '/api/v1/users/counts-by-role', methods: ['GET'] },
    { prefix: '/api/v1/users/by-role', methods: ['GET'] },
    { prefix: '/api/v1/users', methods: ['GET'] }
  ],
  DEFAULTERS_COMPLIANCE: [
    { prefix: '/api/v1/academic/defaulters', methods: ['GET', 'POST', 'PATCH'] },
    { prefix: '/api/v1/academics/defaulters', methods: ['GET', 'POST', 'PATCH'] }
  ],
  CIRCULARS_COMMS: [
    { prefix: '/api/v1/communication', methods: ['GET', 'POST', 'PUT', 'PATCH'] },
    { prefix: '/api/v1/notifications', methods: ['GET', 'POST'] },
    { prefix: '/api/v1/notification', methods: ['GET', 'POST'] },
    { prefix: '/api/v1/sms', methods: ['GET', 'POST'] }
  ],
  FINANCE_OVERSIGHT: [
    { prefix: '/api/v1/finance', methods: ['GET'] },
    { prefix: '/api/v1/fees', methods: ['GET'] },
    { prefix: '/api/v1/currency', methods: ['GET'] }
  ],
  STATIONERY_DESK: [
    { prefix: '/api/v1/stationery/items', methods: ['GET'] },
    { prefix: '/api/v1/stationery/catalog', methods: ['GET'] },
    { prefix: '/api/v1/stationery/transactions', methods: ['GET'] },
    { prefix: '/api/v1/stationery/sales', methods: ['POST'] },
    { prefix: '/api/v1/stationery/orders', methods: ['POST'] },
    { prefix: '/api/v1/stationary/items', methods: ['GET'] },
    { prefix: '/api/v1/stationary/catalog', methods: ['GET'] },
    { prefix: '/api/v1/stationary/transactions', methods: ['GET'] }
  ],
  CAMPUS_SAFETY_CCTV: [
    { prefix: '/api/v1/cctv', methods: ['GET', 'POST', 'PATCH', 'DELETE'] },
    { prefix: '/api/v1/security-gate', methods: ['GET', 'POST', 'PATCH'] }
  ],
  DEPARTMENT_WORKFLOW: [
    { prefix: '/api/v1/positions/work-logs', methods: ['GET', 'POST'] },
    { prefix: '/api/v1/institutional-positions/work-logs', methods: ['GET', 'POST'] },
    { prefix: '/api/v1/positions/my-office', methods: ['GET'] },
    { prefix: '/api/v1/institutional-positions/my-office', methods: ['GET'] }
  ]
};

function normalizeTenantId(val) {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return Math.trunc(val);
  const str = String(val ?? '1').trim();
  if (!str || str === 'tnt_master_default') return 1;
  const parsed = parseInt(str, 10);
  if (!Number.isNaN(parsed) && String(parsed) === str && parsed > 0) return parsed;
  const digits = str.replace(/\D/g, '');
  if (digits) return parseInt(digits.slice(-7), 10) || 1;
  return 1;
}

function sanitizeCode(raw, fallbackTitle = 'POS') {
  const source = String(raw || fallbackTitle || 'POS')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 18);
  return source || `POS-${Date.now().toString().slice(-4)}`;
}

function sanitizeCapabilities(caps) {
  const list = Array.isArray(caps) ? caps : [];
  const clean = Array.from(
    new Set(
      list
        .map((c) => String(c || '').trim().toUpperCase())
        .filter((c) => VALID_CAPABILITY_IDS.has(c))
    )
  );
  if (!clean.includes('DEPARTMENT_WORKFLOW')) {
    clean.push('DEPARTMENT_WORKFLOW');
  }
  return clean;
}

function normalizeBaseRole(role) {
  const r = String(role || 'STAFF').trim().toUpperCase();
  const allowed = ['TEACHER', 'STAFF', 'HR', 'SECRETARY', 'ACCOUNTANT'];
  return allowed.includes(r) ? r : 'STAFF';
}

function getCatalog() {
  return {
    capabilities: POSITION_CAPABILITIES,
    presets: POSITION_PRESETS
  };
}

const VALID_WORK_LOG_ENTRY_TYPES = new Set([
  'OFFICIAL_REPORT',
  'DEPARTMENT_DIRECTIVE',
  'ACADEMIC_ACTION',
  'ESCALATION'
]);

const VALID_WORK_LOG_PRIORITIES = new Set(['LOW', 'NORMAL', 'HIGH', 'URGENT']);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EXECUTIVE_HEAD_ROLES = new Set([
  'ADMIN',
  'SUPER_ADMIN',
  'HEADMASTER',
  'PRINCIPAL',
  'CHANCELLOR',
  'DEVELOPER'
]);

function recordPositionAudit(tid, actorUser, action, details) {
  try {
    const numericUid = Number.isInteger(Number(actorUser?.id)) && Number(actorUser.id) > 0 ? Number(actorUser.id) : null;
    prisma.auditLog.create({
      data: {
        tenantId: tid,
        userId: numericUid,
        module: 'INSTITUTIONAL_POSITIONS',
        action,
        details: String(details || '').slice(0, 500)
      }
    }).catch(() => { });
  } catch { }
}

function listPositions(tenantId, callerUser = null) {
  const tid = normalizeTenantId(tenantId);
  const store = readPersistentStore();
  const allPositions = Array.isArray(store.institutionalPositions) ? store.institutionalPositions : [];
  const allAssignments = Array.isArray(store.positionAssignments) ? store.positionAssignments : [];
  const allLogs = Array.isArray(store.positionWorkLogs) ? store.positionWorkLogs : [];

  const callerRole = String(callerUser?.role || '').toUpperCase();
  const redactHolderContacts = ['STUDENT', 'PARENT', 'ALUMNI'].includes(callerRole);

  const tenantPositions = allPositions.filter((p) => normalizeTenantId(p.tenantId) === tid);
  const tenantAssignments = allAssignments.filter((a) => normalizeTenantId(a.tenantId) === tid && a.status !== 'REVOKED');
  const tenantLogs = allLogs.filter((l) => normalizeTenantId(l.tenantId) === tid);

  return tenantPositions.map((pos) => {
    const rawHolders = tenantAssignments.filter((a) => String(a.positionId) === String(pos.id));
    const holders = redactHolderContacts
      ? rawHolders.map((h) => ({
          id: h.id,
          positionId: h.positionId,
          positionTitle: h.positionTitle,
          department: h.department,
          userName: h.userName,
          userBaseRole: h.userBaseRole,
          status: h.status
        }))
      : rawHolders;
    const logsCount = redactHolderContacts
      ? 0
      : tenantLogs.filter((l) => String(l.positionId) === String(pos.id)).length;
    return {
      ...pos,
      createdByEmail: redactHolderContacts ? undefined : pos.createdByEmail,
      holders,
      holderCount: rawHolders.length,
      workLogsCount: logsCount
    };
  });
}

function createPosition(tenantId, creatorUser, payload = {}) {
  const tid = normalizeTenantId(tenantId);
  const title = String(payload.title || '').trim();
  if (!title || title.length < 2) {
    throw new AppError('Position title is required (e.g., Assistant Headmaster, Vice Chancellor, Head of Department, Head of Academics).', 400);
  }

  const department = String(payload.department || 'General Institutional Leadership').trim();
  const category = String(payload.category || 'EXECUTIVE_LEADERSHIP').trim().toUpperCase();
  const reportsTo = String(payload.reportsTo || 'Headmaster / Chancellor').trim();
  const mandate = String(
    payload.mandate ||
    `Serve the institution officially in the capacity of ${title}, executing delegated governance, academic, or administrative responsibilities.`
  ).trim();
  const maxHolders = Math.max(1, Math.min(50, parseInt(payload.maxHolders || 5, 10) || 5));
  const capabilities = sanitizeCapabilities(payload.capabilities);
  const rawCode = payload.code ? sanitizeCode(payload.code) : `${sanitizeCode(title.slice(0, 12))}-${String(Date.now()).slice(-3)}`;

  const store = readPersistentStore();
  const existing = (store.institutionalPositions || []).find(
    (p) =>
      normalizeTenantId(p.tenantId) === tid &&
      (String(p.code || '').toUpperCase() === rawCode.toUpperCase() ||
        (String(p.title || '').trim().toLowerCase() === title.toLowerCase() &&
          String(p.department || '').trim().toLowerCase() === department.toLowerCase()))
  );
  if (existing) {
    throw new AppError(`An institutional position named "${title}" in "${department}" (or code ${rawCode}) already exists in this institution.`, 409);
  }

  const nowIso = new Date().toISOString();
  const creatorName = `${creatorUser?.firstName || ''} ${creatorUser?.lastName || ''}`.trim() || creatorUser?.email || 'Headmaster / Chancellor';
  const newPosition = {
    id: `pos_${tid}_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`,
    tenantId: tid,
    title,
    code: rawCode,
    category,
    department,
    reportsTo,
    mandate,
    maxHolders,
    capabilities,
    status: 'ACTIVE',
    createdById: creatorUser?.id || null,
    createdByName: creatorName,
    createdByEmail: creatorUser?.email || null,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  writePersistentStore((curr) => ({
    ...curr,
    institutionalPositions: [newPosition, ...(curr.institutionalPositions || [])]
  }));

  recordPositionAudit(tid, creatorUser, 'POSITION_CREATED', `${creatorName} created institutional position "${newPosition.title}" (${newPosition.code}) with ${newPosition.capabilities.length} capability scope(s).`);

  return {
    ...newPosition,
    holders: [],
    holderCount: 0,
    workLogsCount: 0
  };
}

function updatePosition(tenantId, positionId, payload = {}) {
  const tid = normalizeTenantId(tenantId);
  const store = readPersistentStore();
  const target = (store.institutionalPositions || []).find(
    (p) => String(p.id) === String(positionId) && normalizeTenantId(p.tenantId) === tid
  );
  if (!target) {
    throw new AppError(`Institutional position '${positionId}' was not found in your institution.`, 404);
  }

  const nextTitle = payload.title !== undefined ? String(payload.title || '').trim() : target.title;
  if (!nextTitle || nextTitle.length < 2) {
    throw new AppError('Position title must be at least 2 characters.', 400);
  }
  let nextStatus = target.status;
  if (payload.status !== undefined) {
    const cleanStatus = String(payload.status || '').trim().toUpperCase();
    if (!['ACTIVE', 'SUSPENDED'].includes(cleanStatus)) {
      throw new AppError(`Invalid position status '${cleanStatus}'. Allowed values: ACTIVE, SUSPENDED.`, 400);
    }
    nextStatus = cleanStatus;
  }

  const updatedPos = {
    ...target,
    title: nextTitle,
    code: payload.code !== undefined ? sanitizeCode(payload.code, nextTitle) : target.code,
    category: payload.category !== undefined ? String(payload.category).trim().toUpperCase() : target.category,
    department: payload.department !== undefined ? String(payload.department).trim() : target.department,
    reportsTo: payload.reportsTo !== undefined ? String(payload.reportsTo).trim() : target.reportsTo,
    mandate: payload.mandate !== undefined ? String(payload.mandate).trim() : target.mandate,
    maxHolders: payload.maxHolders !== undefined ? Math.max(1, Math.min(50, parseInt(payload.maxHolders, 10) || target.maxHolders || 5)) : (target.maxHolders || 5),
    capabilities: payload.capabilities !== undefined ? sanitizeCapabilities(payload.capabilities) : target.capabilities,
    status: nextStatus,
    updatedAt: new Date().toISOString()
  };

  writePersistentStore((curr) => ({
    ...curr,
    institutionalPositions: (curr.institutionalPositions || []).map((p) =>
      String(p.id) === String(positionId) && normalizeTenantId(p.tenantId) === tid ? updatedPos : p
    ),
    positionAssignments: (curr.positionAssignments || []).map((a) =>
      String(a.positionId) === String(positionId) && normalizeTenantId(a.tenantId) === tid
        ? { ...a, positionTitle: updatedPos.title, positionCode: updatedPos.code, department: updatedPos.department }
        : a
    )
  }));

  return updatedPos;
}

function deletePosition(tenantId, positionId) {
  const tid = normalizeTenantId(tenantId);
  const store = readPersistentStore();
  const exists = (store.institutionalPositions || []).some(
    (p) => String(p.id) === String(positionId) && normalizeTenantId(p.tenantId) === tid
  );
  if (!exists) {
    throw new AppError(`Institutional position '${positionId}' was not found.`, 404);
  }

  writePersistentStore((curr) => ({
    ...curr,
    institutionalPositions: (curr.institutionalPositions || []).filter(
      (p) => !(String(p.id) === String(positionId) && normalizeTenantId(p.tenantId) === tid)
    ),
    positionAssignments: (curr.positionAssignments || []).filter(
      (a) => !(String(a.positionId) === String(positionId) && normalizeTenantId(a.tenantId) === tid)
    )
  }));

  return { deleted: true, positionId };
}

async function listAssignableStaff(tenantId) {
  const tid = normalizeTenantId(tenantId);
  const staffMap = new Map();
  const ELIGIBLE_ROLES = new Set(['TEACHER', 'STAFF', 'HR', 'SECRETARY', 'ACCOUNTANT', 'ADMIN', 'SUPER_ADMIN']);

  try {
    const dbUsers = await prisma.user.findMany({
      where: {
        tenantId: tid,
        isDeleted: false,
        isActive: true
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        username: true,
        role: true,
        registrationProfile: {
          select: {
            phone: true,
            whatsappPhone: true
          }
        }
      },
      take: 300
    });
    for (const u of dbUsers || []) {
      const role = String(u.role || '').toUpperCase();
      if (!ELIGIBLE_ROLES.has(role) || role === 'DEVELOPER') continue;
      const emailKey = String(u.email || '').toLowerCase();
      if (!emailKey) continue;
      staffMap.set(emailKey, {
        id: u.id,
        firstName: u.firstName || '',
        lastName: u.lastName || '',
        fullName: `${u.firstName || ''} ${u.lastName || ''}`.trim() || emailKey,
        email: emailKey,
        role,
        phone: u.registrationProfile?.phone || u.registrationProfile?.whatsappPhone || ''
      });
    }
  } catch { }

  const store = readPersistentStore();
  const allStoreUsers = [
    ...(Array.isArray(store.registeredUsers) ? store.registeredUsers : []),
    ...(Array.isArray(store.users) ? store.users : [])
  ];
  for (const u of allStoreUsers) {
    if (normalizeTenantId(u.tenantId) !== tid) continue;
    const role = String(u.role || '').toUpperCase();
    const st = String(u.status || '').toUpperCase();
    if (!ELIGIBLE_ROLES.has(role) || role === 'DEVELOPER') continue;
    if (u.isDeleted || u.isLocked || u.isActive === false || u.isApproved === false || st === 'REJECTED' || st === 'PENDING_APPROVAL') continue;
    const emailKey = String(u.email || '').toLowerCase();
    if (!emailKey || staffMap.has(emailKey)) continue;
    staffMap.set(emailKey, {
      id: u.id,
      firstName: u.firstName || '',
      lastName: u.lastName || '',
      fullName: `${u.firstName || ''} ${u.lastName || ''}`.trim() || emailKey,
      email: emailKey,
      role,
      phone: u.phone || ''
    });
  }

  // Include main campus built-in staff for tenant 1 if not already present
  if (tid === 1) {
    const defaultStaff = [
      { id: 'usr_teacher_master', firstName: 'Sarah', lastName: 'Teacher', fullName: 'Sarah Teacher', email: 'teacher@gbs.com', role: 'TEACHER', phone: '+233-24-555-0192' },
      { id: 'usr_staff_master', firstName: 'Emma', lastName: 'Staff', fullName: 'Emma Staff', email: 'staff@gbs.com', role: 'STAFF', phone: '+233-24-555-0196' },
      { id: 'usr_hr_master', firstName: 'Grace', lastName: 'HR Officer', fullName: 'Grace HR Officer', email: 'hr@gbs.com', role: 'HR', phone: '+233-24-555-0197' },
      { id: 'usr_secretary_master', firstName: 'Evelyn', lastName: 'Secretary', fullName: 'Evelyn Secretary', email: 'secretary@gbs.com', role: 'SECRETARY', phone: '+233-24-555-0198' },
      { id: 'usr_accountant_master', firstName: 'David', lastName: 'Accountant', fullName: 'David Accountant', email: 'accountant@gbs.com', role: 'ACCOUNTANT', phone: '+233-24-555-0195' }
    ];
    for (const s of defaultStaff) {
      if (!staffMap.has(s.email)) staffMap.set(s.email, s);
    }
  }

  return Array.from(staffMap.values()).sort((a, b) => a.fullName.localeCompare(b.fullName));
}

async function appointHolder(tenantId, positionId, creatorUser, payload = {}) {
  const tid = normalizeTenantId(tenantId);
  const store = readPersistentStore();
  const pos = (store.institutionalPositions || []).find(
    (p) => String(p.id) === String(positionId) && normalizeTenantId(p.tenantId) === tid
  );
  if (!pos) {
    throw new AppError(`Institutional position '${positionId}' was not found in your institution.`, 404);
  }

  const activeHolders = (store.positionAssignments || []).filter(
    (a) => String(a.positionId) === String(pos.id) && normalizeTenantId(a.tenantId) === tid && a.status !== 'REVOKED'
  );
  if (activeHolders.length >= (pos.maxHolders || 5)) {
    throw new AppError(`Maximum number of officeholders (${pos.maxHolders || 5}) for "${pos.title}" has been reached.`, 409);
  }

  let targetUser = null;
  let provisionedAccount = false;

  if (payload.createNewAccount) {
    const firstName = String(payload.firstName || '').trim();
    const lastName = String(payload.lastName || '').trim();
    const cleanEmail = String(payload.email || '').trim().toLowerCase();
    const rawPassword = String(payload.password || '').trim();
    const phone = String(payload.phone || '').trim();
    const baseRole = normalizeBaseRole(payload.baseRole || 'STAFF');

    if (!firstName || !cleanEmail || !EMAIL_PATTERN.test(cleanEmail) || rawPassword.length < 6) {
      throw new AppError('First name, valid email address, and a password (at least 6 characters) are required to create and appoint a new officeholder.', 400);
    }
    const reservedDevEmail = String(process.env.DEVELOPER_EMAIL || '').trim().toLowerCase();
    if ((reservedDevEmail && cleanEmail === reservedDevEmail) || cleanEmail.endsWith('@developer.gbs.internal')) {
      throw new AppError('Reserved system account cannot be modified.', 403);
    }

    const emailInStore = (store.registeredUsers || []).some((u) => String(u.email || '').toLowerCase() === cleanEmail && !u.isDeleted);
    let emailInDb = false;
    try {
      const existingDb = await prisma.user.findUnique({ where: { email: cleanEmail } });
      if (existingDb && !existingDb.isDeleted) emailInDb = true;
    } catch { }
    if (emailInStore || emailInDb) {
      throw new AppError(`An account with email "${cleanEmail}" already exists. Select them from Existing Staff to appoint them to "${pos.title}".`, 409);
    }

    const passwordHash = await bcrypt.hash(rawPassword, 10);
    const usernameBase = cleanEmail.split('@')[0].replace(/[^a-z0-9_.-]/gi, '').slice(0, 24) || `officer_${Date.now().toString().slice(-4)}`;
    const uniqueUsername = `${usernameBase}_${Math.floor(100 + Math.random() * 899)}`;
    const schoolName = creatorUser?.tenant?.name || creatorUser?.schoolName || creatorUser?.institutionName || 'GBS Educational Institution';
    const tenantCode = creatorUser?.tenant?.code || creatorUser?.tenantCode || 'GBS-MAIN';

    let createdDbUser = null;
    try {
      createdDbUser = await prisma.user.create({
        data: {
          tenantId: tid,
          email: cleanEmail,
          username: uniqueUsername,
          password: passwordHash,
          role: baseRole,
          firstName,
          lastName: lastName || pos.title,
          isActive: true,
          isLocked: false,
          isDeleted: false
        }
      });
      if (createdDbUser && Number.isInteger(Number(createdDbUser.id))) {
        await prisma.userRegistrationProfile.create({
          data: {
            userId: Number(createdDbUser.id),
            tenantId: tid,
            role: baseRole,
            phone: phone || null,
            department: pos.department,
            verificationStatus: 'VERIFIED',
            verifiedAt: new Date()
          }
        }).catch(() => { });
      }
    } catch { }

    const userId = createdDbUser?.id || `usr_pos_${Date.now()}_${Math.floor(100 + Math.random() * 899)}`;
    const newStoreUser = {
      id: userId,
      tenantId: tid,
      tenantCode,
      schoolName,
      institutionName: schoolName,
      tenantName: schoolName,
      email: cleanEmail,
      username: uniqueUsername,
      passwordHash,
      password: passwordHash,
      role: baseRole,
      firstName,
      lastName: lastName || '',
      phone,
      department: pos.department,
      officialPositionTitle: pos.title,
      isActive: true,
      isApproved: true,
      isLocked: false,
      isDeleted: false,
      status: 'ACTIVE',
      verificationStatus: 'VERIFIED',
      approvedBy: creatorUser?.email || 'HEADMASTER',
      approvedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      tenant: {
        id: tid,
        name: schoolName,
        code: tenantCode,
        isActive: true,
        status: 'ACTIVE'
      }
    };

    writePersistentStore((curr) => ({
      ...curr,
      registeredUsers: [newStoreUser, ...(curr.registeredUsers || []).filter((u) => String(u.email || '').toLowerCase() !== cleanEmail)]
    }));

    targetUser = {
      id: userId,
      fullName: `${firstName} ${lastName}`.trim(),
      email: cleanEmail,
      role: baseRole,
      phone
    };
    provisionedAccount = true;
  } else {
    const cleanEmail = String(payload.email || '').trim().toLowerCase();
    const rawUserId = payload.userId !== undefined && payload.userId !== null ? String(payload.userId).trim() : '';
    if (!cleanEmail && !rawUserId) {
      throw new AppError('Please select a staff member or provide their email to appoint to this position.', 400);
    }

    const assignable = await listAssignableStaff(tid);
    const CANONICAL_ID_TO_EMAIL = {
      usr_teacher_master: 'teacher@gbs.com',
      usr_staff_master: 'staff@gbs.com',
      usr_hr_master: 'hr@gbs.com',
      usr_secretary_master: 'secretary@gbs.com',
      usr_accountant_master: 'accountant@gbs.com',
      usr_admin_master: 'admin@gbs.com'
    };
    let aliasEmail = CANONICAL_ID_TO_EMAIL[rawUserId] || '';
    if (!aliasEmail && rawUserId) {
      const storeUserById = [...(store.users || []), ...(store.registeredUsers || [])].find(
        (u) => normalizeTenantId(u.tenantId) === tid && String(u.id) === rawUserId && !u.isDeleted
      );
      if (storeUserById?.email) aliasEmail = String(storeUserById.email).trim().toLowerCase();
    }
    const found = assignable.find(
      (s) =>
        (cleanEmail && s.email === cleanEmail) ||
        (aliasEmail && s.email === aliasEmail) ||
        (rawUserId && String(s.id) === rawUserId)
    );
    if (!found) {
      throw new AppError('Selected staff member was not found among active approved personnel in your institution.', 404);
    }
    targetUser = found;
  }

  const alreadyHolding = activeHolders.find(
    (a) =>
      String(a.userEmail || '').toLowerCase() === String(targetUser.email || '').toLowerCase() ||
      (targetUser.id && String(a.userId) === String(targetUser.id))
  );
  if (alreadyHolding) {
    throw new AppError(`${targetUser.fullName} is already appointed to "${pos.title}".`, 409);
  }

  const nowIso = new Date().toISOString();
  const appointerName = `${creatorUser?.firstName || ''} ${creatorUser?.lastName || ''}`.trim() || creatorUser?.email || 'Headmaster / Chancellor';
  const assignment = {
    id: `asgn_${tid}_${Date.now()}_${Math.floor(100 + Math.random() * 899)}`,
    tenantId: tid,
    positionId: pos.id,
    positionTitle: pos.title,
    positionCode: pos.code,
    department: pos.department,
    userId: targetUser.id,
    userEmail: String(targetUser.email || '').toLowerCase(),
    userName: targetUser.fullName,
    userBaseRole: targetUser.role,
    userPhone: targetUser.phone || '',
    appointmentNotes: String(payload.appointmentNotes || `Officially appointed as ${pos.title} by ${appointerName}.`).trim(),
    appointedBy: appointerName,
    appointedByEmail: creatorUser?.email || null,
    appointedAt: nowIso,
    status: 'ACTIVE'
  };

  writePersistentStore((curr) => ({
    ...curr,
    positionAssignments: [assignment, ...(curr.positionAssignments || [])]
  }));

  recordPositionAudit(tid, creatorUser, 'POSITION_HOLDER_APPOINTED', `${appointerName} appointed ${assignment.userName} (${assignment.userEmail}) to "${pos.title}" (${pos.code}).`);

  return {
    assignment,
    position: pos,
    provisionedAccount
  };
}

function revokeAssignment(tenantId, assignmentId) {
  const tid = normalizeTenantId(tenantId);
  const store = readPersistentStore();
  const existing = (store.positionAssignments || []).find(
    (a) => String(a.id) === String(assignmentId) && normalizeTenantId(a.tenantId) === tid
  );
  if (!existing) {
    throw new AppError(`Position appointment '${assignmentId}' was not found.`, 404);
  }

  writePersistentStore((curr) => ({
    ...curr,
    positionAssignments: (curr.positionAssignments || []).map((a) =>
      String(a.id) === String(assignmentId) && normalizeTenantId(a.tenantId) === tid
        ? { ...a, status: 'REVOKED', revokedAt: new Date().toISOString() }
        : a
    )
  }));

  return { revoked: true, assignmentId };
}

/**
 * Resolves live active Headmaster-created positions & delegated capabilities for a user.
 * Called dynamically by auth.service (login) and auth.middleware (protect) so suspensions
 * or revocations take effect immediately.
 */
function getUserPositionContext(user) {
  if (!user || typeof user !== 'object') {
    return { assignedPositions: [], activePosition: null, delegatedCapabilities: [] };
  }
  const role = String(user.role || '').toUpperCase();
  if (role === 'DEVELOPER' || role === 'STUDENT' || role === 'PARENT' || role === 'ALUMNI') {
    return { assignedPositions: [], activePosition: null, delegatedCapabilities: [] };
  }

  const tid = normalizeTenantId(user.tenantId || user.tenant?.id || 1);
  const cleanEmail = String(user.email || '').trim().toLowerCase();
  const strUserId = user.id !== undefined && user.id !== null ? String(user.id) : '';

  const store = readPersistentStore();
  const positionsById = new Map();
  for (const p of (store.institutionalPositions || [])) {
    if (normalizeTenantId(p.tenantId) === tid && String(p.status || 'ACTIVE').toUpperCase() === 'ACTIVE') {
      positionsById.set(String(p.id), p);
    }
  }

  const matchedAssignments = (store.positionAssignments || []).filter((a) => {
    if (normalizeTenantId(a.tenantId) !== tid) return false;
    if (String(a.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') return false;
    if (!positionsById.has(String(a.positionId))) return false;
    const emailMatch = cleanEmail && String(a.userEmail || '').trim().toLowerCase() === cleanEmail;
    const idMatch = strUserId && String(a.userId || '') === strUserId;
    return Boolean(emailMatch || idMatch);
  });

  const assignedPositions = matchedAssignments.map((a) => {
    const pos = positionsById.get(String(a.positionId));
    return {
      assignmentId: a.id,
      positionId: pos.id,
      title: pos.title,
      code: pos.code,
      category: pos.category,
      department: pos.department,
      reportsTo: pos.reportsTo,
      mandate: pos.mandate,
      capabilities: Array.isArray(pos.capabilities) ? pos.capabilities : ['DEPARTMENT_WORKFLOW'],
      appointedBy: a.appointedBy,
      appointedAt: a.appointedAt,
      appointmentNotes: a.appointmentNotes
    };
  });

  const capabilitySet = new Set();
  for (const ap of assignedPositions) {
    for (const cap of ap.capabilities) {
      if (VALID_CAPABILITY_IDS.has(cap)) capabilitySet.add(cap);
    }
  }

  return {
    assignedPositions,
    activePosition: assignedPositions[0] || null,
    delegatedCapabilities: Array.from(capabilitySet)
  };
}

/**
 * Checks whether an authenticated position holder's Headmaster-granted capabilities
 * authorize a specific institutional API request.
 * Strictly NEVER grants access to Developer Control Center or Clinic-exclusive medical routes.
 */
function hasDelegatedCapabilityForRequest(req) {
  const caps = Array.isArray(req?.user?.delegatedCapabilities) ? req.user.delegatedCapabilities : [];
  if (caps.length === 0) return false;

  const url = String(req.originalUrl || req.url || '').split('?')[0].toLowerCase();
  const method = String(req.method || 'GET').toUpperCase();

  // Absolute non-negotiable security boundaries
  if (
    url.includes('/dev-control') ||
    url.includes('/developer-control-center') ||
    url.includes('/clinic') ||
    url.includes('/health-clinic') ||
    url.includes('/infrastructure') ||
    url.includes('/shards') ||
    url.includes('/dr-failover')
  ) {
    return false;
  }

  // Never allow delegated position holders to delete users/tenants or create/modify/appoint/delete positions themselves
  const isPositionManagementRoute =
    (url.startsWith('/api/v1/positions') || url.startsWith('/api/v1/institutional-positions')) &&
    !url.includes('/work-logs') &&
    !url.includes('/my-office') &&
    !url.includes('/catalog');
  if (
    (method === 'DELETE' && (url.includes('/users') || url.includes('/positions') || url.includes('/tenants'))) ||
    (isPositionManagementRoute && method !== 'GET')
  ) {
    return false;
  }

  for (const cap of caps) {
    const rules = CAPABILITY_ROUTE_RULES[cap];
    if (!Array.isArray(rules)) continue;
    for (const rule of rules) {
      if (url.startsWith(rule.prefix) && rule.methods.includes(method)) {
        return true;
      }
    }
  }
  return false;
}

function listWorkLogs(tenantId, { positionId = null, user = null } = {}) {
  const tid = normalizeTenantId(tenantId);
  const store = readPersistentStore();
  let logs = (store.positionWorkLogs || []).filter((l) => normalizeTenantId(l.tenantId) === tid);

  const role = String(user?.role || '').toUpperCase();
  const isExecutive = EXECUTIVE_HEAD_ROLES.has(role) ||
    (Array.isArray(user?.delegatedCapabilities) && user.delegatedCapabilities.includes('EXECUTIVE_DELEGATION'));

  // ALWAYS enforce non-executive privacy scoping BEFORE applying any optional ?positionId= filter
  if (!isExecutive && user) {
    const myPosIds = new Set((user.assignedPositions || []).map((p) => String(p.positionId)));
    const myEmail = String(user.email || '').toLowerCase();
    logs = logs.filter(
      (l) => myPosIds.has(String(l.positionId)) || (myEmail && String(l.authorEmail || '').toLowerCase() === myEmail)
    );
  }

  if (positionId) {
    logs = logs.filter((l) => String(l.positionId) === String(positionId));
  }

  return logs.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
}

function createWorkLog(tenantId, user, payload = {}) {
  const tid = normalizeTenantId(tenantId);
  const title = String(payload.title || '').trim();
  const summary = String(payload.summary || payload.details || '').trim();
  if (!title || !summary) {
    throw new AppError('Title and detailed report/directive summary are required.', 400);
  }

  const entryType = String(payload.entryType || 'OFFICIAL_REPORT').trim().toUpperCase();
  if (!VALID_WORK_LOG_ENTRY_TYPES.has(entryType)) {
    throw new AppError(`Invalid entryType '${entryType}'.`, 400);
  }
  const priority = String(payload.priority || 'NORMAL').trim().toUpperCase();
  if (!VALID_WORK_LOG_PRIORITIES.has(priority)) {
    throw new AppError(`Invalid priority '${priority}'.`, 400);
  }

  const role = String(user?.role || '').toUpperCase();
  const isHeadmaster = EXECUTIVE_HEAD_ROLES.has(role);
  const assigned = Array.isArray(user?.assignedPositions) ? user.assignedPositions : [];

  let chosenPosition = null;
  if (payload.positionId) {
    chosenPosition = assigned.find((p) => String(p.positionId) === String(payload.positionId)) || null;
    if (!chosenPosition && isHeadmaster) {
      const store = readPersistentStore();
      const foundPos = (store.institutionalPositions || []).find(
        (p) => String(p.id) === String(payload.positionId) && normalizeTenantId(p.tenantId) === tid
      );
      if (foundPos) {
        chosenPosition = { positionId: foundPos.id, title: foundPos.title, department: foundPos.department, code: foundPos.code };
      }
    }
  } else if (assigned.length > 0) {
    chosenPosition = assigned[0];
  }

  if (!chosenPosition && !isHeadmaster) {
    throw new AppError('You must hold an active Headmaster-created institutional position to submit position directives or reports.', 403);
  }

  const nowIso = new Date().toISOString();
  const authorName = `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.email || 'Institutional Officer';
  const logEntry = {
    id: `plog_${tid}_${Date.now()}_${Math.floor(100 + Math.random() * 899)}`,
    tenantId: tid,
    positionId: chosenPosition?.positionId || 'OFFICE_OF_HEADMASTER',
    positionTitle: chosenPosition?.title || 'Office of the Headmaster / Chancellor',
    positionCode: chosenPosition?.code || 'HM-EXEC',
    department: chosenPosition?.department || 'Central Administration',
    entryType,
    priority,
    title,
    summary,
    targetAudience: String(payload.targetAudience || 'Headmaster / Chancellor').trim(),
    authorId: user?.id || null,
    authorName,
    authorEmail: String(user?.email || '').toLowerCase(),
    authorBaseRole: role,
    status: isHeadmaster ? 'ENDORSED' : 'SUBMITTED',
    headmasterRemark: isHeadmaster ? 'Issued directly from Office of the Headmaster / Chancellor.' : null,
    reviewedBy: isHeadmaster ? authorName : null,
    reviewedAt: isHeadmaster ? nowIso : null,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  writePersistentStore((curr) => ({
    ...curr,
    positionWorkLogs: [logEntry, ...(curr.positionWorkLogs || [])].slice(0, 500)
  }));

  return logEntry;
}

function reviewWorkLog(tenantId, logId, reviewerUser, payload = {}) {
  const tid = normalizeTenantId(tenantId);
  const store = readPersistentStore();
  const target = (store.positionWorkLogs || []).find(
    (l) => String(l.id) === String(logId) && normalizeTenantId(l.tenantId) === tid
  );
  if (!target) {
    throw new AppError(`Position report/directive '${logId}' was not found.`, 404);
  }

  const nextStatus = String(payload.status || 'ENDORSED').trim().toUpperCase();
  if (!['SUBMITTED', 'ENDORSED', 'IN_PROGRESS', 'COMPLETED', 'REVISION_REQUESTED'].includes(nextStatus)) {
    throw new AppError('Invalid review status.', 400);
  }

  const reviewerName = `${reviewerUser?.firstName || ''} ${reviewerUser?.lastName || ''}`.trim() || reviewerUser?.email || 'Headmaster / Chancellor';
  const nowIso = new Date().toISOString();
  const updated = {
    ...target,
    status: nextStatus,
    headmasterRemark: payload.headmasterRemark !== undefined ? String(payload.headmasterRemark).trim() : target.headmasterRemark,
    reviewedBy: reviewerName,
    reviewedAt: nowIso,
    updatedAt: nowIso
  };

  writePersistentStore((curr) => ({
    ...curr,
    positionWorkLogs: (curr.positionWorkLogs || []).map((l) =>
      String(l.id) === String(logId) && normalizeTenantId(l.tenantId) === tid ? updated : l
    )
  }));

  return updated;
}

module.exports = {
  POSITION_CAPABILITIES,
  POSITION_PRESETS,
  getCatalog,
  listPositions,
  createPosition,
  updatePosition,
  deletePosition,
  listAssignableStaff,
  appointHolder,
  revokeAssignment,
  getUserPositionContext,
  hasDelegatedCapabilityForRequest,
  listWorkLogs,
  createWorkLog,
  reviewWorkLog
};

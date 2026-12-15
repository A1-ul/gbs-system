'use strict';

const prisma = require('../../core/database/prisma.client');
const { readPersistentStore, writePersistentStore } = require('../../core/database/persistentStore');
const { AppError } = require('../../middleware/error.middleware');
const logger = require('../../utils/logger') || console;

const STARTER_PHARMACY_INVENTORY = (tenantId) => [
  { id: `med_para_${tenantId}`, tenantId, itemName: 'Paracetamol 500mg Tablets', category: 'ANALGESIC', quantity: 250, reorderLevel: 40, unit: 'tablets' },
  { id: `med_ors_${tenantId}`, tenantId, itemName: 'Oral Rehydration Salts (ORS)', category: 'HYDRATION', quantity: 120, reorderLevel: 25, unit: 'sachets' },
  { id: `med_aid_${tenantId}`, tenantId, itemName: 'Sterile First-Aid Dressing & Antiseptic Kit', category: 'WOUND_CARE', quantity: 80, reorderLevel: 15, unit: 'kits' },
  { id: `med_asthma_${tenantId}`, tenantId, itemName: 'Salbutamol Rescue Inhaler', category: 'RESPIRATORY', quantity: 18, reorderLevel: 5, unit: 'inhalers' },
  { id: `med_anti_${tenantId}`, tenantId, itemName: 'Cetirizine Antihistamine 10mg', category: 'ALLERGY', quantity: 140, reorderLevel: 30, unit: 'tablets' },
  { id: `med_mal_${tenantId}`, tenantId, itemName: 'Artemether/Lumefantrine First-Line Pack', category: 'ANTIMALARIAL', quantity: 45, reorderLevel: 12, unit: 'packs' }
];

function resolveTidStr(req) {
  return String(parseInt(req?.tenantId || req?.user?.tenantId || '1', 10) || 1);
}

function normalizeEmail(v) {
  return String(v || '').trim().toLowerCase();
}

// Strictly ONLY School Doctors & Nurses operate the School Clinic Dashboard
const CLINIC_OPERATOR_ROLES = new Set(['CLINIC_DOCTOR', 'CLINIC_NURSE', 'DOCTOR', 'NURSE', 'CLINIC']);

function isClinicOperatorRole(role) {
  return CLINIC_OPERATOR_ROLES.has(String(role || '').trim().toUpperCase());
}

async function resolveCallerIdentity(tidNum, user) {
  const ids = new Set();
  const emails = new Set();
  const names = new Set();
  if (!user) return { ids, emails, names };

  const rawId = String(user.id || '').trim();
  if (rawId) ids.add(rawId);
  const email = normalizeEmail(user.email);
  if (email) emails.add(email);
  const fullName = `${user.firstName || ''} ${user.lastName || ''}`.trim().toLowerCase();
  if (fullName) names.add(fullName);

  if (email) {
    try {
      const dbUser = await prisma.user.findFirst({
        where: { tenantId: tidNum, email, isDeleted: false },
        select: { id: true, firstName: true, lastName: true }
      });
      if (dbUser) {
        ids.add(String(dbUser.id));
        const dbFull = `${dbUser.firstName || ''} ${dbUser.lastName || ''}`.trim().toLowerCase();
        if (dbFull) names.add(dbFull);
      }
    } catch { }
  }
  return { ids, emails, names };
}

function matchesCallerIdentity(profileRecord, user, resolvedSelf = null) {
  if (!profileRecord || !user) return false;
  const recEmail = normalizeEmail(profileRecord.email);
  const recId = String(profileRecord.personId || '').trim();
  const recName = String(profileRecord.fullName || '').trim().toLowerCase();

  if (resolvedSelf) {
    if (recEmail && resolvedSelf.emails.has(recEmail)) return true;
    if (recId && resolvedSelf.ids.has(recId)) return true;
    if (recName && resolvedSelf.names.has(recName)) return true;
  }

  const callerEmail = normalizeEmail(user.email);
  const callerId = String(user.id || '').trim();
  const callerName = `${user.firstName || ''} ${user.lastName || ''}`.trim().toLowerCase();

  if (callerEmail && recEmail && recEmail === callerEmail) return true;
  if (callerId && recId && recId === callerId) return true;
  if (callerName && recName && recName === callerName) return true;
  return false;
}

async function resolveParentLinkedWards(tidNum, user) {
  const ids = new Set();
  const emails = new Set();
  const names = new Set();
  const parentIds = new Set();
  const pid = parseInt(user?.id, 10);
  if (Number.isInteger(pid) && pid > 0) parentIds.add(pid);

  const callerEmail = normalizeEmail(user?.email);
  if (callerEmail) {
    try {
      const dbParent = await prisma.user.findFirst({
        where: { tenantId: tidNum, email: callerEmail, isDeleted: false },
        select: { id: true }
      });
      if (dbParent?.id) parentIds.add(dbParent.id);
    } catch { }
  }

  if (parentIds.size === 0) return { ids, emails, names };
  try {
    const links = await prisma.parentStudentLink.findMany({
      where: { tenantId: tidNum, parentId: { in: Array.from(parentIds) } },
      include: { student: { select: { id: true, email: true, firstName: true, lastName: true } } }
    });
    for (const l of links) {
      if (l.studentId) ids.add(String(l.studentId));
      if (l.student?.email) emails.add(normalizeEmail(l.student.email));
      const full = `${l.student?.firstName || ''} ${l.student?.lastName || ''}`.trim().toLowerCase();
      if (full) names.add(full);
    }
  } catch { }
  return { ids, emails, names };
}

function matchesParentWardProfile(profileRecord, user, linkedWards = null) {
  if (!profileRecord || !user) return false;
  if (linkedWards) {
    const pid = String(profileRecord.personId || '').trim();
    const pEmail = normalizeEmail(profileRecord.email);
    const pName = String(profileRecord.fullName || '').trim().toLowerCase();
    if (pid && linkedWards.ids.has(pid)) return true;
    if (pEmail && linkedWards.emails.has(pEmail)) return true;
    if (pName && linkedWards.names.has(pName)) return true;
  }
  const callerEmail = normalizeEmail(user.email);
  const callerPhone = String(user.phone || '').replace(/\D+/g, '');
  const emergencyPhone = String(profileRecord.emergencyContactPhone || '').replace(/\D+/g, '');
  if (callerEmail && normalizeEmail(profileRecord.email) === callerEmail) return true;
  if (callerPhone.length >= 6 && emergencyPhone && emergencyPhone.includes(callerPhone.slice(-8))) return true;
  return false;
}

/**
 * Automatically creates or updates a Student / Teacher / Staff Admission Medical Profile.
 * Safe non-throwing integration hook for Admissions, Auth Registration, and Clinic Intake.
 */
function syncAdmissionMedicalProfile(tenantId, payload = {}) {
  try {
    const tid = String(parseInt(tenantId || '1', 10) || 1);
    const fullName = String(
      payload.fullName ||
      `${payload.firstName || ''} ${payload.lastName || ''}`.trim() ||
      payload.studentName ||
      payload.teacherName ||
      ''
    ).trim();
    const email = normalizeEmail(payload.email || payload.studentEmail);
    const personRole = String(payload.personRole || payload.role || 'STUDENT').trim().toUpperCase();
    const personId = String(payload.personId || payload.userId || email || `MED-${Date.now()}`).trim();

    if (!fullName && !email) return null;

    let savedRecord = null;
    writePersistentStore((curr) => {
      const existingList = Array.isArray(curr.schoolClinicProfiles) ? curr.schoolClinicProfiles : [];
      const idx = existingList.findIndex(
        (p) =>
          String(p.tenantId || '1') === tid &&
          ((email && normalizeEmail(p.email) === email) ||
            (personId && String(p.personId) === personId) ||
            (fullName && String(p.fullName || '').toLowerCase() === fullName.toLowerCase()))
      );

      const now = new Date().toISOString();
      const baseExisting = idx >= 0 ? existingList[idx] : {};

      savedRecord = {
        id: baseExisting.id || `CLP-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        tenantId: tid,
        personId: baseExisting.personId || personId,
        personRole: payload.personRole ? personRole : (baseExisting.personRole || personRole),
        fullName: fullName || baseExisting.fullName || email,
        email: email || baseExisting.email || null,
        phone: payload.phone || baseExisting.phone || null,
        admissionNumber:
          payload.admissionNumber ||
          payload.applicationNumber ||
          payload.employeeId ||
          baseExisting.admissionNumber ||
          `${personRole === 'TEACHER' ? 'TCH' : personRole === 'STAFF' ? 'STF' : 'ADM'}-${String(Date.now()).slice(-6)}`,
        classOrDepartment:
          payload.classOrDepartment ||
          payload.targetClassName ||
          payload.department ||
          payload.className ||
          baseExisting.classOrDepartment ||
          (personRole === 'TEACHER' ? 'Academic Faculty' : personRole === 'STAFF' ? 'Campus Operations' : 'Enrolled Class'),
        admissionDate: payload.admissionDate || baseExisting.admissionDate || now.slice(0, 10),
        bloodGroup: payload.bloodGroup || baseExisting.bloodGroup || 'Pending Screening',
        genotype: payload.genotype || baseExisting.genotype || 'Pending Screening',
        allergies: payload.allergies || baseExisting.allergies || 'None Reported',
        chronicConditions: payload.chronicConditions || payload.medicalNotes || baseExisting.chronicConditions || 'None Reported',
        immunizationStatus: payload.immunizationStatus || baseExisting.immunizationStatus || 'Verified at Admission',
        nhisNumber: payload.nhisNumber || baseExisting.nhisNumber || '',
        emergencyContactName: payload.emergencyContactName || payload.guardianName || baseExisting.emergencyContactName || 'Parent / Next of Kin',
        emergencyContactPhone: payload.emergencyContactPhone || payload.guardianPhone || payload.phone || baseExisting.emergencyContactPhone || '',
        medicalClearanceStatus: payload.medicalClearanceStatus || baseExisting.medicalClearanceStatus || 'CLEARED',
        sourceSystem: payload.sourceSystem || baseExisting.sourceSystem || 'INSTITUTIONAL_ADMISSION',
        registeredAt: baseExisting.registeredAt || now,
        updatedAt: now
      };

      const nextList = [...existingList];
      if (idx >= 0) {
        nextList[idx] = savedRecord;
      } else {
        nextList.unshift(savedRecord);
      }
      return { ...curr, schoolClinicProfiles: nextList.slice(0, 2000) };
    });

    return savedRecord;
  } catch (err) {
    if (logger.warn) logger.warn(`Clinic profile sync warning: ${err.message}`);
    return null;
  }
}

const VALID_MEDICAL_CLEARANCES = new Set([
  'CLEARED',
  'MONITORING',
  'UNDER_OBSERVATION',
  'RESTRICTED',
  'EXCUSED',
  'REFERRED_EXTERNAL_HOSPITAL'
]);

const VALID_CLINIC_PATIENT_ROLES = new Set([
  'STUDENT', 'TEACHER', 'LECTURER', 'STAFF',
  'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR',
  'HR', 'ACCOUNTANT', 'SECRETARY',
  'CLINIC_DOCTOR', 'CLINIC_NURSE', 'DOCTOR', 'NURSE', 'ALUMNI'
]);

const VALID_TRANSPORT_MODES = new Set([
  'SCHOOL_AMBULANCE',
  'EXTERNAL_AMBULANCE',
  'SCHOOL_VEHICLE',
  'PARENT_PICKUP'
]);

async function upsertClinicProfile(req) {
  const tidStr = resolveTidStr(req);
  const body = { ...(req.body || {}) };
  const fullName = String(
    body.fullName || `${body.firstName || ''} ${body.lastName || ''}`.trim() || body.studentName || body.teacherName || ''
  ).trim();
  const email = normalizeEmail(body.email || body.studentEmail);
  if (!fullName && !email) {
    throw new AppError('Full Name or Email is required to save a medical registration profile.', 400);
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Please provide a valid email address for the medical profile.', 400);
  }
  if (body.medicalClearanceStatus !== undefined && String(body.medicalClearanceStatus).trim() !== '') {
    const clr = String(body.medicalClearanceStatus).trim().toUpperCase();
    if (!VALID_MEDICAL_CLEARANCES.has(clr)) {
      throw new AppError(`Invalid medical clearance status '${clr}'.`, 400);
    }
    body.medicalClearanceStatus = clr;
  }
  if (body.personRole !== undefined && String(body.personRole).trim() !== '') {
    const r = String(body.personRole).trim().toUpperCase();
    if (!VALID_CLINIC_PATIENT_ROLES.has(r)) {
      throw new AppError(`Invalid patient campus role '${r}'.`, 400);
    }
    body.personRole = r;
  }

  const profile = syncAdmissionMedicalProfile(tidStr, body);
  if (!profile) {
    throw new AppError('Unable to save medical registration profile.', 400);
  }
  await logClinicAuditNonPhi(tidStr, req, 'CLINIC_PROFILE_UPSERTED', `Saved medical profile ${profile.id} (role=${profile.personRole})`);
  return profile;
}

/**
 * Merges Clinic Medical Profiles with ALL admitted students and registered teachers/staff across PG & JSON Store
 */
async function listClinicProfiles(req) {
  const tidStr = resolveTidStr(req);
  const tidNum = parseInt(tidStr, 10) || 1;
  const store = readPersistentStore();

  const profileMap = new Map();
  const addOrMergeProfile = (rec) => {
    const key = normalizeEmail(rec.email) || `${rec.personRole}_${String(rec.fullName || rec.personId).toLowerCase()}`;
    if (!key) return;
    if (!profileMap.has(key)) {
      profileMap.set(key, rec);
    }
  };

  // 1. Explicit clinic profiles saved for this tenant
  (store.schoolClinicProfiles || [])
    .filter((p) => String(p.tenantId || '1') === tidStr)
    .forEach(addOrMergeProfile);

  // 2. Registered & approved Users (Students + Teachers + Staff) from persistent store
  const storeUsers = [
    ...(Array.isArray(store.registeredUsers) ? store.registeredUsers : []),
    ...(Array.isArray(store.users) ? store.users : []),
    ...(Array.isArray(store.staffAccounts) ? store.staffAccounts : [])
  ].filter(
    (u) =>
      u &&
      !u.isDeleted &&
      String(u.tenantId || '1') === tidStr &&
      ['STUDENT', 'TEACHER', 'STAFF', 'HR', 'ACCOUNTANT', 'SECRETARY', 'ADMIN', 'SUPER_ADMIN', 'CLINIC_DOCTOR', 'CLINIC_NURSE'].includes(String(u.role || '').toUpperCase())
  );

  storeUsers.forEach((u) => {
    const email = normalizeEmail(u.email);
    const key = email || `${u.role}_${String(`${u.firstName || ''} ${u.lastName || ''}`).trim().toLowerCase()}`;
    if (!profileMap.has(key)) {
      addOrMergeProfile({
        id: `auto_usr_${u.id || Date.now()}`,
        tenantId: tidStr,
        personId: String(u.id || email),
        personRole: String(u.role || 'STUDENT').toUpperCase(),
        fullName: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.name || u.email,
        email: u.email || null,
        phone: u.phone || null,
        admissionNumber: u.admissionNumber || u.employeeId || `REG-${String(u.id || '').slice(-4) || '001'}`,
        classOrDepartment: u.department || u.className || u.level || (String(u.role).toUpperCase() === 'TEACHER' ? 'Academic Faculty' : 'Enrolled Roster'),
        admissionDate: (u.createdAt || new Date().toISOString()).slice(0, 10),
        bloodGroup: u.bloodGroup || 'Pending Screening',
        genotype: u.genotype || 'Pending Screening',
        allergies: u.allergies || 'None Reported',
        chronicConditions: u.medicalNotes || 'None Reported',
        immunizationStatus: 'Recorded in Admission Portal',
        nhisNumber: u.nhisNumber || '',
        emergencyContactName: u.emergencyContactName || 'Parent / Next of Kin',
        emergencyContactPhone: u.emergencyContactPhone || u.phone || '',
        medicalClearanceStatus: 'CLEARED',
        sourceSystem: 'USER_REGISTRATION',
        registeredAt: u.createdAt || new Date().toISOString()
      });
    }
  });

  // 3. Prisma database users + admission applications when PostgreSQL is active
  try {
    const dbUsers = await prisma.user.findMany({
      where: {
        tenantId: tidNum,
        isDeleted: false,
        role: { in: ['STUDENT', 'TEACHER', 'STAFF', 'HR', 'ACCOUNTANT', 'SECRETARY', 'ADMIN', 'SUPER_ADMIN', 'CLINIC_DOCTOR', 'CLINIC_NURSE'] }
      },
      include: { registrationProfile: true }
    }).catch(() => []);
    dbUsers.forEach((u) => {
      const rp = u.registrationProfile || {};
      const key = normalizeEmail(u.email) || `db_${u.id}`;
      if (!profileMap.has(key)) {
        const deptFallback = u.role === 'TEACHER'
          ? 'Academic Faculty'
          : ['CLINIC_DOCTOR', 'CLINIC_NURSE', 'DOCTOR', 'NURSE', 'CLINIC'].includes(String(u.role || '').toUpperCase())
            ? 'School Clinic (Medical)'
            : ['ADMIN', 'SUPER_ADMIN'].includes(String(u.role || '').toUpperCase())
              ? 'School Administration'
              : u.role === 'HR'
                ? 'Human Resources'
                : u.role === 'ACCOUNTANT'
                  ? 'Finance & Accounts'
                  : u.role === 'SECRETARY'
                    ? 'Front Office & Secretariat'
                    : u.role === 'STAFF'
                      ? 'Campus Operations'
                      : 'Enrolled Student';
        addOrMergeProfile({
          id: `db_usr_${u.id}`,
          tenantId: tidStr,
          personId: String(u.id),
          personRole: u.role,
          fullName: `${u.firstName || ''} ${u.lastName || ''}`.trim(),
          email: u.email,
          phone: rp.phone || u.phone || null,
          admissionNumber: rp.employeeId || `GBS-${u.id}`,
          classOrDepartment: rp.department || deptFallback,
          admissionDate: new Date(u.createdAt || Date.now()).toISOString().slice(0, 10),
          bloodGroup: rp.bloodGroup || 'Pending Screening',
          genotype: 'Pending Screening',
          allergies: 'None Reported',
          chronicConditions: rp.medicalNotes || 'None Reported',
          immunizationStatus: 'Recorded at Registration',
          nhisNumber: '',
          emergencyContactName: rp.emergencyContactName || 'Parent / Guardian',
          emergencyContactPhone: rp.emergencyContactPhone || rp.phone || '',
          medicalClearanceStatus: 'CLEARED',
          sourceSystem: 'PRISMA_DIRECTORY',
          registeredAt: u.createdAt
        });
      }
    });

    const dbAdmissions = await prisma.admissionApplication.findMany({
      where: { tenantId: tidNum }
    }).catch(() => []);
    dbAdmissions.forEach((app) => {
      const fullName = `${app.studentFirstName || ''} ${app.studentLastName || ''}`.trim();
      const email = normalizeEmail(app.guardianEmail);
      const key = `${email || 'adm'}_${fullName.toLowerCase()}`;
      if (!profileMap.has(key)) {
        addOrMergeProfile({
          id: `adm_${app.id}`,
          tenantId: tidStr,
          personId: String(app.enrolledUserId || app.id),
          personRole: 'STUDENT',
          fullName,
          email: app.guardianEmail || null,
          phone: app.guardianPhone || null,
          admissionNumber: app.applicationNumber,
          classOrDepartment: `Grade ${app.targetGradeLevel || 10} (${app.stage})`,
          admissionDate: new Date(app.enrolledAt || app.createdAt || Date.now()).toISOString().slice(0, 10),
          bloodGroup: 'Pending Screening',
          genotype: 'Pending Screening',
          allergies: 'None Reported',
          chronicConditions: 'None Reported',
          immunizationStatus: `Admission ${app.stage}`,
          nhisNumber: '',
          emergencyContactName: app.guardianName || 'Parent / Guardian',
          emergencyContactPhone: app.guardianPhone || '',
          medicalClearanceStatus: 'CLEARED',
          sourceSystem: 'ADMISSIONS_PIPELINE',
          registeredAt: app.createdAt
        });
      }
    });
  } catch { }

  const allProfiles = Array.from(profileMap.values());
  const role = String(req.user?.role || '').toUpperCase();
  if (isClinicOperatorRole(role)) {
    return allProfiles;
  }

  // Strictly personal read-only health status visibility for all non-Clinic roles (never expose school-wide clinic operations or unlinked students)
  if (role === 'PARENT') {
    const linkedWards = await resolveParentLinkedWards(tidNum, req.user);
    return allProfiles.filter((p) => matchesParentWardProfile(p, req.user, linkedWards));
  }

  const resolvedSelf = await resolveCallerIdentity(tidNum, req.user);
  const ownMatches = allProfiles.filter((p) => matchesCallerIdentity(p, req.user, resolvedSelf));
  if (ownMatches.length > 0) return ownMatches;
  if (req.user) {
    return [
      {
        id: `self_${req.user.id || 'user'}`,
        tenantId: tidStr,
        personId: String(req.user.id || ''),
        personRole: role || 'USER',
        fullName: `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() || req.user.email || 'Authenticated User',
        email: req.user.email || null,
        phone: req.user.phone || null,
        admissionNumber: req.user.admissionNumber || req.user.employeeId || 'SELF-PROFILE',
        classOrDepartment: req.user.department || req.user.className || 'Personal Health File',
        admissionDate: new Date().toISOString().slice(0, 10),
        bloodGroup: req.user.bloodGroup || 'Pending Screening',
        genotype: req.user.genotype || 'Pending Screening',
        allergies: req.user.allergies || 'None Reported',
        chronicConditions: req.user.medicalNotes || 'None Reported',
        immunizationStatus: 'Personal Health File',
        nhisNumber: req.user.nhisNumber || '',
        emergencyContactName: req.user.emergencyContactName || 'Parent / Next of Kin',
        emergencyContactPhone: req.user.emergencyContactPhone || req.user.phone || '',
        medicalClearanceStatus: 'CLEARED',
        sourceSystem: 'PERSONAL_SELF_HEALTH'
      }
    ];
  }
  return [];
}

async function listClinicVisits(req) {
  const tidStr = resolveTidStr(req);
  const store = readPersistentStore();
  let visits = (store.schoolClinicVisits || []).filter((v) => String(v.tenantId || '1') === tidStr);

  const role = String(req.user?.role || '').toUpperCase();
  const isClinicOperatorView = isClinicOperatorRole(role);
  const callerEmail = normalizeEmail(req.user?.email);
  const callerPhoneDigits = String(req.user?.phone || '').replace(/\D+/g, '');

  if (!isClinicOperatorView) {
    if (role === 'PARENT') {
      const linkedWards = await resolveParentLinkedWards(parseInt(tidStr, 10) || 1, req.user);
      visits = visits.filter((v) => {
        if (v.patientRole !== 'STUDENT') return false;
        if (v.patientId && linkedWards.ids.has(String(v.patientId))) return true;
        if (v.patientEmail && linkedWards.emails.has(normalizeEmail(v.patientEmail))) return true;
        if (v.patientName && linkedWards.names.has(String(v.patientName).trim().toLowerCase())) return true;
        if (callerEmail && normalizeEmail(v.guardianEmail) === callerEmail) return true;
        const emDigits = String(v.emergencyPhone || '').replace(/\D+/g, '');
        return callerPhoneDigits.length >= 6 && emDigits.includes(callerPhoneDigits.slice(-8));
      });
    } else {
      const resolvedSelf = await resolveCallerIdentity(parseInt(tidStr, 10) || 1, req.user);
      visits = visits.filter((v) =>
        matchesCallerIdentity(
          { email: v.patientEmail, personId: v.patientId, fullName: v.patientName },
          req.user,
          resolvedSelf
        )
      );
    }
  }

  const activeSickbay = visits.filter((v) => v.disposition === 'ADMITTED_TO_SICKBAY' && !v.dischargedAt);

  if (!isClinicOperatorView) {
    return {
      ownHealthOnly: true,
      readOnly: true,
      visits,
      summary: null
    };
  }

  const profiles = await listClinicProfiles(req);
  const inventory = await listInventoryInternal(tidStr, store);

  return {
    ownHealthOnly: false,
    visits,
    summary: {
      ownHealthOnly: false,
      totalRegisteredProfiles: profiles.length,
      studentMedicalProfiles: profiles.filter((p) => p.personRole === 'STUDENT').length,
      teacherAndStaffMedicalProfiles: profiles.filter((p) => p.personRole !== 'STUDENT').length,
      totalClinicVisits: visits.length,
      studentVisits: visits.filter((v) => v.patientRole === 'STUDENT').length,
      teacherAndStaffVisits: visits.filter((v) => v.patientRole !== 'STUDENT').length,
      activeSickbayCount: activeSickbay.length,
      activeSickbayPatients: activeSickbay.map((s) => ({
        id: s.id,
        patientName: s.patientName,
        patientRole: s.patientRole,
        classOrDepartment: s.classOrDepartment,
        diagnosis: s.diagnosis,
        admittedAt: s.admittedAt || s.createdAt
      })),
      lowStockItemsCount: inventory.filter((m) => Number(m.quantity) <= Number(m.reorderLevel)).length
    }
  };
}

function logClinicAuditNonPhi(tidStr, req, action, details) {
  const tidNum = parseInt(tidStr, 10) || 1;
  const uid = Number.isInteger(Number(req?.user?.id)) ? Number(req.user.id) : null;
  return prisma.auditLog.create({
    data: {
      tenantId: tidNum,
      userId: uid,
      module: 'CLINIC',
      action,
      details
    }
  }).catch(() => {});
}

function listInventoryInternal(tidStr, store) {
  let items = (store.schoolClinicInventory || []).filter((m) => String(m.tenantId || '1') === tidStr);
  if (items.length === 0) {
    items = STARTER_PHARMACY_INVENTORY(tidStr);
    writePersistentStore((curr) => {
      const existing = Array.isArray(curr.schoolClinicInventory) ? curr.schoolClinicInventory : [];
      if (existing.some((m) => String(m.tenantId || '1') === tidStr)) return curr;
      return { ...curr, schoolClinicInventory: [...items, ...existing] };
    });
  }
  return items;
}

async function listInventory(req) {
  const tidStr = resolveTidStr(req);
  const store = readPersistentStore();
  return listInventoryInternal(tidStr, store);
}

async function upsertInventoryItem(req) {
  const tidStr = resolveTidStr(req);
  const body = req.body || {};
  const itemName = String(body.itemName || '').trim();
  if (!itemName) throw new AppError('Medicine or medical supply name is required.', 400);

  if (body.quantity !== undefined && body.quantity !== null && String(body.quantity).trim() !== '') {
    const q = Number(body.quantity);
    if (!Number.isFinite(q) || q < 0) throw new AppError('Inventory quantity must be a valid non-negative number.', 400);
  }
  if (body.addStock !== undefined && body.addStock !== null && String(body.addStock).trim() !== '') {
    const a = Number(body.addStock);
    if (!Number.isFinite(a) || a < 0) throw new AppError('Added stock quantity must be a valid non-negative number.', 400);
  }
  if (body.reorderLevel !== undefined && body.reorderLevel !== null && String(body.reorderLevel).trim() !== '') {
    const rl = Number(body.reorderLevel);
    if (!Number.isFinite(rl) || rl < 0) throw new AppError('Reorder level must be a valid non-negative number.', 400);
  }

  let savedItem = null;
  writePersistentStore((curr) => {
    const rawInv = Array.isArray(curr.schoolClinicInventory) ? curr.schoolClinicInventory : [];
    const baseInv = rawInv.some((m) => String(m.tenantId || '1') === tidStr)
      ? rawInv
      : [...STARTER_PHARMACY_INVENTORY(tidStr), ...rawInv];
    const existingIdx = baseInv.findIndex(
      (i) => String(i.tenantId || '1') === tidStr && String(i.itemName || '').toLowerCase() === itemName.toLowerCase()
    );

    if (existingIdx >= 0) {
      const existing = baseInv[existingIdx];
      savedItem = {
        ...existing,
        quantity: body.addStock != null
          ? Math.max(0, Number(existing.quantity || 0) + Number(body.addStock || 0))
          : Math.max(0, Number(body.quantity ?? existing.quantity)),
        reorderLevel: Number(body.reorderLevel ?? existing.reorderLevel ?? 10),
        updatedAt: new Date().toISOString()
      };
      const next = [...baseInv];
      next[existingIdx] = savedItem;
      return { ...curr, schoolClinicInventory: next };
    }

    savedItem = {
      id: `med_${Date.now()}`,
      tenantId: tidStr,
      itemName,
      category: String(body.category || 'GENERAL').toUpperCase(),
      quantity: Math.max(0, Number(body.quantity ?? body.addStock ?? 50)),
      reorderLevel: Math.max(0, Number(body.reorderLevel ?? 15)),
      unit: String(body.unit || 'units').trim() || 'units',
      createdAt: new Date().toISOString()
    };
    return { ...curr, schoolClinicInventory: [savedItem, ...baseInv] };
  });

  await logClinicAuditNonPhi(tidStr, req, 'CLINIC_PHARMACY_UPDATED', `Updated pharmacy supply item ${savedItem.id} (qty=${savedItem.quantity})`);
  return savedItem;
}

async function admitOrTreatPatient(req) {
  const tidStr = resolveTidStr(req);
  const body = req.body || {};
  const patientName = String(body.patientName || '').trim();
  const patientRole = String(body.patientRole || 'STUDENT').trim().toUpperCase();
  const chiefComplaint = String(body.chiefComplaint || body.symptoms || '').trim();
  const diagnosis = String(body.diagnosis || chiefComplaint || 'General Clinical Evaluation').trim();

  if (!patientName || !chiefComplaint) {
    throw new AppError('Patient Name and Symptoms / Chief Complaint are required to admit or treat in the School Clinic.', 400);
  }
  if (body.patientRole !== undefined && String(body.patientRole).trim() !== '' && !VALID_CLINIC_PATIENT_ROLES.has(patientRole)) {
    throw new AppError(`Invalid patient role '${patientRole}'.`, 400);
  }
  if (body.disposition !== undefined && body.disposition !== null && String(body.disposition).trim() !== '') {
    const chkDisp = String(body.disposition).trim().toUpperCase();
    if (!VALID_CLINIC_DISPOSITIONS.has(chkDisp)) {
      throw new AppError(`Invalid clinic visit disposition '${chkDisp}'.`, 400);
    }
  }
  if (body.dosageQty !== undefined && body.dosageQty !== null && String(body.dosageQty).trim() !== '') {
    const dq = Number(body.dosageQty);
    if (!Number.isFinite(dq) || dq < 0) throw new AppError('Dosage quantity must be a valid non-negative number.', 400);
  }
  if (body.clinicFeeAmount !== undefined && body.clinicFeeAmount !== null && String(body.clinicFeeAmount).trim() !== '') {
    const fa = Number(body.clinicFeeAmount);
    if (!Number.isFinite(fa) || fa < 0) throw new AppError('Clinic fee amount must be a valid non-negative number.', 400);
  }

  // Ensure patient also has a baseline admission medical profile linked
  const linkedProfile = syncAdmissionMedicalProfile(tidStr, {
    personId: body.patientId || body.personId,
    personRole: patientRole,
    fullName: patientName,
    email: body.patientEmail,
    phone: body.patientPhone,
    admissionNumber: body.admissionNumber,
    classOrDepartment: body.classOrDepartment,
    bloodGroup: body.bloodGroup,
    genotype: body.genotype,
    allergies: body.allergies,
    emergencyContactPhone: body.emergencyPhone,
    medicalClearanceStatus: body.disposition === 'ADMITTED_TO_SICKBAY' ? 'MONITORING' : 'CLEARED',
    sourceSystem: 'CLINIC_INTAKE'
  });

  const clinician = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.role || 'School Clinic Officer';
  const medDispensed = String(body.medicationDispensed || '').trim();
  const parsedDq = body.dosageQty !== undefined && body.dosageQty !== null && String(body.dosageQty).trim() !== '' ? parseInt(body.dosageQty, 10) : 1;
  const dosageQty = Number.isFinite(parsedDq) ? Math.max(0, parsedDq) : 1;
  const disposition = String(body.disposition || 'TREATED_AND_RETURNED_TO_CLASS').trim().toUpperCase();

  const visitRecord = {
    id: `CLV-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    tenantId: tidStr,
    profileId: linkedProfile?.id || null,
    patientId: linkedProfile?.personId || body.patientId || patientName,
    patientName,
    patientRole,
    patientEmail: normalizeEmail(body.patientEmail || linkedProfile?.email),
    guardianEmail: normalizeEmail(body.guardianEmail || linkedProfile?.email),
    admissionNumber: body.admissionNumber || linkedProfile?.admissionNumber || '',
    classOrDepartment: body.classOrDepartment || linkedProfile?.classOrDepartment || (patientRole === 'TEACHER' ? 'Academic Faculty' : 'Assigned Class'),
    emergencyPhone: body.emergencyPhone || linkedProfile?.emergencyContactPhone || '',
    vitals: {
      temperatureC: String(body.temperatureC || '').trim(),
      bloodPressure: String(body.bloodPressure || '').trim(),
      pulseBpm: String(body.pulseBpm || '').trim(),
      weightKg: String(body.weightKg || '').trim()
    },
    chiefComplaint,
    diagnosis,
    treatmentGiven: String(body.treatmentGiven || 'Rest, hydration & clinical observation').trim(),
    medicationDispensed: medDispensed,
    dosageQty: medDispensed ? dosageQty : 0,
    disposition,
    attendingClinician: clinician,
    clinicFeeAmount: Math.max(0, Number(body.clinicFeeAmount || 0)),
    parentNotified: false,
    admittedAt: disposition === 'ADMITTED_TO_SICKBAY' ? new Date().toISOString() : null,
    dischargedAt: null,
    followUpNotes: String(body.followUpNotes || '').trim(),
    createdAt: new Date().toISOString()
  };

  // Optional automated SMS notification to emergency contact / parent / admin inbox
  if (body.notifyEmergencyContact && visitRecord.emergencyPhone) {
    try {
      const smsService = require('../sms/sms.service');
      await smsService.sendDirectUserSMS({
        tenantId: parseInt(tidStr, 10) || 1,
        senderId: req.user?.id || null,
        senderName: `${clinician} (School Clinic)`,
        senderRole: String(req.user?.role || 'CLINIC_DOCTOR').toUpperCase(),
        senderEmail: req.user?.email || null,
        recipientName: linkedProfile?.emergencyContactName || 'Parent / Emergency Contact',
        recipientRole: patientRole === 'STUDENT' ? 'PARENT' : 'ADMIN',
        recipientPhone: visitRecord.emergencyPhone,
        recipientEmail: body.guardianEmail || linkedProfile?.email || null,
        subject: `School Clinic Update: ${patientName}`,
        message: `School Clinic Alert: ${patientName} (${patientRole}) visited the clinic for "${chiefComplaint}". Status: ${disposition}. Diagnosis/Care: ${diagnosis}.`
      });
      visitRecord.parentNotified = true;
    } catch (smsErr) {
      if (logger?.warn) logger.warn(`Clinic visit SMS dispatch warning: ${smsErr.message}`);
    }
  }

  writePersistentStore((curr) => {
    const currentInv = Array.isArray(curr.schoolClinicInventory) ? curr.schoolClinicInventory : [];
    const hasTenantInv = currentInv.some((i) => String(i.tenantId || '1') === tidStr);
    const seededInv = hasTenantInv ? currentInv : [...STARTER_PHARMACY_INVENTORY(tidStr), ...currentInv];
    const nextInv = seededInv.map((med) => {
      if (
        medDispensed &&
        String(med.tenantId || '1') === tidStr &&
        String(med.itemName || '').toLowerCase().includes(medDispensed.toLowerCase())
      ) {
        return { ...med, quantity: Math.max(0, Number(med.quantity || 0) - dosageQty) };
      }
      return med;
    });

    return {
      ...curr,
      schoolClinicInventory: nextInv,
      schoolClinicVisits: [visitRecord, ...(curr.schoolClinicVisits || [])].slice(0, 2000)
    };
  });

  await logClinicAuditNonPhi(tidStr, req, 'CLINIC_VISIT_RECORDED', `Recorded clinical encounter ${visitRecord.id} (role=${visitRecord.patientRole}, disposition=${visitRecord.disposition})`);
  return visitRecord;
}

const VALID_CLINIC_DISPOSITIONS = new Set([
  'TREATED_AND_RETURNED_TO_CLASS',
  'ADMITTED_TO_SICKBAY',
  'SENT_HOME_TO_PARENT',
  'REFERRED_TO_HOSPITAL',
  'TEACHER_SICK_LEAVE',
  'DISCHARGED',
  'RETURNED_TO_DUTY'
]);

async function updateClinicVisit(req, visitId) {
  const tidStr = resolveTidStr(req);
  const body = req.body || {};
  if (body.disposition !== undefined && body.disposition !== null && String(body.disposition).trim() !== '') {
    const chkDisp = String(body.disposition).trim().toUpperCase();
    if (!VALID_CLINIC_DISPOSITIONS.has(chkDisp)) {
      throw new AppError(`Invalid clinic visit disposition '${chkDisp}'.`, 400);
    }
  }
  let updated = null;

  writePersistentStore((curr) => {
    const next = (curr.schoolClinicVisits || []).map((v) => {
      if (String(v.id) === String(visitId) && String(v.tenantId || '1') === tidStr) {
        const nextDisposition = body.disposition ? String(body.disposition).trim().toUpperCase() : v.disposition;
        const discharged =
          body.discharge === true ||
          ['DISCHARGED', 'TREATED_AND_RETURNED_TO_CLASS', 'RETURNED_TO_DUTY', 'SENT_HOME_TO_PARENT'].includes(nextDisposition);
        updated = {
          ...v,
          disposition: nextDisposition,
          followUpNotes: body.followUpNotes != null ? String(body.followUpNotes).trim() : v.followUpNotes,
          dischargedAt: discharged ? (v.dischargedAt || new Date().toISOString()) : v.dischargedAt,
          dischargedBy: discharged ? (`${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.role || 'Clinician') : v.dischargedBy,
          updatedAt: new Date().toISOString()
        };
        return updated;
      }
      return v;
    });

    // Synchronize patient's baseline profile clearance back to CLEARED upon discharge if no other active sickbay stay or referral exists
    let nextProfiles = Array.isArray(curr.schoolClinicProfiles) ? curr.schoolClinicProfiles : [];
    if (updated && updated.dischargedAt) {
      const targetEmail = normalizeEmail(updated.patientEmail);
      const targetPid = String(updated.patientId || '').trim();
      const targetName = String(updated.patientName || '').trim().toLowerCase();
      const samePatient = (recEmail, recPid, recName) =>
        (targetEmail && normalizeEmail(recEmail) === targetEmail) ||
        (targetPid && String(recPid || '').trim() === targetPid) ||
        (targetName && String(recName || '').trim().toLowerCase() === targetName);

      const stillInSickbay = next.some(
        (v) =>
          String(v.tenantId || '1') === tidStr &&
          v.disposition === 'ADMITTED_TO_SICKBAY' &&
          !v.dischargedAt &&
          samePatient(v.patientEmail, v.patientId, v.patientName)
      );
      const stillInHospital = (curr.schoolClinicReferrals || []).some(
        (r) =>
          String(r.tenantId || '1') === tidStr &&
          r.status !== 'DISCHARGED_RETURNED_TO_CAMPUS' &&
          samePatient(r.patientEmail, r.patientId, r.patientName)
      );

      if (!stillInSickbay && !stillInHospital) {
        nextProfiles = nextProfiles.map((p) =>
          String(p.tenantId || '1') === tidStr && samePatient(p.email, p.personId, p.fullName)
            ? { ...p, medicalClearanceStatus: 'CLEARED', updatedAt: new Date().toISOString() }
            : p
        );
      }
    }

    return { ...curr, schoolClinicVisits: next, schoolClinicProfiles: nextProfiles };
  });

  if (!updated) throw new AppError('Clinic consultation or sickbay record not found.', 404);
  await logClinicAuditNonPhi(tidStr, req, 'CLINIC_VISIT_UPDATED', `Updated clinical encounter ${updated.id} (disposition=${updated.disposition})`);
  return updated;
}

/**
 * Unified Cross-Portal Record Pull:
 * - Headmasters see all Staff & Student admission medical dossiers, visit histories & clinic SMS alerts.
 * - Regular users (Student, Teacher, Staff, HR, Accountant, Parent) only retrieve their own (or ward's) health info.
 */
async function pullPatientMedicalDossier(req, rawQuery = '') {
  const tidStr = resolveTidStr(req);
  const role = String(req.user?.role || '').toUpperCase();
  const isClinicOperatorView = isClinicOperatorRole(role);
  if (!isClinicOperatorView) {
    throw new AppError('Access Denied: Only School Clinic Doctors and Nurses may pull cross-campus medical dossiers.', 403);
  }
  const q = String(rawQuery || '').trim().toLowerCase();
  const profiles = await listClinicProfiles(req);
  const { visits } = await listClinicVisits(req);
  const store = readPersistentStore();

  const matchesProfile = (p) =>
    !q ||
    String(p.fullName || '').toLowerCase().includes(q) ||
    String(p.email || '').toLowerCase().includes(q) ||
    String(p.admissionNumber || '').toLowerCase().includes(q) ||
    String(p.phone || '').toLowerCase().includes(q) ||
    String(p.classOrDepartment || '').toLowerCase().includes(q) ||
    String(p.personId || '').toLowerCase().includes(q);

  const matchedProfiles = profiles.filter(matchesProfile);
  const matchedVisits = visits.filter(
    (v) =>
      !q ||
      String(v.patientName || '').toLowerCase().includes(q) ||
      String(v.patientEmail || '').toLowerCase().includes(q) ||
      String(v.admissionNumber || '').toLowerCase().includes(q) ||
      String(v.diagnosis || '').toLowerCase().includes(q)
  );

  const smsPool = [
    ...(Array.isArray(store.directSmsMessages) ? store.directSmsMessages : []),
    ...(Array.isArray(store.dispatchedSmsMessages) ? store.dispatchedSmsMessages : [])
  ];
  const clinicSmsAlerts = smsPool.filter(
    (m) =>
      String(m.tenantId || '1') === tidStr &&
      String(m.subject || m.rawMessage || m.message || '').toLowerCase().includes('clinic') &&
      (!q || String(m.rawMessage || m.message || m.subject || m.recipientName || '').toLowerCase().includes(q))
  );

  return {
    ownHealthOnly: false,
    query: rawQuery,
    matchedProfiles,
    matchedVisits,
    clinicSmsAlerts,
    totalProfilesMatched: matchedProfiles.length,
    totalVisitsMatched: matchedVisits.length,
    pulledAt: new Date().toISOString()
  };
}

const VALID_REFERRAL_STATUSES = new Set([
  'TRANSFERRED_EN_ROUTE',
  'ADMITTED_AT_HOSPITAL',
  'UNDER_SPECIALIST_CARE',
  'STABILIZED',
  'DISCHARGED_RETURNED_TO_CAMPUS'
]);

const VALID_URGENCY_LEVELS = new Set(['EMERGENCY_CRITICAL', 'URGENT', 'ROUTINE_SPECIALIST']);

/**
 * List External Hospital Transfers / Medical Referrals for students, teachers, lecturers, and staff.
 * - Doctors & Nurses see all hospital transfers for their institution with summary counts.
 * - Other roles see strictly their own (or linked ward's) hospital referral notices read-only.
 */
async function listHospitalReferrals(req) {
  const tidStr = resolveTidStr(req);
  const role = String(req.user?.role || '').toUpperCase();
  const isOperator = isClinicOperatorRole(role);
  const store = readPersistentStore();

  const tenantReferrals = (Array.isArray(store.schoolClinicReferrals) ? store.schoolClinicReferrals : [])
    .filter((r) => r && String(r.tenantId || '1') === tidStr)
    .sort((a, b) => new Date(b.transferredAt || b.createdAt || 0).getTime() - new Date(a.transferredAt || a.createdAt || 0).getTime());

  if (!isOperator) {
    const callerEmail = normalizeEmail(req.user?.email);
    const callerId = String(req.user?.id || '').trim();
    const callerName = `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim().toLowerCase();
    const callerPhone = String(req.user?.phone || '').replace(/\D+/g, '');

    const resolvedSelf = await resolveCallerIdentity(parseInt(tidStr, 10) || 1, req.user);
    const linkedWards = role === 'PARENT' ? await resolveParentLinkedWards(parseInt(tidStr, 10) || 1, req.user) : null;
    const ownReferrals = tenantReferrals.filter((r) => {
      if (matchesCallerIdentity({ email: r.patientEmail, personId: r.patientId, fullName: r.patientName }, req.user, resolvedSelf)) {
        return true;
      }
      if (role === 'PARENT') {
        if (linkedWards) {
          if (r.patientId && linkedWards.ids.has(String(r.patientId).trim())) return true;
          if (r.patientEmail && linkedWards.emails.has(normalizeEmail(r.patientEmail))) return true;
          if (r.patientName && linkedWards.names.has(String(r.patientName).trim().toLowerCase())) return true;
        }
        if (callerPhone.length >= 6) {
          const emPhone = String(r.emergencyContactPhone || '').replace(/\D+/g, '');
          if (emPhone && emPhone.includes(callerPhone.slice(-8))) return true;
        }
      }
      return false;
    });

    return {
      referrals: ownReferrals,
      ownHealthOnly: true,
      readOnly: true,
      summary: null
    };
  }

  const activeTransfers = tenantReferrals.filter((r) => r.status !== 'DISCHARGED_RETURNED_TO_CAMPUS').length;
  const studentReferrals = tenantReferrals.filter((r) => String(r.patientRole || '').toUpperCase() === 'STUDENT').length;
  const teacherLecturerReferrals = tenantReferrals.filter((r) =>
    ['TEACHER', 'LECTURER'].includes(String(r.patientRole || '').toUpperCase())
  ).length;
  const staffReferrals = tenantReferrals.length - studentReferrals - teacherLecturerReferrals;

  return {
    referrals: tenantReferrals,
    ownHealthOnly: false,
    readOnly: false,
    summary: {
      totalReferrals: tenantReferrals.length,
      activeTransfers,
      admittedAtHospital: tenantReferrals.filter((r) => r.status === 'ADMITTED_AT_HOSPITAL').length,
      dischargedReturned: tenantReferrals.filter((r) => r.status === 'DISCHARGED_RETURNED_TO_CAMPUS').length,
      studentReferrals,
      teacherLecturerReferrals,
      staffReferrals
    }
  };
}

/**
 * Create a new External Hospital Transfer / Medical Referral record (Doctors & Nurses ONLY).
 */
async function createHospitalReferral(req) {
  const tidStr = resolveTidStr(req);
  const body = req.body || {};

  const patientName = String(body.patientName || '').trim();
  const destinationHospital = String(body.destinationHospital || '').trim();
  const clinicalReason = String(body.clinicalReason || body.referralReason || body.preliminaryDiagnosis || '').trim();

  if (!patientName) {
    throw new AppError('Patient full name is required to record an external hospital transfer.', 400);
  }
  if (!destinationHospital) {
    throw new AppError('Destination hospital name is required for medical reference.', 400);
  }
  if (!clinicalReason) {
    throw new AppError('Clinical reason or preliminary diagnosis is required for hospital transfer.', 400);
  }

  const nowIso = new Date().toISOString();
  const rawRole = String(body.patientRole || 'STUDENT').trim().toUpperCase();
  const patientRole = ['STUDENT', 'TEACHER', 'LECTURER', 'STAFF', 'ADMIN', 'HR', 'ACCOUNTANT', 'SECRETARY'].includes(rawRole)
    ? rawRole
    : 'STUDENT';
  const rawUrgency = String(body.urgencyLevel || 'URGENT').trim().toUpperCase();
  if (body.urgencyLevel && !VALID_URGENCY_LEVELS.has(rawUrgency)) {
    throw new AppError(`Invalid urgency level '${rawUrgency}'.`, 400);
  }
  const urgencyLevel = VALID_URGENCY_LEVELS.has(rawUrgency) ? rawUrgency : 'URGENT';
  const rawStatus = String(body.status || 'TRANSFERRED_EN_ROUTE').trim().toUpperCase();
  if (body.status && !VALID_REFERRAL_STATUSES.has(rawStatus)) {
    throw new AppError(`Invalid hospital referral status '${rawStatus}'.`, 400);
  }
  const status = VALID_REFERRAL_STATUSES.has(rawStatus) ? rawStatus : 'TRANSFERRED_EN_ROUTE';
  const rawTransport = String(body.transportMode || 'SCHOOL_AMBULANCE').trim().toUpperCase();
  if (body.transportMode && !VALID_TRANSPORT_MODES.has(rawTransport)) {
    throw new AppError(`Invalid transfer transport mode '${rawTransport}'.`, 400);
  }

  const clinicianName =
    `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() ||
    req.user?.email ||
    'School Medical Officer';

  const referralRecord = {
    id: `HREF-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    referralCode: `GBS-REF-${String(Date.now()).slice(-6)}`,
    tenantId: tidStr,
    linkedVisitId: body.linkedVisitId || null,
    patientId: String(body.patientId || body.patientEmail || patientName).trim(),
    patientName,
    patientRole,
    patientEmail: normalizeEmail(body.patientEmail) || null,
    admissionOrStaffId: String(body.admissionOrStaffId || body.admissionNumber || '').trim() || 'ON-FILE',
    classOrDepartment: String(body.classOrDepartment || '').trim() || (patientRole === 'STUDENT' ? 'Enrolled Class' : 'Academic / Staff Dept'),
    destinationHospital,
    hospitalWardUnit: String(body.hospitalWardUnit || 'Emergency & Accident Unit').trim(),
    hospitalAddress: String(body.hospitalAddress || '').trim(),
    hospitalPhone: String(body.hospitalPhone || '').trim(),
    hospitalDoctorName: String(body.hospitalDoctorName || '').trim(),
    referringClinicianId: req.user?.id || null,
    referringClinicianName: clinicianName,
    referringClinicianRole: String(req.user?.role || 'CLINIC_DOCTOR').toUpperCase(),
    vitalsSummary: String(body.vitalsSummary || '').trim() || 'Recorded at School Clinic Triage',
    clinicalReason,
    preliminaryDiagnosis: String(body.preliminaryDiagnosis || clinicalReason).trim(),
    treatmentGivenBeforeTransfer: String(body.treatmentGivenBeforeTransfer || 'First aid stabilization administered prior to dispatch.').trim(),
    transportMode: String(body.transportMode || 'SCHOOL_AMBULANCE').trim().toUpperCase(),
    escortOfficerName: String(body.escortOfficerName || clinicianName).trim(),
    escortOfficerPhone: String(body.escortOfficerPhone || req.user?.phone || '').trim(),
    emergencyContactName: String(body.emergencyContactName || 'Parent / Next of Kin').trim(),
    emergencyContactPhone: String(body.emergencyContactPhone || '').trim(),
    guardianNotified: Boolean(body.guardianNotified !== false),
    urgencyLevel,
    status,
    transferredAt: body.transferredAt || nowIso,
    followUpDate: String(body.followUpDate || '').trim(),
    followUpNotes: String(body.followUpNotes || '').trim(),
    dischargedAt: status === 'DISCHARGED_RETURNED_TO_CAMPUS' ? nowIso : null,
    returnedToCampusAt: status === 'DISCHARGED_RETURNED_TO_CAMPUS' ? nowIso : null,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  writePersistentStore((curr) => {
    const existing = Array.isArray(curr.schoolClinicReferrals) ? curr.schoolClinicReferrals : [];
    const nextVisits = (curr.schoolClinicVisits || []).map((v) =>
      body.linkedVisitId && String(v.id) === String(body.linkedVisitId)
        ? { ...v, disposition: 'REFERRED_TO_HOSPITAL', linkedReferralId: referralRecord.id, updatedAt: nowIso }
        : v
    );
    const nextProfiles = (Array.isArray(curr.schoolClinicProfiles) ? curr.schoolClinicProfiles : []).map((p) => {
      if (String(p.tenantId || '1') !== tidStr) return p;
      const match =
        (referralRecord.patientEmail && normalizeEmail(p.email) === referralRecord.patientEmail) ||
        (referralRecord.patientId && String(p.personId || '').trim() === referralRecord.patientId) ||
        String(p.fullName || '').trim().toLowerCase() === patientName.toLowerCase();
      if (!match) return p;
      return {
        ...p,
        medicalClearanceStatus: status === 'DISCHARGED_RETURNED_TO_CAMPUS' ? 'CLEARED' : 'REFERRED_EXTERNAL_HOSPITAL',
        updatedAt: nowIso
      };
    });
    return {
      ...curr,
      schoolClinicVisits: nextVisits,
      schoolClinicProfiles: nextProfiles,
      schoolClinicReferrals: [referralRecord, ...existing].slice(0, 2000)
    };
  });

  // Safe non-blocking emergency notification to guardian/next-of-kin when requested
  if (referralRecord.guardianNotified && (referralRecord.emergencyContactPhone || referralRecord.patientEmail)) {
    try {
      const smsService = require('../sms/sms.service');
      if (typeof smsService.sendDirectUserSMS === 'function') {
        await smsService.sendDirectUserSMS({
          senderId: req.user?.id || null,
          senderName: clinicianName,
          senderRole: referralRecord.referringClinicianRole,
          recipientPhone: referralRecord.emergencyContactPhone || 'INBOX_ONLY',
          recipientEmail: referralRecord.patientEmail,
          recipientName: referralRecord.emergencyContactName || patientName,
          recipientRole: patientRole === 'STUDENT' ? 'PARENT' : patientRole,
          subject: `URGENT SCHOOL CLINIC HOSPITAL REFERRAL — ${patientName}`,
          message: `School Clinic Medical Notice (${referralRecord.referralCode}): ${patientRole} ${patientName} has been referred to ${destinationHospital} (${referralRecord.hospitalWardUnit}) for medical attention. Reason: ${clinicalReason}. Escort: ${referralRecord.escortOfficerName} ${referralRecord.escortOfficerPhone ? `(${referralRecord.escortOfficerPhone})` : ''}.`,
          tenantId: parseInt(tidStr, 10) || 1
        });
      }
    } catch (smsErr) {
      if (logger?.warn) logger.warn(`Clinic referral SMS dispatch warning: ${smsErr.message}`);
    }
  }

  await logClinicAuditNonPhi(tidStr, req, 'CLINIC_REFERRAL_CREATED', `Logged hospital referral ${referralRecord.referralCode} for role ${referralRecord.patientRole}`);
  return referralRecord;
}

/**
 * Update an External Hospital Transfer status, receiving hospital physician, or discharge return notes.
 */
async function updateHospitalReferral(req, referralId) {
  const tidStr = resolveTidStr(req);
  const body = req.body || {};
  if (body.status !== undefined && body.status !== null && String(body.status).trim() !== '') {
    const chk = String(body.status).trim().toUpperCase();
    if (!VALID_REFERRAL_STATUSES.has(chk)) {
      throw new AppError(`Invalid referral status '${chk}'.`, 400);
    }
  }
  const nowIso = new Date().toISOString();
  let updated = null;

  writePersistentStore((curr) => {
    const next = (Array.isArray(curr.schoolClinicReferrals) ? curr.schoolClinicReferrals : []).map((r) => {
      if (String(r.id) === String(referralId) && String(r.tenantId || '1') === tidStr) {
        const candidateStatus = body.status ? String(body.status).trim().toUpperCase() : r.status;
        const nextStatus = VALID_REFERRAL_STATUSES.has(candidateStatus) ? candidateStatus : r.status;
        const isReturned = nextStatus === 'DISCHARGED_RETURNED_TO_CAMPUS';

        updated = {
          ...r,
          status: nextStatus,
          hospitalWardUnit: body.hospitalWardUnit != null ? String(body.hospitalWardUnit).trim() : r.hospitalWardUnit,
          hospitalDoctorName: body.hospitalDoctorName != null ? String(body.hospitalDoctorName).trim() : r.hospitalDoctorName,
          followUpDate: body.followUpDate != null ? String(body.followUpDate).trim() : r.followUpDate,
          followUpNotes: body.followUpNotes != null ? String(body.followUpNotes).trim() : r.followUpNotes,
          guardianNotified: body.guardianNotified !== undefined ? Boolean(body.guardianNotified) : r.guardianNotified,
          dischargedAt: isReturned ? (r.dischargedAt || nowIso) : r.dischargedAt,
          returnedToCampusAt: isReturned ? (r.returnedToCampusAt || nowIso) : r.returnedToCampusAt,
          updatedBy: `${req.user?.firstName || ''} ${req.user?.lastName || ''}`.trim() || req.user?.email || 'Clinician',
          updatedAt: nowIso
        };
        return updated;
      }
      return r;
    });

    let nextProfiles = Array.isArray(curr.schoolClinicProfiles) ? curr.schoolClinicProfiles : [];
    if (updated && updated.status === 'DISCHARGED_RETURNED_TO_CAMPUS') {
      const targetEmail = normalizeEmail(updated.patientEmail);
      const targetPid = String(updated.patientId || '').trim();
      const targetName = String(updated.patientName || '').trim().toLowerCase();
      const samePatient = (recEmail, recPid, recName) =>
        (targetEmail && normalizeEmail(recEmail) === targetEmail) ||
        (targetPid && String(recPid || '').trim() === targetPid) ||
        (targetName && String(recName || '').trim().toLowerCase() === targetName);

      const stillActiveRef = next.some(
        (r) =>
          String(r.tenantId || '1') === tidStr &&
          r.status !== 'DISCHARGED_RETURNED_TO_CAMPUS' &&
          samePatient(r.patientEmail, r.patientId, r.patientName)
      );
      const stillInSickbay = (curr.schoolClinicVisits || []).some(
        (v) =>
          String(v.tenantId || '1') === tidStr &&
          v.disposition === 'ADMITTED_TO_SICKBAY' &&
          !v.dischargedAt &&
          samePatient(v.patientEmail, v.patientId, v.patientName)
      );

      if (!stillActiveRef && !stillInSickbay) {
        nextProfiles = nextProfiles.map((p) =>
          String(p.tenantId || '1') === tidStr && samePatient(p.email, p.personId, p.fullName)
            ? { ...p, medicalClearanceStatus: 'CLEARED', updatedAt: nowIso }
            : p
        );
      }
    }

    return { ...curr, schoolClinicReferrals: next, schoolClinicProfiles: nextProfiles };
  });

  if (!updated) {
    throw new AppError('Hospital transfer / referral record not found.', 404);
  }
  await logClinicAuditNonPhi(tidStr, req, 'CLINIC_REFERRAL_UPDATED', `Updated hospital referral ${updated.referralCode} (status=${updated.status})`);
  return updated;
}

module.exports = {
  getStatus: async () => ({
    module: 'school_clinic_medical_hub',
    status: 'OPERATIONAL',
    timestamp: new Date().toISOString()
  }),
  syncAdmissionMedicalProfile,
  upsertClinicProfile,
  listClinicProfiles,
  listClinicVisits,
  admitOrTreatPatient,
  updateClinicVisit,
  pullPatientMedicalDossier,
  listInventory,
  upsertInventoryItem,
  listHospitalReferrals,
  createHospitalReferral,
  updateHospitalReferral
};

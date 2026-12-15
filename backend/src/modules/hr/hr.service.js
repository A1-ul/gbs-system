'use strict';

const prisma = require('../../core/database/prisma.client');
const logger = require('../../utils/logger') || console;
const { readPersistentStore, writePersistentStore } = require('../../core/database/persistentStore');

const HR_ADMIN_ROLE_SET = new Set(['HR', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER']);
const HR_FINANCE_ROLE_SET = new Set(['HR', 'ACCOUNTANT', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER']);
const HR_ALLOWED_MUTATION_ROLES = new Set(['TEACHER', 'STAFF', 'SECRETARY', 'ACCOUNTANT', 'HR', 'CLINIC_DOCTOR', 'CLINIC_NURSE']);
const STAFF_USER_ROLES = ['TEACHER', 'ACCOUNTANT', 'STAFF', 'ADMIN', 'SUPER_ADMIN', 'HR', 'SECRETARY', 'CLINIC_DOCTOR', 'CLINIC_NURSE'];

function success(data = null, message = null) {
  return {
    success: true,
    message,
    data
  };
}

function failure(message, statusCode = 400) {
  return {
    success: false,
    statusCode,
    message,
    data: null
  };
}

function getTenantHrMeta(store, tid) {
  const map = store && typeof store.hrStaffMetaByTenant === 'object' && store.hrStaffMetaByTenant ? store.hrStaffMetaByTenant : {};
  const bucket = map[String(tid)];
  return bucket && typeof bucket === 'object' ? bucket : {};
}

function saveTenantHrMeta(tid, staffId, patch) {
  writePersistentStore((curr) => {
    const prevMap = curr && typeof curr.hrStaffMetaByTenant === 'object' && curr.hrStaffMetaByTenant ? curr.hrStaffMetaByTenant : {};
    const tKey = String(tid);
    const prevBucket = prevMap[tKey] && typeof prevMap[tKey] === 'object' ? prevMap[tKey] : {};
    const sKey = String(staffId);
    return {
      ...curr,
      hrStaffMetaByTenant: {
        ...prevMap,
        [tKey]: {
          ...prevBucket,
          [sKey]: {
            ...(prevBucket[sKey] || {}),
            ...patch,
            updatedAt: new Date().toISOString()
          }
        }
      }
    };
  });
}

async function getStaffProfiles(tenantId = 1, actorUser = null) {
  try {
    const tid = parseInt(tenantId, 10) || 1;
    const callerRole = String(actorUser?.role || '').trim().toUpperCase();
    const canViewCompensation = HR_FINANCE_ROLE_SET.has(callerRole);

    const users = await prisma.user.findMany({
      where: {
        tenantId: tid,
        isDeleted: false,
        role: { in: STAFF_USER_ROLES }
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
        registrationProfile: true
      },
      orderBy: { id: 'asc' }
    });

    const userIds = users.map((u) => u.id);
    const salaryProfiles = userIds.length > 0
      ? await prisma.employeeSalaryProfile.findMany({
          where: { userId: { in: userIds } },
          include: { grade: true, step: true, serviceBand: true, qualificationLevel: true }
        }).catch(() => [])
      : [];
    const salaryMap = new Map(salaryProfiles.map((sp) => [sp.userId, sp]));

    const store = readPersistentStore();
    const metaMap = getTenantHrMeta(store, tid);

    const formatted = users.map((u) => {
      const sp = salaryMap.get(u.id);
      const meta = metaMap[String(u.id)] || {};
      const resolvedSalary =
        meta.baseSalary !== undefined && meta.baseSalary !== null
          ? Number(meta.baseSalary)
          : sp?.grossSalary !== undefined && sp?.grossSalary !== null
            ? Number(sp.grossSalary)
            : 0;
      const department = meta.department || u.registrationProfile?.department || 'Faculty & Operations';
      const jobTitle = meta.jobTitle || u.role;
      const fullName = `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email;

      if (!canViewCompensation) {
        return {
          id: u.id,
          name: fullName,
          role: u.role,
          jobTitle,
          department,
          isActive: u.isActive,
          hireDate: u.createdAt
        };
      }

      return {
        id: u.id,
        name: fullName,
        email: u.email,
        phone: meta.phone || u.registrationProfile?.phone || '',
        role: u.role,
        jobTitle,
        department,
        isActive: u.isActive,
        qualification: u.registrationProfile?.highestQualification || sp?.qualificationLevel?.name || 'Not Recorded',
        grade: sp?.grade?.name || (resolvedSalary > 0 ? 'Custom Payroll Rate' : 'Unassigned'),
        step: sp?.step?.stepNumber || null,
        serviceBand: sp?.serviceBand?.name || 'Standard Service Band',
        yearsOfService: sp?.yearsOfService ?? u.registrationProfile?.experienceYears ?? 0,
        baseSalary: resolvedSalary,
        salary: resolvedSalary,
        grossSalary: resolvedSalary,
        verificationStatus: u.registrationProfile?.verificationStatus || (u.isActive ? 'VERIFIED' : 'PENDING'),
        hireDate: u.createdAt
      };
    });

    return success({ count: formatted.length, records: formatted });
  } catch (error) {
    if (logger.error) logger.error('HR_GET_STAFF_PROFILES_ERROR', { error: error.message });
    return failure('Failed to retrieve HR staff profiles', 500);
  }
}

async function updateStaffMember(staffId, payload = {}, tenantId = 1, actorUser = null) {
  try {
    const tid = parseInt(tenantId, 10) || 1;
    const sid = parseInt(staffId, 10);
    if (!Number.isInteger(sid) || sid <= 0) {
      return failure('Valid numeric staff ID is required.', 400);
    }

    const target = await prisma.user.findFirst({
      where: { id: sid, tenantId: tid, isDeleted: false },
      include: { registrationProfile: true }
    });
    if (!target) {
      return failure('Staff member not found in this institution.', 404);
    }

    const callerRole = String(actorUser?.role || '').trim().toUpperCase();
    const isExecutive = ['DEVELOPER', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR'].includes(callerRole);
    const targetCurrRole = String(target.role || '').trim().toUpperCase();

    if (!isExecutive && ['ADMIN', 'SUPER_ADMIN', 'DEVELOPER'].includes(targetCurrRole)) {
      return failure('Forbidden: HR cannot modify executive or administrator accounts.', 403);
    }

    let nextRole = null;
    if (payload.role !== undefined && payload.role !== null && String(payload.role).trim() !== '') {
      const candidateRole = String(payload.role).trim().toUpperCase();
      if (!STAFF_USER_ROLES.includes(candidateRole)) {
        return failure(`Invalid staff role '${candidateRole}'.`, 400);
      }
      if (!isExecutive && !HR_ALLOWED_MUTATION_ROLES.has(candidateRole)) {
        return failure(`Forbidden: HR cannot elevate or assign privileged role '${candidateRole}'.`, 403);
      }
      nextRole = candidateRole;
    }

    let nextBaseSalary = undefined;
    if (payload.baseSalary !== undefined && payload.baseSalary !== null && String(payload.baseSalary).trim() !== '') {
      const parsedSal = parseFloat(payload.baseSalary);
      if (!Number.isFinite(parsedSal) || parsedSal < 0) {
        return failure('Base salary must be a valid non-negative number.', 400);
      }
      nextBaseSalary = Number(parsedSal.toFixed(2));
    }

    const userUpdateData = {};
    if (nextRole) userUpdateData.role = nextRole;
    if (typeof payload.isActive === 'boolean') {
      if (Number(actorUser?.id) === sid && payload.isActive === false) {
        return failure('You cannot deactivate your own active HR account.', 400);
      }
      userUpdateData.isActive = payload.isActive;
    }

    const updatedUser = Object.keys(userUpdateData).length > 0
      ? await prisma.user.update({ where: { id: sid }, data: userUpdateData })
      : target;

    const cleanDept = payload.department !== undefined ? String(payload.department || '').trim() : undefined;
    const cleanPhone = payload.phone !== undefined ? String(payload.phone || '').trim() : undefined;
    const cleanQual = payload.qualification !== undefined || payload.highestQualification !== undefined
      ? String(payload.qualification ?? payload.highestQualification ?? '').trim()
      : undefined;
    const cleanJobTitle = payload.jobTitle !== undefined ? String(payload.jobTitle || '').trim() : undefined;

    await prisma.userRegistrationProfile.upsert({
      where: { userId: sid },
      update: {
        role: updatedUser.role,
        ...(cleanDept !== undefined ? { department: cleanDept || null } : {}),
        ...(cleanPhone !== undefined ? { phone: cleanPhone || null } : {}),
        ...(cleanQual !== undefined ? { highestQualification: cleanQual || null } : {})
      },
      create: {
        userId: sid,
        role: updatedUser.role,
        department: cleanDept || target.registrationProfile?.department || null,
        phone: cleanPhone || target.registrationProfile?.phone || null,
        highestQualification: cleanQual || target.registrationProfile?.highestQualification || null,
        verificationStatus: 'VERIFIED',
        verifiedAt: new Date()
      }
    }).catch(() => {});

    const metaPatch = {};
    if (nextBaseSalary !== undefined) metaPatch.baseSalary = nextBaseSalary;
    if (cleanJobTitle !== undefined) metaPatch.jobTitle = cleanJobTitle;
    if (cleanDept !== undefined) metaPatch.department = cleanDept;
    if (cleanPhone !== undefined) metaPatch.phone = cleanPhone;
    metaPatch.updatedBy = `${actorUser?.firstName || ''} ${actorUser?.lastName || ''}`.trim() || actorUser?.email || 'HR';

    if (Object.keys(metaPatch).length > 0) {
      saveTenantHrMeta(tid, sid, metaPatch);
    }

    await prisma.auditLog.create({
      data: {
        tenantId: tid,
        userId: Number.isInteger(Number(actorUser?.id)) ? Number(actorUser.id) : null,
        module: 'HR',
        action: 'STAFF_PROFILE_UPDATED',
        details: `Updated staff #${sid} (${updatedUser.email}): role=${updatedUser.role}, active=${updatedUser.isActive}${nextBaseSalary !== undefined ? `, baseSalary=${nextBaseSalary}` : ''}`
      }
    }).catch(() => {});

    const refreshed = await getStaffProfiles(tid, actorUser);
    const updatedRec = (refreshed.data?.records || []).find((r) => Number(r.id) === sid) || {
      id: sid,
      role: updatedUser.role,
      isActive: updatedUser.isActive,
      ...(nextBaseSalary !== undefined ? { baseSalary: nextBaseSalary, salary: nextBaseSalary } : {})
    };

    return success(updatedRec, 'Staff profile updated in institutional HR ledger.');
  } catch (error) {
    if (logger.error) logger.error('HR_UPDATE_STAFF_ERROR', { error: error.message });
    return failure('Failed to update staff member profile', 500);
  }
}

async function calculateSalaryGrouping(payload = {}) {
  try {
    const parseNonNeg = (val, def, label) => {
      if (val === undefined || val === null || String(val).trim() === '') return def;
      const n = parseFloat(val);
      if (!Number.isFinite(n) || n < 0) {
        throw new Error(`${label} must be a valid non-negative number.`);
      }
      return n;
    };

    const base = parseNonNeg(payload.baseStepAmount, 3000, 'baseStepAmount');
    const qRatio = parseNonNeg(payload.qualificationRatio, 1.0, 'qualificationRatio');
    if (qRatio <= 0) {
      return failure('qualificationRatio must be greater than zero.', 400);
    }
    const years = parseNonNeg(payload.yearsOfService, 0, 'yearsOfService');
    const branch = parseNonNeg(payload.branchAllowance, 0, 'branchAllowance');
    const resp = parseNonNeg(payload.responsibilityAllowance, 0, 'responsibilityAllowance');
    const housing = parseNonNeg(payload.housingTransportAllowance, 0, 'housingTransportAllowance');
    const bonus = parseNonNeg(payload.performanceBonus, 0, 'performanceBonus');

    const adjustedBase = Math.round(base * qRatio * 100) / 100;

    let bandName = 'Band A (0–2 Yrs)';
    let bandBonus = 250.0;
    if (years >= 11) {
      bandName = 'Band D (11+ Yrs)';
      bandBonus = 1200.0;
    } else if (years >= 6) {
      bandName = 'Band C (6–10 Yrs)';
      bandBonus = 750.0;
    } else if (years >= 3) {
      bandName = 'Band B (3–5 Yrs)';
      bandBonus = 450.0;
    }

    const totalAllowances = Math.round((branch + resp + housing + bonus + bandBonus) * 100) / 100;
    const grossSalary = Math.round((adjustedBase + totalAllowances) * 100) / 100;

    return success({
      adjustedBase,
      serviceBand: { bandName, bonusAllowance: bandBonus },
      totalAllowances,
      grossSalary
    }, 'Salary progression evaluated');
  } catch (error) {
    if (error.message && error.message.includes('must be')) {
      return failure(error.message, 400);
    }
    if (logger.error) logger.error('HR_CALCULATE_SALARY_ERROR', { error: error.message });
    return failure('Failed to calculate salary progression', 400);
  }
}

function readTenantLeavesFromStore(tid) {
  const store = readPersistentStore();
  const list = store.hrLeaveRequests?.[String(tid)];
  return Array.isArray(list) ? list : [];
}

function writeTenantLeavesToStore(tid, nextList) {
  writePersistentStore((curr) => ({
    ...curr,
    hrLeaveRequests: {
      ...(curr.hrLeaveRequests || {}),
      [String(tid)]: nextList
    }
  }));
}

async function getLeaveRequests(tenantId = 1, actorUser = null) {
  const tid = parseInt(tenantId, 10) || 1;
  try {
    let pgRows = [];
    try {
      pgRows = await prisma.$queryRawUnsafe(`
        SELECT * FROM staff_leave_requests
        WHERE tenant_id = $1
        ORDER BY id DESC;
      `, tid);
    } catch (_) {
      pgRows = [];
    }

    const storeRows = readTenantLeavesFromStore(tid);
    const seen = new Set((pgRows || []).map((r) => String(r.id)));
    let merged = [...(pgRows || []), ...storeRows.filter((r) => !seen.has(String(r.id)))];

    const callerRole = String(actorUser?.role || '').trim().toUpperCase();
    const canViewAllLeaves = !actorUser || HR_ADMIN_ROLE_SET.has(callerRole);
    if (!canViewAllLeaves) {
      let uid = Number(actorUser?.id);
      const uEmail = String(actorUser?.email || '').trim().toLowerCase();
      if ((!Number.isInteger(uid) || uid <= 0) && uEmail) {
        const dbSelf = await prisma.user.findFirst({
          where: { tenantId: tid, email: { equals: uEmail, mode: 'insensitive' }, isDeleted: false },
          select: { id: true }
        }).catch(() => null);
        if (dbSelf) uid = dbSelf.id;
      }
      merged = merged.filter((lv) => {
        if (Number.isInteger(uid) && uid > 0 && Number(lv.staff_id ?? lv.staffId) === uid) return true;
        if (uEmail && String(lv.staff_email || lv.staffEmail || '').trim().toLowerCase() === uEmail) return true;
        return false;
      });
    }

    return success({ count: merged.length, records: merged });
  } catch (error) {
    if (logger.error) logger.error('HR_GET_LEAVE_REQUESTS_ERROR', { error: error.message });
    return failure('Failed to retrieve leave requests', 500);
  }
}

async function createLeaveRequest(payload = {}, tenantId = 1, actorUser = null) {
  const tid = parseInt(tenantId, 10) || 1;
  try {
    const leaveType = String(payload.leaveType || '').trim().toUpperCase();
    const startDate = String(payload.startDate || '').trim();
    const endDate = String(payload.endDate || '').trim();
    const reason = String(payload.reason || '').trim();

    if (!leaveType || !startDate || !endDate || !reason) {
      return failure('Leave type, start date, end date, and reason are required.', 400);
    }

    const startDt = new Date(startDate);
    const endDt = new Date(endDate);
    if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime())) {
      return failure('Valid ISO dates are required for startDate and endDate.', 400);
    }
    if (endDt < startDt) {
      return failure('Leave endDate cannot be earlier than startDate.', 400);
    }

    const computedDays = Math.max(1, Math.round((endDt.getTime() - startDt.getTime()) / 86400000) + 1);
    const days = payload.daysCount !== undefined && payload.daysCount !== null && String(payload.daysCount).trim() !== ''
      ? parseInt(payload.daysCount, 10)
      : computedDays;
    if (!Number.isInteger(days) || days <= 0 || days > 365) {
      return failure('Leave daysCount must be a positive integer between 1 and 365.', 400);
    }

    const callerRole = String(actorUser?.role || '').trim().toUpperCase();
    const isHrOrExec = HR_ADMIN_ROLE_SET.has(callerRole);
    const actorFullName = `${actorUser?.firstName || ''} ${actorUser?.lastName || ''}`.trim() || actorUser?.email || 'Staff Member';

    let sid = null;
    let resolvedStaffName = actorFullName;
    let resolvedStaffRole = callerRole || 'STAFF';
    let resolvedStaffEmail = actorUser?.email || '';

    if (isHrOrExec && (payload.staffId || payload.staffName)) {
      if (payload.staffId) {
        const candidateId = parseInt(payload.staffId, 10);
        if (!Number.isInteger(candidateId) || candidateId <= 0) {
          return failure('Provided staffId must be a valid positive user ID.', 400);
        }
        const targetUser = await prisma.user.findFirst({
          where: { id: candidateId, isDeleted: false },
          select: { id: true, tenantId: true, firstName: true, lastName: true, email: true, role: true }
        }).catch(() => null);
        if (!targetUser) {
          return failure('Target staff member not found.', 404);
        }
        if (Number(targetUser.tenantId) !== tid) {
          return failure('Forbidden: Cannot submit leave for a staff member in another institution.', 403);
        }
        sid = targetUser.id;
        resolvedStaffName = String(payload.staffName || '').trim() || `${targetUser.firstName || ''} ${targetUser.lastName || ''}`.trim() || targetUser.email;
        resolvedStaffRole = targetUser.role || String(payload.staffRole || 'STAFF').trim().toUpperCase();
        resolvedStaffEmail = targetUser.email || '';
      } else {
        resolvedStaffName = String(payload.staffName || '').trim() || actorFullName;
        resolvedStaffRole = String(payload.staffRole || 'STAFF').trim().toUpperCase();
      }
    } else if (actorUser) {
      sid = Number.isInteger(Number(actorUser.id)) && Number(actorUser.id) > 0 ? Number(actorUser.id) : null;
      if (!sid && actorUser.email) {
        const dbSelf = await prisma.user.findFirst({
          where: { tenantId: tid, email: { equals: String(actorUser.email).trim(), mode: 'insensitive' }, isDeleted: false },
          select: { id: true }
        }).catch(() => null);
        if (dbSelf) sid = dbSelf.id;
      }
    }

    let created = null;
    try {
      const result = await prisma.$queryRawUnsafe(`
        INSERT INTO staff_leave_requests (tenant_id, staff_id, staff_name, staff_role, leave_type, start_date, end_date, days_count, reason, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING')
        RETURNING *;
      `, tid, sid, resolvedStaffName, resolvedStaffRole, leaveType, startDt, endDt, days, reason);
      if (result && result[0]) created = result[0];
    } catch (_) {
      created = null;
    }

    if (!created) {
      created = {
        id: Date.now(),
        tenant_id: tid,
        tenantId: tid,
        staff_id: sid,
        staff_email: resolvedStaffEmail,
        staff_name: resolvedStaffName,
        staff_role: resolvedStaffRole,
        leave_type: leaveType,
        start_date: startDate,
        end_date: endDate,
        days_count: days,
        reason,
        status: 'PENDING',
        created_at: new Date().toISOString()
      };
      const existing = readTenantLeavesFromStore(tid);
      writeTenantLeavesToStore(tid, [created, ...existing]);
    }

    return success(created, 'Leave request submitted successfully for administrative review');
  } catch (error) {
    if (logger.error) logger.error('HR_CREATE_LEAVE_REQUEST_ERROR', { error: error.message });
    return failure('Failed to submit leave request', 500);
  }
}

async function updateLeaveStatus(requestId, payload = {}, tenantId = 1, actorUser = null) {
  const tid = parseInt(tenantId, 10) || 1;
  try {
    const ridNum = parseInt(requestId, 10);
    let status = String(payload.status || '').trim().toUpperCase();
    if (status === 'DECLINED') status = 'REJECTED';
    const rejectionReason = payload.rejectionReason ? String(payload.rejectionReason).trim() : null;
    const reviewedBy = Number.isInteger(Number(actorUser?.id)) && Number(actorUser.id) > 0 ? Number(actorUser.id) : null;
    const reviewedByName = `${actorUser?.firstName || ''} ${actorUser?.lastName || ''}`.trim() || actorUser?.email || 'HR Officer';
    const reviewedByLabel = reviewedByName;

    const valid = ['PENDING', 'APPROVED', 'REJECTED'];
    if (!valid.includes(status)) {
      return failure('Invalid leave status. Must be PENDING, APPROVED, or REJECTED.', 400);
    }

    let updatedRow = null;
    if (!Number.isNaN(ridNum)) {
      try {
        const updated = await prisma.$queryRawUnsafe(`
          UPDATE staff_leave_requests
          SET status = $1,
              reviewed_by = $2,
              rejection_reason = $3,
              updated_at = NOW()
          WHERE id = $4 AND tenant_id = $5
          RETURNING *;
        `, status, reviewedByLabel, rejectionReason, ridNum, tid);
        if (updated && updated.length > 0) updatedRow = updated[0];
      } catch (pgErr) {
        if (logger?.warn) logger.warn('HR_LEAVE_PG_UPDATE_WARN', { error: pgErr.message });
        updatedRow = null;
      }
    }

    const existingStore = readTenantLeavesFromStore(tid);
    const storeIdx = existingStore.findIndex((r) => String(r.id) === String(requestId));
    if (storeIdx >= 0) {
      existingStore[storeIdx] = {
        ...existingStore[storeIdx],
        status,
        reviewed_by: reviewedBy || null,
        reviewed_by_name: reviewedByName,
        rejection_reason: rejectionReason,
        reviewed_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      writeTenantLeavesToStore(tid, existingStore);
      if (!updatedRow) updatedRow = existingStore[storeIdx];
    }

    if (!updatedRow) {
      return failure('Leave request not found for this institution.', 404);
    }

    await prisma.auditLog.create({
      data: {
        tenantId: tid,
        userId: reviewedBy,
        module: 'HR',
        action: 'LEAVE_STATUS_UPDATED',
        details: `Leave request #${requestId} updated to ${status} by ${reviewedByLabel}${rejectionReason ? ` (${rejectionReason})` : ''}`
      }
    }).catch(() => {});

    return success(updatedRow, `Leave request status updated to ${status}`);
  } catch (error) {
    if (logger.error) logger.error('HR_UPDATE_LEAVE_STATUS_ERROR', { error: error.message });
    return failure('Failed to update leave request status', 500);
  }
}

async function getStats(tenantId = 1) {
  const tid = parseInt(tenantId, 10) || 1;
  try {
    const profilesRes = await getStaffProfiles(tid, { role: 'HR' });
    const records = profilesRes.success ? (profilesRes.data?.records || []) : [];
    const activeRecords = records.filter((r) => r.isActive !== false);
    const staffCount = activeRecords.length;
    const realPayrollSum = Number(
      activeRecords.reduce((sum, r) => sum + (parseFloat(r.baseSalary ?? r.salary ?? 0) || 0), 0).toFixed(2)
    );

    let pgRows = [];
    try {
      pgRows = await prisma.$queryRawUnsafe(`
        SELECT id, status, start_date, end_date
        FROM staff_leave_requests
        WHERE tenant_id = $1;
      `, tid);
    } catch (_) {
      pgRows = [];
    }

    const storeRows = readTenantLeavesFromStore(tid);
    const seenIds = new Set((pgRows || []).map((r) => String(r.id)));
    const allLeaves = [...(pgRows || []), ...storeRows.filter((r) => !seenIds.has(String(r.id)))];
    const todayStr = new Date().toISOString().split('T')[0];

    const onLeaveCount = allLeaves.filter((lv) => {
      if (String(lv.status || '').toUpperCase() !== 'APPROVED') return false;
      const s = lv.start_date ? new Date(lv.start_date).toISOString().split('T')[0] : '';
      const e = lv.end_date ? new Date(lv.end_date).toISOString().split('T')[0] : '';
      return Boolean(s && e && s <= todayStr && e >= todayStr);
    }).length;
    const pendingLeaveRequests = allLeaves.filter((lv) => String(lv.status || '').toUpperCase() === 'PENDING').length;
    const approvedLeavesTotal = allLeaves.filter((lv) => String(lv.status || '').toUpperCase() === 'APPROVED').length;

    return success({
      totalStaff: staffCount,
      totalRegisteredStaff: records.length,
      onLeaveCount,
      pendingLeaveRequests,
      approvedLeavesTotal,
      monthlyPayrollObligation: realPayrollSum
    });
  } catch (error) {
    if (logger.error) logger.error('HR_GET_STATS_ERROR', { error: error.message });
    return failure('Failed to retrieve HR telemetry', 500);
  }
}

// Default positions template strictly for Sovereign Tenant (#1) initial governance setup
const DEFAULT_POSITIONS_TEMPLATE = [
  { id: 'pos-1', title: 'Head of Academics', department: 'Academic Directorate', schoolTier: 'ALL', tierLabel: 'Institution-Wide', responsibilities: 'Curriculum oversight, academic quality audits, and syllabus delivery across all tiers.' },
  { id: 'pos-2', title: 'Vice Chancellor', department: 'Executive Governance', schoolTier: 'UNIVERSITY', tierLabel: 'University', responsibilities: 'Executive oversight of university academic planning, research governance, and collegiate boards.' },
  { id: 'pos-3', title: 'Assistant Headmaster (Academics)', department: 'Academic Administration', schoolTier: 'SHS', tierLabel: 'Senior High School', responsibilities: 'Timetable coordination, academic evaluations, faculty syllabus reviews, and teacher schedules.' },
  { id: 'pos-4', title: 'Assistant Headmaster (Administration)', department: 'Operations & Discipline', schoolTier: 'SHS', tierLabel: 'Senior High School', responsibilities: 'Campus discipline, non-teaching staff supervision, logistics, and student welfare.' },
  { id: 'pos-5', title: 'Head of Department (Science & STEM)', department: 'Faculty of Natural Sciences', schoolTier: 'SHS', tierLabel: 'Senior High School', responsibilities: 'Physics, Chemistry, and Biology laboratory safety, faculty lesson plans, and practical exams.' },
  { id: 'pos-6', title: 'Head of Department (Humanities & Arts)', department: 'Faculty of Arts', schoolTier: 'SHS', tierLabel: 'Senior High School', responsibilities: 'Literature, History, and Government curriculum coordination.' },
  { id: 'pos-7', title: 'Head of Junior High School (JHS)', department: 'Basic & Junior Secondary', schoolTier: 'JHS', tierLabel: 'Junior High School', responsibilities: 'Supervision of Grades 7-9 (JHS 1-3), mock BECE exams, and student transition assessments.' },
  { id: 'pos-8', title: 'Head of Department (JHS Math & ICT)', department: 'Junior High Academic Wing', schoolTier: 'JHS', tierLabel: 'Junior High School', responsibilities: 'Core math, computing lab practicals, and BECE STEM candidates preparation.' },
  { id: 'pos-9', title: 'Head of Basic School', department: 'Primary Directorate', schoolTier: 'BASIC', tierLabel: 'Basic School (KG & Primary)', responsibilities: 'Foundational literacy, numeracy, child protection, and early childhood learning governance.' },
  { id: 'pos-10', title: 'Dean of Faculty (Computing & Engineering)', department: 'Collegiate Directorate', schoolTier: 'UNIVERSITY', tierLabel: 'University', responsibilities: 'Undergraduate and postgraduate curriculum, faculty research grants, and departmental leadership.' },
  { id: 'pos-11', title: 'Dean of Students', department: 'Student Affairs', schoolTier: 'UNIVERSITY', tierLabel: 'University', responsibilities: 'Campus life, student leadership council, hall residences, and disciplinary council.' },
  { id: 'pos-12', title: 'Registrar', department: 'Registry & Records', schoolTier: 'UNIVERSITY', tierLabel: 'University', responsibilities: 'Academic transcripts, matriculation, congregation, student records custody, and council minutes.' }
];

async function getPositions(tenantId = 1) {
  try {
    const tid = parseInt(tenantId, 10) || 1;
    const store = readPersistentStore();

    // Unify Headmaster/Chancellor Institutional Positions with HR Positions directory
    const institutionalPositions = (Array.isArray(store.institutionalPositions) ? store.institutionalPositions : [])
      .filter((p) => (parseInt(p.tenantId || 1, 10) || 1) === tid)
      .map((p) => ({
        id: p.id,
        tenantId: tid,
        title: p.title,
        code: p.code,
        department: p.department || 'Institutional Leadership',
        schoolTier: 'ALL',
        tierLabel: p.category || 'Institutional Position',
        responsibilities: p.mandate || '',
        capabilities: p.capabilities || [],
        status: p.status || 'ACTIVE',
        source: 'INSTITUTIONAL_POSITIONS',
        createdAt: p.createdAt
      }));

    const byTenant = store.hrPositions?.[String(tid)];
    const legacyList = Array.isArray(byTenant)
      ? byTenant
      : (tid === 1 ? [...DEFAULT_POSITIONS_TEMPLATE] : []);

    const seenKeys = new Set(institutionalPositions.map((p) => `${String(p.title || '').toLowerCase()}::${String(p.department || '').toLowerCase()}`));
    const merged = [
      ...institutionalPositions,
      ...legacyList.filter((p) => !seenKeys.has(`${String(p.title || '').toLowerCase()}::${String(p.department || '').toLowerCase()}`))
    ];
    return success({ count: merged.length, positions: merged });
  } catch (error) {
    return failure('Failed to fetch positions', 500);
  }
}

async function createPosition(payload = {}, tenantId = 1, creatorUser = null) {
  try {
    const tid = parseInt(tenantId, 10) || 1;
    const { title, department = 'General Faculty', schoolTier = 'ALL', responsibilities = '' } = payload;
    if (!title || !String(title).trim()) {
      return failure('Position title is required.', 400);
    }
    const tierMap = {
      BASIC: 'Basic School (KG & Primary)',
      JHS: 'Junior High School',
      SHS: 'Senior High School',
      UNIVERSITY: 'University',
      ALL: 'Institution-Wide'
    };
    const newPos = {
      id: `pos-${Date.now()}`,
      tenantId: tid,
      title: String(title).trim(),
      department: String(department || 'General Faculty').trim(),
      schoolTier: String(schoolTier || 'ALL').toUpperCase(),
      tierLabel: tierMap[String(schoolTier || 'ALL').toUpperCase()] || 'Institution-Wide',
      responsibilities: String(responsibilities || '').trim(),
      createdAt: new Date().toISOString()
    };
    const store = readPersistentStore();
    const existingLegacy = Array.isArray(store.hrPositions?.[String(tid)])
      ? store.hrPositions[String(tid)]
      : (tid === 1 ? [...DEFAULT_POSITIONS_TEMPLATE] : []);
    const updated = [newPos, ...existingLegacy];
    writePersistentStore((curr) => ({
      ...curr,
      hrPositions: { ...(curr.hrPositions || {}), [String(tid)]: updated }
    }));

    // Mirror into Institutional Positions engine when created by Headmaster/Admin so it gets a real working office
    const roleUpper = String(creatorUser?.role || '').toUpperCase();
    if (['ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'DEVELOPER'].includes(roleUpper)) {
      try {
        const positionsService = require('../positions/positions.service');
        positionsService.createPosition(tid, creatorUser, {
          title: newPos.title,
          department: newPos.department,
          mandate: newPos.responsibilities || `Serve officially as ${newPos.title}.`,
          capabilities: Array.isArray(payload.capabilities) ? payload.capabilities : ['DEPARTMENT_WORKFLOW']
        });
      } catch { }
    }

    return success(newPos, `Position '${newPos.title}' created successfully for ${newPos.tierLabel}.`);
  } catch (error) {
    return failure('Failed to create staff position', 500);
  }
}

async function deletePosition(positionId, tenantId = 1) {
  try {
    const tid = parseInt(tenantId, 10) || 1;
    const store = readPersistentStore();
    const existingLegacy = Array.isArray(store.hrPositions?.[String(tid)])
      ? store.hrPositions[String(tid)]
      : (tid === 1 ? [...DEFAULT_POSITIONS_TEMPLATE] : []);
    const filtered = existingLegacy.filter((p) => String(p.id) !== String(positionId));
    if (filtered.length === existingLegacy.length) {
      return failure('HR position not found for this institution.', 404);
    }
    writePersistentStore((curr) => ({
      ...curr,
      hrPositions: { ...(curr.hrPositions || {}), [String(tid)]: filtered }
    }));
    return success(null, 'Position deleted successfully');
  } catch (error) {
    return failure('Failed to delete position', 500);
  }
}

async function getStaffAssignments(tenantId = 1, actorUser = null) {
  try {
    const tid = parseInt(tenantId, 10) || 1;
    const callerRole = String(actorUser?.role || '').trim().toUpperCase();
    const canViewContact = !actorUser || HR_FINANCE_ROLE_SET.has(callerRole);
    const store = readPersistentStore();

    // Unify Headmaster/Chancellor appointed officeholders into HR Staff Assignments directory
    const institutionalAssignments = (Array.isArray(store.positionAssignments) ? store.positionAssignments : [])
      .filter((a) => (parseInt(a.tenantId || 1, 10) || 1) === tid && a.status !== 'REVOKED')
      .map((a) => ({
        id: a.id,
        tenantId: tid,
        staffId: a.userId,
        staffName: a.userName,
        ...(canViewContact ? { staffEmail: a.userEmail } : {}),
        staffRole: a.userBaseRole,
        positionId: a.positionId,
        positionTitle: a.positionTitle,
        schoolTier: 'ALL',
        department: a.department,
        assignedDate: String(a.appointedAt || '').split('T')[0],
        notes: canViewContact ? (a.appointmentNotes || '') : '',
        source: 'INSTITUTIONAL_POSITIONS'
      }));

    const byTenant = store.hrAssignments?.[String(tid)];
    const legacyList = (Array.isArray(byTenant) ? byTenant : []).map((a) => {
      if (canViewContact) return a;
      const { staffEmail: _e, notes: _n, ...safe } = a;
      return safe;
    });
    const seen = new Set(institutionalAssignments.map((a) => `${String(a.staffName || '').toLowerCase()}::${String(a.positionTitle || '').toLowerCase()}`));
    const merged = [
      ...institutionalAssignments,
      ...legacyList.filter((a) => !seen.has(`${String(a.staffName || '').toLowerCase()}::${String(a.positionTitle || '').toLowerCase()}`))
    ];
    return success({ count: merged.length, assignments: merged });
  } catch (error) {
    return failure('Failed to fetch staff assignments', 500);
  }
}

async function assignStaffPosition(payload = {}, tenantId = 1, actorUser = null) {
  try {
    const tid = parseInt(tenantId, 10) || 1;
    const callerRole = String(actorUser?.role || '').trim().toUpperCase();
    const isExecutive = ['DEVELOPER', 'ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR'].includes(callerRole);
    const { staffId, staffName, staffEmail, positionTitle, schoolTier = 'ALL', department = 'Academics', notes = '' } = payload;
    const cleanTitle = String(positionTitle || '').trim();
    if (!cleanTitle) {
      return failure('positionTitle is required.', 400);
    }

    let resolvedId = staffId;
    let resolvedName = String(staffName || '').trim();
    let resolvedEmail = String(staffEmail || '').trim();

    if (staffId !== undefined && staffId !== null && String(staffId).trim() !== '') {
      if (!/^\d+$/.test(String(staffId).trim())) {
        return failure('staffId must be a valid positive numeric user ID.', 400);
      }
      const uid = parseInt(staffId, 10);
      const userRec = await prisma.user.findFirst({
        where: { id: uid, isDeleted: false },
        select: { id: true, tenantId: true, firstName: true, lastName: true, email: true, role: true }
      }).catch(() => null);
      if (!userRec) {
        return failure('Staff member not found.', 404);
      }
      if (Number(userRec.tenantId) !== tid) {
        return failure('Forbidden: Cannot assign position to a staff member from another institution.', 403);
      }
      if (!isExecutive && ['ADMIN', 'SUPER_ADMIN', 'DEVELOPER'].includes(String(userRec.role || '').toUpperCase())) {
        return failure('Forbidden: HR cannot assign governance positions to executive administrator accounts.', 403);
      }
      resolvedId = userRec.id;
      if (!resolvedName) resolvedName = `${userRec.firstName || ''} ${userRec.lastName || ''}`.trim() || userRec.email;
      if (!resolvedEmail) resolvedEmail = userRec.email;
    }

    const effStaffId = resolvedId || (resolvedName ? Date.now() : null);
    if (!effStaffId) {
      return failure('staffId or staffName and positionTitle are required.', 400);
    }

    const store = readPersistentStore();
    const list = Array.isArray(store.hrAssignments?.[String(tid)]) ? [...store.hrAssignments[String(tid)]] : [];
    const existingIdx = list.findIndex((a) => String(a.staffId) === String(effStaffId));
    const record = {
      tenantId: tid,
      staffId: parseInt(effStaffId, 10) || effStaffId,
      staffName: resolvedName || `Staff Member #${effStaffId}`,
      staffEmail: resolvedEmail,
      positionTitle: cleanTitle,
      schoolTier: String(schoolTier || 'ALL').toUpperCase(),
      department: String(department || 'Academics').trim(),
      assignedDate: new Date().toISOString().split('T')[0],
      notes: String(notes || '').trim()
    };
    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.unshift(record);
    }
    writePersistentStore((curr) => ({
      ...curr,
      hrAssignments: { ...(curr.hrAssignments || {}), [String(tid)]: list }
    }));
    return success(record, `Staff member '${record.staffName}' successfully assigned to '${cleanTitle}' (${record.schoolTier})!`);
  } catch (error) {
    return failure('Failed to assign staff position', 500);
  }
}

async function getStatus() {
  return {
    module: 'hr',
    status: 'OPERATIONAL',
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  };
}

module.exports = {
  getStaffProfiles,
  updateStaffMember,
  calculateSalaryGrouping,
  getLeaveRequests,
  createLeaveRequest,
  updateLeaveStatus,
  getStats,
  getStatus,
  getPositions,
  createPosition,
  deletePosition,
  getStaffAssignments,
  assignStaffPosition
};


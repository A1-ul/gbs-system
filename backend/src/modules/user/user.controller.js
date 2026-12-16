const userService = require('./user.service');
const { AppError } = require('../../middleware/error.middleware');

const getUsers = async (req, res, next) => {
  try {
    if (req.user && req.user.role !== 'SUPER_ADMIN' && req.user.role !== 'DEVELOPER') {
      const userTenantId = req.user.tenantId || req.tenantId;
      if (userTenantId) {
        const prismaClient = require('../../core/database/prisma.client');
        const tenantRecord = await prismaClient.tenant.findUnique({
          where: { id: Number(userTenantId) }
        }).catch(() => null);
        if (tenantRecord && (tenantRecord.status === 'LOCKED' || tenantRecord.status === 'SUSPENDED' || tenantRecord.isLocked === true)) {
          return res.status(403).json({
            success: false,
            status: 'fail',
            code: 'AUTH_ACCOUNT_LOCKED',
            message: `Access Denied: Your institutional enclave '${tenantRecord.name}' is currently LOCKED or SUSPENDED.`
          });
        }
      }

      if (req.query.tenantId) {
        const userTid = String(req.user.tenantId || req.tenantId || '');
        const queryTid = String(req.query.tenantId);
        if (userTid && queryTid && userTid !== queryTid) {
          return res.status(403).json({
            success: false,
            status: 'fail',
            code: 'TENANT_CROSS_ACCESS_FORBIDDEN',
            message: 'Access denied: Cross-tenant data querying or manipulation is strictly forbidden.'
          });
        }
      }
    }

    const tenantId = req.user && (req.user.role === 'SUPER_ADMIN' || req.user.role === 'DEVELOPER')
      ? req.query.tenantId
      : (req.tenantId || req.user?.tenantId);

    const users = await userService.getUsers(tenantId, req.query.role);
    res.status(200).json({
      status: 'success',
      results: users.length,
      data: { users }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/users/counts-by-role
 * Real-time PostgreSQL role count aggregator
 */
const getUserCounts = async (req, res, next) => {
  try {
    const tenantId = req.user && (req.user.role === 'SUPER_ADMIN' || req.user.role === 'DEVELOPER')
      ? req.query.tenantId
      : (req.tenantId || req.user?.tenantId);

    const data = await userService.getUserCountsByRole(tenantId);
    res.status(200).json({
      status: 'success',
      data
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/users/by-role/:role
 * Cross-Check query: Get actual registered user list for that role
 */
const getUsersByRole = async (req, res, next) => {
  try {
    const tenantId = req.user && (req.user.role === 'SUPER_ADMIN' || req.user.role === 'DEVELOPER')
      ? req.query.tenantId
      : (req.tenantId || req.user?.tenantId);

    const users = await userService.getUsersByRole(tenantId, req.params.role);
    res.status(200).json({
      status: 'success',
      results: users.length,
      role: req.params.role.toUpperCase(),
      data: { users }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/users/:id/profile-verification
 * Reveal full profile for Admin inspection
 */
const getProfileVerification = async (req, res, next) => {
  try {
    const user = await userService.getUserProfileVerification(req.params.id, req.user);
    res.status(200).json({
      status: 'success',
      data: { user }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/v1/users/:id/verify
 * Admin verifies user qualifications
 */
const verifyUser = async (req, res, next) => {
  try {
    const user = await userService.verifyUserAccount(req.params.id, req.user, req.body.notes);
    res.status(200).json({
      status: 'success',
      message: `User account ${user.email} verified and approved successfully.`,
      data: { user }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/v1/users/:id/status
 * Admin activates, deactivates, or locks account
 */
const updateStatus = async (req, res, next) => {
  try {
    const user = await userService.updateUserStatus(req.params.id, req.user, req.body);
    res.status(200).json({
      status: 'success',
      message: `User account ${user.email} status updated successfully.`,
      data: { user }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/users/:id
 * Admin removes unqualified user
 */
const removeUser = async (req, res, next) => {
  try {
    const user = await userService.removeUserAccount(req.params.id, req.user, req.body?.reason);
    res.status(200).json({
      status: 'success',
      message: `User account ${user.email} removed from system.`,
      data: { user }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/users
 * Administrative create user
 */
const createUser = async (req, res, next) => {
  try {
    const callerRole = String(req.user?.role || '').trim().toUpperCase();
    const tenantId = callerRole === 'DEVELOPER'
      ? (req.body.tenantId || req.user.tenantId)
      : (req.tenantId || req.user?.tenantId);

    const user = await userService.createUser(req.body, tenantId);
    res.status(201).json({
      status: 'success',
      data: { user }
    });
  } catch (error) {
    next(error);
  }
};

const HR_ALLOWED_DIRECT_STAFF_ROLES = new Set([
  'TEACHER', 'STAFF', 'SECRETARY', 'ACCOUNTANT', 'HR', 'CLINIC_DOCTOR', 'CLINIC_NURSE'
]);

const registerStaffDirect = async (req, res, next) => {
  try {
    const callerRole = String(req.user?.role || '').trim().toUpperCase();
    const requestedRole = String(req.body?.role || 'STAFF').trim().toUpperCase();
    const isExecutive = ['DEVELOPER', 'SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR'].includes(callerRole);

    if (!isExecutive && !HR_ALLOWED_DIRECT_STAFF_ROLES.has(requestedRole)) {
      return next(new AppError(`Forbidden: HR cannot provision privileged or non-staff role '${requestedRole}'.`, 403));
    }

    const tenantId = callerRole === 'DEVELOPER'
      ? (req.body?.tenantId || req.user?.tenantId)
      : (req.tenantId || req.user?.tenantId);

    const payload = { ...req.body, role: requestedRole };
    const user = await userService.createUser(payload, tenantId);
    return res.status(201).json({
      status: 'success',
      data: { user }
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/v1/users/register-staff-otp
 * Headmaster initiates staff registration with OTP to staff mobile
 */
const initiateStaffRegistration = async (req, res, next) => {
  try {
    const tenantId = req.tenantId || req.user?.tenantId || 1;
    const result = await userService.initiateStaffRegistration(req.body, req.user, tenantId);
    res.status(200).json({
      status: 'success',
      message: result.message,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/users/verify-staff-otp
 * Headmaster verifies staff OTP and finalizes creation
 */
const verifyStaffRegistration = async (req, res, next) => {
  try {
    const result = await userService.verifyAndCreateStaff({
      phone: req.body.phone,
      otp: req.body.otp,
      adminUser: req.user
    });
    res.status(201).json({
      status: 'success',
      message: result.message,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/users/pending-staff
 * Retrieve pending staff & role registrations awaiting Headmaster approval
 * plus full categorized queue (PENDING, APPROVED, REJECTED, CALL_TO_REINTERVIEW)
 */
const getPendingStaff = async (req, res, next) => {
  try {
    const requestedTenantId = req.query.tenantId || req.tenantId || req.user?.tenantId;
    const [pending, queue] = await Promise.all([
      userService.getPendingStaff(req.user, requestedTenantId),
      userService.getStaffApplicationsQueue(req.user, requestedTenantId)
    ]);
    res.status(200).json({
      status: 'success',
      results: pending.length,
      data: {
        pendingStaff: pending,
        applications: queue,
        counts: queue.counts
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/users/staff-applications
 * Dedicated Headmaster Staff Membership Applications Queue (Pending, Approved, Rejected, Call to Re-interview)
 */
const getStaffApplicationsQueue = async (req, res, next) => {
  try {
    const requestedTenantId = req.query.tenantId || req.tenantId || req.user?.tenantId;
    const queue = await userService.getStaffApplicationsQueue(req.user, requestedTenantId);
    res.status(200).json({
      success: true,
      status: 'success',
      data: queue
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/users/reinterview-staff
 * Headmaster calls a staff applicant for re-interview before final approval
 */
const reinterviewStaff = async (req, res, next) => {
  try {
    const result = await userService.reinterviewStaffAccount(req.body || {}, req.user);
    res.status(200).json({
      success: true,
      status: 'success',
      code: 'STAFF_CALLED_FOR_REINTERVIEW',
      message: `Applicant ${result.email || result.staffId} has been moved to Call to Re-interview. ${result.scheduleSummary}`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/users/approve-staff
 * Headmaster approves pending staff registration across PostgreSQL & persistent store
 */
const approveStaff = async (req, res, next) => {
  try {
    const result = await userService.approveStaffAccount(req.body || {}, req.user);
    res.status(200).json({
      status: 'success',
      message: `Staff member ${result.name || result.email || result.staffId} approved and activated for ${result.role} dashboard access.`,
      data: result
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/users/reject-staff
 * Headmaster declines pending staff registration
 */
const rejectStaff = async (req, res, next) => {
  try {
    const result = await userService.rejectStaffAccount(req.body || {}, req.user);
    res.status(200).json({
      status: 'success',
      message: 'Staff registration request declined and blocked from system access by Headmaster.',
      data: result
    });
  } catch (error) {
    next(error);
  }
};

const localeService = require('../locale/locale.service');

const getLocalePreferences = async (req, res, next) => {
  try {
    const tenantId = req.tenantId || req.user?.tenantId || 1;
    const userKey = localeService.normalizeUserKey(req.user || {}, tenantId);
    const role = String(req.user?.role || '').toUpperCase();
    const resolved = localeService.resolveEffectiveLocaleForUser({ tenantId, userKey, role });
    res.status(200).json({
      status: 'success',
      data: {
        ...resolved,
        preferences: resolved
      }
    });
  } catch (error) {
    next(error);
  }
};

const updateLocalePreferences = async (req, res, next) => {
  try {
    const tenantId = req.tenantId || req.user?.tenantId || 1;
    const userKey = localeService.normalizeUserKey(req.user || {}, tenantId);
    const role = String(req.user?.role || '').toUpperCase();
    const resolved = localeService.updateUserLocalePreference({
      tenantId,
      userKey,
      countryCode: req.body?.countryCode || req.body?.country || null,
      languageCode: req.body?.languageCode || req.body?.language || null,
      actor: req.user || { role }
    });

    res.status(200).json({
      status: 'success',
      message: role === 'DEVELOPER'
        ? `Developer portal language updated to ${resolved.language.nativeName} (${resolved.country.flag} ${resolved.country.name}).`
        : localeService.HEADMASTER_ROLES.has(role)
          ? `Institution-wide language updated to ${resolved.language.nativeName} (${resolved.country.flag} ${resolved.country.name}) across all staff, student, parent & bursar portals.`
          : `Personal portal language updated to ${resolved.language.nativeName} (${resolved.country.flag} ${resolved.country.name}).`,
      data: { ...resolved, preferences: resolved }
    });
  } catch (error) {
    next(error);
  }
};

const crypto = require('crypto');
const { readPersistentStore, writePersistentStore } = require('../../core/database/persistentStore');

function buildOfficialIdCardPayload(targetUser = {}, tenantInfo = {}, savedPhoto = null) {
  const roleUpper = String(targetUser.role || 'MEMBER').trim().toUpperCase();
  const isStudent = roleUpper === 'STUDENT';
  const isParent = roleUpper === 'PARENT';
  const isAlumni = roleUpper === 'ALUMNI';

  const cardType = isStudent
    ? 'OFFICIAL STUDENT ID CARD'
    : isParent
      ? 'OFFICIAL GUARDIAN MEMBERSHIP CARD'
      : isAlumni
        ? 'OFFICIAL ALUMNI MEMBERSHIP CARD'
        : 'OFFICIAL STAFF ID CARD';

  const roleLabels = {
    ADMIN: 'Headmaster / Principal',
    SUPER_ADMIN: 'Executive Headmaster / Director',
    HEADMASTER: 'Headmaster / Principal',
    PRINCIPAL: 'Principal',
    CHANCELLOR: 'Chancellor / Vice-Chancellor',
    TEACHER: 'Academic Faculty / Teacher',
    LECTURER: 'Faculty Lecturer',
    SECRETARY: 'School Secretary',
    ACCOUNTANT: 'Accountant / Bursar',
    HR: 'Human Resources Officer',
    STAFF: 'Campus Operations Staff',
    CLINIC_DOCTOR: 'School Clinic Doctor',
    CLINIC_NURSE: 'School Clinic Nurse',
    STUDENT: 'Enrolled Student Scholar',
    PARENT: 'Verified Parent / Guardian',
    ALUMNI: 'Graduated Alumni Member'
  };

  const tid = parseInt(targetUser.tenantId || tenantInfo.id || 1, 10) || 1;
  const year = new Date().getFullYear();
  const idPrefix = isStudent ? 'STU' : isParent ? 'GRD' : isAlumni ? 'ALM' : 'STF';
  const rawSerial = String(targetUser.admissionNumber || targetUser.staffId || targetUser.employeeId || targetUser.id || '0001')
    .replace(/[^A-Za-z0-9-]/g, '')
    .toUpperCase();
  const memberIdCode = rawSerial.includes('-') ? rawSerial : `${idPrefix}-${year}-${String(rawSerial).padStart(4, '0')}`;
  const fullName = `${targetUser.firstName || ''} ${targetUser.lastName || ''}`.trim() || targetUser.name || targetUser.email || 'Institutional Member';
  const schoolName = tenantInfo.preferredSchoolName || tenantInfo.schoolName || tenantInfo.name || targetUser.tenant?.name || 'Official Registered Institution';
  const schoolLogo = tenantInfo.schoolLogo || tenantInfo.logoUrl || targetUser.tenant?.logoUrl || null;
  const schoolCode = tenantInfo.code || targetUser.tenant?.code || `SCH-${tid}`;
  const departmentOrClass =
    targetUser.className ||
    targetUser.department ||
    targetUser.gradeLevel ||
    (isStudent ? 'Registered Active Class' : isParent ? 'Parent & Guardian Association' : isAlumni ? 'Convocation Alumni Registry' : `${roleLabels[roleUpper] || roleUpper} Department`);

  const verificationHash = crypto
    .createHash('sha256')
    .update(`${tid}|${memberIdCode}|${String(targetUser.email || '').toLowerCase()}|${roleUpper}`)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();

  const issuedAt = targetUser.createdAt ? new Date(targetUser.createdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];
  const validUntil = `${year + 1}-09-30`;

  return {
    cardType,
    memberIdCode,
    fullName,
    role: roleUpper,
    positionTitle: roleLabels[roleUpper] || roleUpper,
    departmentOrClass,
    email: targetUser.email || '',
    phone: targetUser.phone || targetUser.phoneNumber || targetUser.registrationProfile?.phone || targetUser.registrationProfile?.whatsappPhone || 'Registered on File',
    bloodGroup: targetUser.bloodGroup || null,
    tenantId: tid,
    schoolName,
    schoolLogo,
    schoolCode,
    issuedAt,
    validUntil,
    status: targetUser.isActive === false || targetUser.isLocked ? 'INACTIVE' : 'ACTIVE_VERIFIED',
    photoUrl: savedPhoto || targetUser.avatarUrl || targetUser.profilePhoto || null,
    verificationCode: `GBS-${schoolCode}-${verificationHash}`,
    qrPayload: `GBS-ID|${schoolCode}|${memberIdCode}|${roleUpper}|${verificationHash}`
  };
}

/**
 * GET /api/v1/users/me/id-card (or GET /api/v1/users/:id/id-card for Headmaster)
 * Generates Official Institutional Membership ID Card (Student ID / Staff ID / etc.)
 * STRICTLY EXCLUDES DEVELOPER ROLE.
 */
const getOfficialIdCard = async (req, res, next) => {
  try {
    const requesterRole = String(req.user?.role || '').trim().toUpperCase();
    const requestedTargetId = req.params?.id ? String(req.params.id).trim() : null;

    if (!requestedTargetId && requesterRole === 'DEVELOPER') {
      return res.status(403).json({
        success: false,
        status: 'fail',
        code: 'ID_CARD_EXCLUDED_FOR_DEVELOPER',
        message: 'Institutional Membership ID Cards apply to school members only and are strictly excluded for the System Developer.'
      });
    }

    const prismaClient = require('../../core/database/prisma.client');
    const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    let targetUser = req.user;

    if (requestedTargetId && requestedTargetId !== 'me') {
      const canInspectOthers = ['ADMIN', 'SUPER_ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'HR'].includes(requesterRole);
      if (!canInspectOthers) {
        return res.status(403).json({
          success: false,
          status: 'fail',
          message: 'You can only view your own Official Institutional ID Card.'
        });
      }
      if (!/^\d+$/.test(requestedTargetId)) {
        return res.status(400).json({ success: false, status: 'fail', message: 'Member ID must be a positive integer.' });
      }
      const numericId = Number(requestedTargetId);
      const found = numericId > 0
        ? await prismaClient.user.findFirst({
            where: { id: numericId, tenantId: tid },
            include: { tenant: true, registrationProfile: { select: { phone: true, whatsappPhone: true } } }
          }).catch(() => null)
        : null;
      if (!found) {
        return res.status(404).json({ success: false, status: 'fail', message: 'Member account not found in your school.' });
      }
      if (String(found.role || '').toUpperCase() === 'DEVELOPER') {
        return res.status(403).json({
          success: false,
          status: 'fail',
          code: 'ID_CARD_EXCLUDED_FOR_DEVELOPER',
          message: 'Institutional ID Cards are strictly excluded for the System Developer.'
        });
      }
      targetUser = found;
    }

    const reportingService = require('../reporting/reporting.service');
    const [dbTenant, liveBranding] = await Promise.all([
      targetUser.tenant ? Promise.resolve(targetUser.tenant) : prismaClient.tenant.findUnique({ where: { id: tid } }).catch(() => null),
      reportingService.getSchoolBranding(tid).catch(() => null)
    ]);
    const tenantInfo = {
      ...(dbTenant || { id: tid }),
      ...(liveBranding ? {
        name: liveBranding.preferredSchoolName,
        schoolName: liveBranding.preferredSchoolName,
        preferredSchoolName: liveBranding.preferredSchoolName,
        schoolLogo: liveBranding.schoolLogo || dbTenant?.logoUrl || null
      } : {})
    };
    const store = readPersistentStore();
    const photoMap = store.userIdCardPhotos && typeof store.userIdCardPhotos === 'object' ? store.userIdCardPhotos : {};
    const photoKey = `${tid}_${String(targetUser.email || targetUser.id || '').trim().toLowerCase()}`;
    let savedPhoto = photoMap[photoKey]?.photoDataUrl || null;

    if (!savedPhoto) {
      try {
        const loginBgService = require('../login-background/loginBackground.service');
        const ownerDesc = loginBgService.buildOwnerDescriptorFromReqUser({ ...targetUser, tenantId: tid }, 'GBS_SCHOOL');
        const imgRec = await loginBgService.getImageRecordByOwner({
          productId: ownerDesc.productId,
          tenantId: ownerDesc.tenantId,
          ownerAccountKey: ownerDesc.ownerAccountKey,
          includeBinary: true,
          email: ownerDesc.email,
          rawUserId: ownerDesc.rawUserId
        });
        if (imgRec?.hdImageData) {
          const buf = Buffer.isBuffer(imgRec.hdImageData) ? imgRec.hdImageData : Buffer.from(imgRec.hdImageData);
          savedPhoto = `data:${imgRec.mimeType || 'image/jpeg'};base64,${buf.toString('base64')}`;
        }
      } catch { }
    }

    const card = buildOfficialIdCardPayload(targetUser, tenantInfo, savedPhoto);
    return res.status(200).json({
      success: true,
      status: 'success',
      code: 'ID_CARD_GENERATED',
      data: { idCard: card }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/users/me/id-card/photo
 * Saves the authenticated user's real passport photo for their Official Digital Membership ID Card.
 * STRICTLY EXCLUDES DEVELOPER ROLE.
 */
const updateOfficialIdCardPhoto = async (req, res, next) => {
  try {
    const requesterRole = String(req.user?.role || '').trim().toUpperCase();
    if (requesterRole === 'DEVELOPER') {
      return res.status(403).json({
        success: false,
        status: 'fail',
        code: 'ID_CARD_EXCLUDED_FOR_DEVELOPER',
        message: 'Institutional Membership ID Cards are strictly excluded for the System Developer.'
      });
    }

    const photoDataUrl = String(req.body?.photoDataUrl || '').trim();
    const { validateAndDecodeProfileImage } = require('../login-background/imageValidation.util');
    const validatedImage = validateAndDecodeProfileImage(photoDataUrl);
    if (!validatedImage.valid) {
      return res.status(400).json({
        success: false,
        status: 'fail',
        code: validatedImage.code,
        message: validatedImage.message
      });
    }

    const tid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
    const loginBgService = require('../login-background/loginBackground.service');
    const ownerDesc = loginBgService.buildOwnerDescriptorFromReqUser({ ...(req.user || {}), tenantId: tid }, 'GBS_SCHOOL');
    const savedMeta = await loginBgService.saveUserPhotoRecord({
      ...ownerDesc,
      validatedImage,
      syncIdCard: true,
      auditAction: 'AUTO',
      ipAddress: req.ip || '127.0.0.1',
      userAgent: req.headers?.['user-agent'] || 'GBS-Client',
      requestId: req.requestId || null
    });

    const reportingService = require('../reporting/reporting.service');
    const liveBranding = await reportingService.getSchoolBranding(tid).catch(() => null);
    const tenantInfoForPhoto = {
      ...(req.user?.tenant || { id: tid }),
      ...(liveBranding ? {
        name: liveBranding.preferredSchoolName,
        schoolName: liveBranding.preferredSchoolName,
        preferredSchoolName: liveBranding.preferredSchoolName,
        schoolLogo: liveBranding.schoolLogo || null
      } : {})
    };
    const card = buildOfficialIdCardPayload(req.user, tenantInfoForPhoto, photoDataUrl);
    if (card && savedMeta) {
      card.imageVersion = savedMeta.imageVersion;
      card.imageWidth = savedMeta.width;
      card.imageHeight = savedMeta.height;
    }
    return res.status(200).json({
      success: true,
      status: 'success',
      code: 'ID_CARD_PHOTO_UPDATED',
      message: 'Your passport photo has been saved to your Official Institutional Membership ID Card.',
      data: { idCard: card }
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getUsers,
  getUserCounts,
  getUsersByRole,
  getProfileVerification,
  verifyUser,
  updateStatus,
  removeUser,
  createUser,
  registerStaffDirect,
  initiateStaffRegistration,
  verifyStaffRegistration,
  getPendingStaff,
  getStaffApplicationsQueue,
  approveStaff,
  rejectStaff,
  reinterviewStaff,
  getLocalePreferences,
  updateLocalePreferences,
  getOfficialIdCard,
  updateOfficialIdCardPhoto
};
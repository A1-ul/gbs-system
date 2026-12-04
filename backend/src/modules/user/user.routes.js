const express = require('express');
const userController = require('./user.controller');
const { protect } = require('../../middleware/auth.middleware');
const { restrictTo } = require('../../middleware/rbac.middleware');

const { tenantStatusGuard, tenantIsolationGuard } = require('../../middleware/tenant.middleware');

const router = express.Router();

// All user directory & management endpoints require valid session authentication & tenant isolation
router.use(protect);
router.use(tenantStatusGuard);
router.use(tenantIsolationGuard);

// 1. Live role count aggregations (Master Blueprint Mandatory Requirement)
router.get('/counts-by-role', userController.getUserCounts);

// 2. Cross-check registered user list by role
router.get('/by-role/:role', userController.getUsersByRole);

// 2b. Headmaster Pending Staff Applications Queue (must sit BEFORE /:id routes)
router.get(
  '/pending-staff',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'DEVELOPER'),
  userController.getPendingStaff
);

router.get(
  '/staff-applications',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'DEVELOPER'),
  userController.getStaffApplicationsQueue
);

router.post(
  '/reinterview-staff',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'DEVELOPER'),
  userController.reinterviewStaff
);

// 2c. Official Institutional Membership ID Card Generator (ALL school roles, strictly EXCLUDING Developer)
router.get('/me/id-card', userController.getOfficialIdCard);
router.put('/me/id-card/photo', userController.updateOfficialIdCardPhoto);
router.get('/:id/id-card', userController.getOfficialIdCard);

// 3. User profile verification & qualification inspection
router.get(
  '/:id/profile-verification',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'HR', 'DEVELOPER'),
  userController.getProfileVerification
);

// 7. General user listing
router.get('/', userController.getUsers);

// 4. Admin qualification verification & approval
router.patch(
  '/:id/verify',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'DEVELOPER'),
  userController.verifyUser
);

// 5. Account status toggle (activate / deactivate / lock)
router.patch(
  '/:id/status',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'DEVELOPER'),
  userController.updateStatus
);

// 6. Admin delete / remove unqualified account
router.delete(
  '/:id',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'DEVELOPER'),
  userController.removeUser
);

// 7. User creation
router.post(
  '/',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'DEVELOPER'),
  userController.createUser
);

// 8. Staff Registration with Mobile OTP (Headmaster only registers their own school staff)
router.post(
  '/register-staff-otp',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'DEVELOPER'),
  userController.initiateStaffRegistration
);

router.post(
  '/verify-staff-otp',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'DEVELOPER'),
  userController.verifyStaffRegistration
);

router.post(
  '/approve-staff',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'DEVELOPER'),
  async (req, res, next) => {
    try {
      const { staffId, userId, id, email, name } = req.body || {};
      const targetId = staffId || userId || id;
      const cleanEmail = email ? String(email).trim().toLowerCase() : null;
      if (!targetId && !cleanEmail) {
        return res.status(400).json({ status: 'fail', message: 'staffId or email is required to approve staff.' });
      }

      const prisma = require('../../core/database/prisma.client');
      const { writePersistentStore } = require('../../core/database/persistentStore');
      const nowIso = new Date().toISOString();
      const requesterRole = String(req.user?.role || '').toUpperCase();
      const isGlobalAdmin = requesterRole === 'DEVELOPER' || requesterRole === 'SUPER_ADMIN';
      const requesterTid = parseInt(req.tenantId || req.user?.tenantId || 1, 10) || 1;
      let dbUpdated = null;

      try {
        const numericId = Number(targetId);
        const whereClause =
          Number.isInteger(numericId) && numericId > 0
            ? { id: numericId }
            : cleanEmail
              ? { email: cleanEmail }
              : null;

        if (whereClause) {
          const found = await prisma.user.findFirst({ where: whereClause });
          if (found) {
            if (!isGlobalAdmin && Number(found.tenantId) !== requesterTid) {
              return res.status(403).json({
                success: false,
                status: 'fail',
                code: 'TENANT_CROSS_ACCESS_FORBIDDEN',
                message: 'Access denied: You can only approve staff belonging to your own school.'
              });
            }
            dbUpdated = await prisma.user.update({
              where: { id: found.id },
              data: { isActive: true, isLocked: false, isDeleted: false }
            });
            const verifierIdNum = Number(req.user?.id);
            await prisma.userRegistrationProfile.updateMany({
              where: { userId: found.id },
              data: {
                verificationStatus: 'VERIFIED',
                verifiedAt: new Date(),
                verifiedBy: Number.isInteger(verifierIdNum) && verifierIdNum > 0 ? verifierIdNum : null
              }
            }).catch(() => { });
          }
        }
      } catch (_) { }

      let matchedStoreRecord = false;
      let crossTenantBlocked = false;
      writePersistentStore((curr) => {
        const approveMatch = (u) => {
          const matchById = targetId && String(u.id) === String(targetId);
          const matchByEmail = cleanEmail && String(u.email || '').toLowerCase() === cleanEmail;
          if (matchById || matchByEmail) {
            const entryTid = parseInt(u.tenantId || 1, 10) || 1;
            if (!isGlobalAdmin && entryTid !== requesterTid) {
              crossTenantBlocked = true;
              return u;
            }
            matchedStoreRecord = true;
            return {
              ...u,
              isApproved: true,
              isActive: true,
              isLocked: false,
              isDeleted: false,
              status: 'ACTIVE',
              verificationStatus: 'VERIFIED',
              approvedAt: nowIso,
              approvedBy: req.user?.email || req.user?.id || 'ADMIN'
            };
          }
          return u;
        };

        const registeredUsers = (curr.registeredUsers || []).map(approveMatch);
        const users = (curr.users || []).map(approveMatch);
        const cleanedDeletedIds = (matchedStoreRecord || dbUpdated)
          ? (Array.isArray(curr.permanentlyDeletedIds) ? curr.permanentlyDeletedIds : []).filter((entry) => {
              const val = String(entry || '').trim().toLowerCase();
              if (cleanEmail && val === cleanEmail) return false;
              if (targetId && (val === String(targetId).toLowerCase() || val === `user:${String(targetId).toLowerCase()}`)) return false;
              if (dbUpdated?.id && val === `user:${String(dbUpdated.id).toLowerCase()}`) return false;
              return true;
            })
          : (Array.isArray(curr.permanentlyDeletedIds) ? curr.permanentlyDeletedIds : []);

        return { ...curr, registeredUsers, users, permanentlyDeletedIds: cleanedDeletedIds };
      });

      if (crossTenantBlocked && !dbUpdated && !matchedStoreRecord) {
        return res.status(403).json({
          success: false,
          status: 'fail',
          code: 'TENANT_CROSS_ACCESS_FORBIDDEN',
          message: 'Access denied: You can only approve staff belonging to your own school.'
        });
      }

      if (!dbUpdated && !matchedStoreRecord) {
        return res.status(404).json({
          success: false,
          status: 'fail',
          code: 'RECORD_NOT_FOUND',
          message: `No pending or registered staff account found matching '${email || targetId}' in your school.`
        });
      }

      return res.status(200).json({
        status: 'success',
        message: `Staff member ${name || email || targetId} verified, approved, and persisted for active duty.`,
        data: {
          staffId: targetId || dbUpdated?.id,
          email: cleanEmail || dbUpdated?.email,
          verificationStatus: 'VERIFIED',
          isApproved: true,
          isActive: true,
          approvedAt: nowIso
        }
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  '/reject-staff',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'DEVELOPER'),
  userController.rejectStaff
);

router.post(
  '/register-staff-direct',
  restrictTo('SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR', 'HR', 'DEVELOPER'),
  userController.registerStaffDirect
);

router.get('/locale-preferences', userController.getLocalePreferences);
router.patch('/locale-preferences', userController.updateLocalePreferences);

module.exports = router;
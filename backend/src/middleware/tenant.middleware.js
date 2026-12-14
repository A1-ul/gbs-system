const { AppError } = require('./error.middleware');
const { isTenantLockedOut, readPersistentStore } = require('../core/database/persistentStore');
const { isDemoSandboxRequest } = require('./demoLimit.middleware');
const { evaluateSubscriptionLifecycle, isProtectedMasterTenant } = require('../utils/subscriptionLifecycle.util');

const HEADMASTER_ROLES = new Set(['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR']);

const RENEWAL_RECOVERY_PATH_PREFIXES = [
  '/api/v1/payments',
  '/api/v1/subscriptions',
  '/api/v1/dev-control/tenant-subscription',
  '/api/v1/dev-control/tenants/',
  '/api/v1/auth',
  '/api/v1/locale',
  '/api/v1/currency',
  '/api/v1/translate',
  '/api/v1/reporting/school-branding',
  '/api/v1/tenants/me/branding',
  '/api/v1/tenants/me/login-background-policy',
  '/api/v1/users/me/id-card',
  '/api/v1/profile/login-background',
  '/api/v1/login-background',
  '/api/v1/video/calls/incoming',
  '/api/v1/sms/inbox'
];

function isRenewalRecoveryRoute(req) {
  const fullPath = String(req.originalUrl || req.url || '').split('?')[0].toLowerCase();
  return RENEWAL_RECOVERY_PATH_PREFIXES.some((prefix) => fullPath.startsWith(prefix));
}

const normalizeTenantNumeric = (val) => {
  if (val === undefined || val === null || val === '') return null;
  const trimmed = String(val).trim();
  if (!trimmed) return null;
  if (trimmed === 'tnt_master_default') return 1;
  const n = parseInt(trimmed, 10);
  return Number.isNaN(n) ? trimmed : n;
};

/**
 * Enterprise Multi-Tenant Data Isolation Guard
 * Enforces strict boundary isolation:
 * Tenant A can NEVER access or mutate records belonging to Tenant B.
 */
const tenantIsolationGuard = (req, res, next) => {
  if (!req.user) {
    return next(new AppError('Authentication required for tenant isolation verification.', 401));
  }

  const userRole = String(req.user.role || '').trim().toUpperCase();
  const isHeadmasterAdmin = ['DEVELOPER', 'SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL'].includes(userRole);

  // Demo Headmaster/Admin walkthroughs explore tenant 1 freely without false isolation locks
  if (isHeadmasterAdmin && isDemoSandboxRequest(req)) {
    req.tenantId = normalizeTenantNumeric(req.query?.tenantId) || 1;
    return next();
  }

  // Developer, Headmaster/Admin, and Super Admin may access institutional management endpoints
  if (isHeadmasterAdmin) {
    const qTid = normalizeTenantNumeric(req.query?.tenantId);
    req.tenantId = typeof qTid === 'number' ? qTid : (normalizeTenantNumeric(req.user.tenantId) || 1);
    return next();
  }

  const userTenantId = normalizeTenantNumeric(req.user.tenantId);
  if (!userTenantId) {
    return next(new AppError('User is not associated with an authorized tenant.', 403));
  }

  // Check if client attempted to tamper with tenantId in params, query, or body
  const requestedTenantId = normalizeTenantNumeric(
    req.params.tenantId || req.query.tenantId || req.body?.tenantId
  );

  if (requestedTenantId !== null && String(requestedTenantId) !== String(userTenantId)) {
    return next(new AppError('Cross-tenant access forbidden. You cannot query or modify data belonging to another tenant.', 403));
  }

  // Force tenantId strictly to authenticated user's tenantId
  req.tenantId = userTenantId;
  if (req.body && typeof req.body === 'object') {
    req.body.tenantId = userTenantId;
  }

  next();
};

/**
 * Tenant Subscription Status Guard
 * Validates live tenant active / trial / grace period / expired-lock status:
 *  - DEVELOPER and Demo Sandbox always pass freely.
 *  - SUSPENDED / DELETED / PENDING institutions block ALL roles (403).
 *  - LOCKED or live past-grace expired subscriptions:
 *      * Block all non-Headmaster roles (Teacher, Student, Parent, Staff, etc.) with 403 SUBSCRIPTION_EXPIRED_LOCKED.
 *      * Allow ONLY Headmaster/Chancellor onto subscription renewal & payment routes (blocking normal school ops with 403 SUBSCRIPTION_RENEWAL_REQUIRED).
 */
const tenantStatusGuard = async (req, res, next) => {
  const userRole = String(req.user?.role || '').trim().toUpperCase();
  if (isDemoSandboxRequest(req) || userRole === 'DEVELOPER') {
    return next();
  }

  const tid = normalizeTenantNumeric(req.user?.tenantId || req.tenantId);
  let tenant = req.user?.tenant || null;

  const isMasterTid = tid === 1 || tid === null || isProtectedMasterTenant({ id: tid, code: tenant?.code });
  if (!isMasterTid && typeof tid === 'number') {
    try {
      const prisma = require('../core/database/prisma.client');
      const dbTenant = await prisma.tenant.findUnique({
        where: { id: tid },
        include: {
          subscriptions: {
            orderBy: { createdAt: 'desc' },
            take: 1
          }
        }
      });
      if (dbTenant) tenant = dbTenant;
    } catch (_) { }
  }

  let dynMatch = null;
  if (!isMasterTid) {
    try {
      const store = readPersistentStore();
      const insts = Array.isArray(store.institutions) ? store.institutions : [];
      dynMatch = insts.find(
        (d) =>
          (tid !== null && String(d.tenantId || d.id) === String(tid)) ||
          (tenant?.code && d.tenantCode && String(d.tenantCode).toLowerCase() === String(tenant.code).toLowerCase())
      ) || null;
    } catch (_) { }
  }

  if (!isMasterTid && isTenantLockedOut({ id: tid, code: tenant?.code || dynMatch?.tenantCode, name: tenant?.name || dynMatch?.institutionName })) {
    return next(new AppError('Access Denied: Your institution has been permanently deleted from the GBS System.', 403));
  }

  if (!isMasterTid && (tenant || dynMatch)) {
    const lifecycle = evaluateSubscriptionLifecycle({
      tenant,
      subscription: tenant?.subscriptions?.[0] || null,
      dynamicInstitution: dynMatch,
      now: new Date()
    });

    if (lifecycle.isDeleted) {
      return next(new AppError('Access Denied: Your institution has been permanently deleted from the GBS System.', 403));
    }
    const rawStatus = String(tenant?.status || dynMatch?.status || '').toUpperCase();
    if (rawStatus === 'PENDING_DEVELOPER_APPROVAL' || rawStatus === 'PENDING_APPROVAL' || tenant?.isApproved === false || dynMatch?.isApproved === false) {
      return next(new AppError('Access Denied: Your institution is awaiting Developer approval.', 403));
    }
    if (lifecycle.isDeveloperSuspended) {
      return next(new AppError('Tenant account is suspended by developer platform.', 403));
    }
    if (lifecycle.isSubscriptionLocked) {
      if (HEADMASTER_ROLES.has(userRole) && isRenewalRecoveryRoute(req)) {
        req.subscriptionRenewalOnly = true;
        return next();
      }
      const err = new AppError(
        HEADMASTER_ROLES.has(userRole)
          ? 'Your school subscription has expired and the grace period has ended. All school records are safely preserved. Please complete subscription renewal to unlock full campus access.'
          : 'Your institution subscription has expired and access is temporarily locked. All school records are safely preserved. Please contact your Headmaster to renew the subscription.',
        403
      );
      err.code = HEADMASTER_ROLES.has(userRole) ? 'SUBSCRIPTION_RENEWAL_REQUIRED' : 'SUBSCRIPTION_EXPIRED_LOCKED';
      return next(err);
    }
  }

  next();
};

module.exports = {
  tenantIsolationGuard,
  tenantStatusGuard
};

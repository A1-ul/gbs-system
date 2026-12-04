'use strict';

/**
 * Unified GBS Tenant Subscription Lifecycle & Expiry Evaluator
 * Shared across devControl.service.js, auth.service.js, tenant.middleware.js, and payments.reconciler.js
 * so countdowns, 14/7/3/1-day warnings, 7-day grace periods, auto-lockout, and renewal extensions
 * follow one exact deterministic source of truth.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_GRACE_DAYS = 7;

function parseSubscriptionMonths(planHint = '', fallbackMonths = 4) {
  const raw = String(planHint || '').trim().toUpperCase();
  if (!raw) return { months: fallbackMonths, isLifetime: false, durationLabel: `${fallbackMonths} Months` };
  if (raw.includes('LIFETIME') || raw.includes('PERMANENT')) {
    return { months: 1200, isLifetime: true, durationLabel: 'Lifetime Joined Subscription' };
  }
  if (raw.includes('12_MONTH') || raw.includes('12 MONTH') || raw.includes('1_YEAR') || raw.includes('1 YEAR') || raw.includes('ANNUAL')) {
    return { months: 12, isLifetime: false, durationLabel: '1 Year (12 Months)' };
  }
  if (raw.includes('9_MONTH') || raw.includes('9 MONTH')) {
    return { months: 9, isLifetime: false, durationLabel: '9 Months' };
  }
  if (raw.includes('6_MONTH') || raw.includes('6 MONTH')) {
    return { months: 6, isLifetime: false, durationLabel: '6 Months' };
  }
  if (raw.includes('4_MONTH') || raw.includes('4 MONTH') || raw.includes('1_TERM') || raw.includes('TERM') || raw.includes('SEMESTER')) {
    const isTrial = raw.includes('TRIAL');
    return {
      months: 4,
      isLifetime: false,
      durationLabel: isTrial ? '4-Month Full Term Free Trial (120 Days)' : '4 Months (Full Term / Semester)'
    };
  }
  if (raw.includes('3_MONTH') || raw.includes('3 MONTH')) {
    return { months: 3, isLifetime: false, durationLabel: '3 Months' };
  }
  if (raw.includes('1_MONTH') || raw.includes('1 MONTH') || raw.includes('MONTHLY')) {
    return { months: 1, isLifetime: false, durationLabel: '1 Month' };
  }
  const numMatch = raw.match(/(\d+)\s*_?\s*MONTH/);
  if (numMatch) {
    const n = Math.max(1, Math.min(120, parseInt(numMatch[1], 10) || fallbackMonths));
    return { months: n, isLifetime: false, durationLabel: `${n} Months` };
  }
  return { months: fallbackMonths, isLifetime: false, durationLabel: `${fallbackMonths} Months` };
}

function addMonthsToDate(baseDate, months, isLifetime = false) {
  const start = baseDate instanceof Date && !Number.isNaN(baseDate.getTime()) ? new Date(baseDate.getTime()) : new Date();
  if (isLifetime) {
    const end = new Date(start.getTime());
    end.setFullYear(end.getFullYear() + 100);
    return end;
  }
  const safeMonths = Math.max(1, Number(months) || 4);
  return new Date(start.getTime() + safeMonths * 30 * DAY_MS);
}

function isProtectedMasterTenant(tenant = {}) {
  const idNum = Number(tenant?.id ?? tenant?.tenantId);
  const code = String(tenant?.code || tenant?.tenantCode || '').trim().toUpperCase();
  return idNum === 1 || code === 'DEFAULT' || code === 'GBS-MAIN' || String(tenant?.id || '') === 'tnt_master_default';
}

function evaluateSubscriptionLifecycle({ tenant = null, subscription = null, dynamicInstitution = null, now = new Date() } = {}) {
  const nowMs = now instanceof Date ? now.getTime() : Date.now();
  const sub = subscription || (Array.isArray(tenant?.subscriptions) ? tenant.subscriptions[0] : null) || null;

  const tenantStatusRaw = String(tenant?.status || dynamicInstitution?.status || 'ACTIVE').trim().toUpperCase();
  const subStatusRaw = String(sub?.status || '').trim().toUpperCase();
  const planName = String(
    sub?.planName ||
    tenant?.planName ||
    dynamicInstitution?.subscriptionPlan ||
    '4-Month Full Term Free Trial (120 Days)'
  ).trim();

  const gracePeriodDays = Math.max(0, Number(sub?.gracePeriodDays ?? dynamicInstitution?.gracePeriodDays ?? DEFAULT_GRACE_DAYS));
  const autoLockEnabled = sub?.autoLock !== false && dynamicInstitution?.autoLock !== false;

  const startDate = sub?.startDate
    ? new Date(sub.startDate)
    : (tenant?.createdAt ? new Date(tenant.createdAt) : (dynamicInstitution?.createdAt ? new Date(dynamicInstitution.createdAt) : new Date(nowMs)));

  let endDate = null;
  if (sub?.endDate) {
    endDate = new Date(sub.endDate);
  } else if (dynamicInstitution?.trialEndDate) {
    endDate = new Date(dynamicInstitution.trialEndDate);
  } else if (dynamicInstitution?.subscriptionEndDate) {
    endDate = new Date(dynamicInstitution.subscriptionEndDate);
  } else {
    endDate = new Date(startDate.getTime() + 120 * DAY_MS);
  }

  const endMs = Number.isFinite(endDate.getTime()) ? endDate.getTime() : (nowMs + 120 * DAY_MS);
  const graceEndMs = endMs + gracePeriodDays * DAY_MS;
  const remainingMs = endMs - nowMs;

  const parsedPlan = parseSubscriptionMonths(planName, 4);
  const isLifetime = parsedPlan.isLifetime || remainingMs > 3000 * DAY_MS;

  let remainingDays = 0;
  let remainingHours = 0;
  let remainingMinutes = 0;
  let remainingSeconds = 0;
  let isExpired = false;
  let isInGracePeriod = false;
  let isGraceElapsed = false;
  let graceDaysRemaining = 0;

  if (isLifetime) {
    remainingDays = 99999;
    isExpired = false;
    isInGracePeriod = false;
    isGraceElapsed = false;
  } else if (remainingMs > 0) {
    remainingDays = Math.floor(remainingMs / DAY_MS);
    remainingHours = Math.floor((remainingMs % DAY_MS) / (60 * 60 * 1000));
    remainingMinutes = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
    remainingSeconds = Math.floor((remainingMs % (60 * 1000)) / 1000);
  } else {
    isExpired = true;
    if (nowMs < graceEndMs) {
      isInGracePeriod = true;
      graceDaysRemaining = Math.max(1, Math.ceil((graceEndMs - nowMs) / DAY_MS));
    } else {
      isGraceElapsed = true;
      graceDaysRemaining = 0;
    }
  }

  const isDeleted = Boolean(
    tenant?.isDeleted ||
    dynamicInstitution?.isDeleted ||
    ['DELETED', 'ARCHIVED_DELETED', 'PURGED'].includes(tenantStatusRaw)
  );
  const isDeveloperSuspended = !isDeleted && (tenantStatusRaw === 'SUSPENDED' || (tenant?.isActive === false && tenantStatusRaw === 'SUSPENDED'));
  const isExplicitlyLocked = !isDeleted && (
    tenantStatusRaw === 'LOCKED' ||
    subStatusRaw === 'LOCKED' ||
    dynamicInstitution?.isLocked === true
  );

  // Auto-lock kicks in automatically once grace period ends (never for Lifetime or protected master Tenant #1 unless explicitly locked)
  const isMaster = isProtectedMasterTenant(tenant || dynamicInstitution || {});
  const isSubscriptionLocked = !isDeleted && !isDeveloperSuspended && (
    isExplicitlyLocked ||
    (!isMaster && !isLifetime && autoLockEnabled && isGraceElapsed)
  );

  let effectiveStatus = 'ACTIVE';
  if (isDeleted) effectiveStatus = 'DELETED';
  else if (isDeveloperSuspended) effectiveStatus = 'SUSPENDED';
  else if (isSubscriptionLocked) effectiveStatus = 'LOCKED';
  else if (isInGracePeriod) effectiveStatus = 'GRACE_PERIOD';
  else if (isExpired) effectiveStatus = 'EXPIRED';
  else if (tenantStatusRaw === 'PENDING_DEVELOPER_APPROVAL' || tenantStatusRaw === 'PENDING_APPROVAL') effectiveStatus = tenantStatusRaw;

  let warningLevel = 'NORMAL';
  if (isDeveloperSuspended) warningLevel = 'SUSPENDED_BY_DEVELOPER';
  else if (isSubscriptionLocked) warningLevel = isExplicitlyLocked && !isGraceElapsed ? 'LOCKED_BY_DEVELOPER' : 'LOCKED_SUBSCRIPTION_EXPIRED';
  else if (isLifetime) warningLevel = 'LIFETIME_ACTIVE';
  else if (isInGracePeriod) warningLevel = 'GRACE_PERIOD_ACTIVE';
  else if (isExpired) warningLevel = 'TRIAL_EXPIRED';
  else if (remainingDays <= 1) warningLevel = 'FINAL_WARNING_DAY_1';
  else if (remainingDays <= 3) warningLevel = 'ESCALATED_WARNING_DAY_3';
  else if (remainingDays <= 7) warningLevel = 'CRITICAL_WARNING_DAY_7';
  else if (remainingDays <= 14) warningLevel = 'WARNING_DAY_14';

  const shouldWarnHeadmaster = [
    'WARNING_DAY_14',
    'CRITICAL_WARNING_DAY_7',
    'ESCALATED_WARNING_DAY_3',
    'FINAL_WARNING_DAY_1',
    'GRACE_PERIOD_ACTIVE'
  ].includes(warningLevel);

  return {
    planName,
    durationLabel: parsedPlan.durationLabel,
    startDate,
    endDate,
    gracePeriodDays,
    graceEndsAt: new Date(graceEndMs),
    graceDaysRemaining,
    autoLockEnabled,
    isLifetime,
    isMasterTenant: isMaster,
    remainingDays: isLifetime ? 99999 : Math.max(0, Math.ceil(remainingMs / DAY_MS)),
    remainingDaysFloor: remainingDays,
    remainingHours,
    remainingMinutes,
    remainingSeconds,
    isExpired,
    isInGracePeriod,
    isGraceElapsed,
    isDeleted,
    isDeveloperSuspended,
    isExplicitlyLocked,
    isSubscriptionLocked,
    effectiveStatus,
    warningLevel,
    shouldWarnHeadmaster
  };
}

const HEADMASTER_SUBSCRIPTION_ROLES = new Set(['SUPER_ADMIN', 'ADMIN', 'HEADMASTER', 'PRINCIPAL', 'CHANCELLOR']);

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
  '/api/v1/users/me/id-card',
  '/api/v1/video/calls/incoming',
  '/api/v1/sms/inbox'
];

function isRenewalRecoveryRoute(req) {
  const fullPath = String(req?.originalUrl || req?.url || '').split('?')[0].toLowerCase();
  return RENEWAL_RECOVERY_PATH_PREFIXES.some((prefix) => fullPath.startsWith(prefix));
}

module.exports = {
  DAY_MS,
  DEFAULT_GRACE_DAYS,
  HEADMASTER_SUBSCRIPTION_ROLES,
  isRenewalRecoveryRoute,
  parseSubscriptionMonths,
  addMonthsToDate,
  isProtectedMasterTenant,
  evaluateSubscriptionLifecycle
};

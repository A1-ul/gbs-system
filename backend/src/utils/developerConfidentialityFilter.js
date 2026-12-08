'use strict';

/**
 * Shared Developer Confidentiality & Activity Redaction Filter
 * ------------------------------------------------------------
 * Ensures NO developer audit logs, dev-control activities, backups, rollbacks,
 * RCCE engine telemetry, or developer identities EVER appear in any non-developer
 * dashboard feed, activity log, or API response.
 */

const DEVELOPER_CONFIDENTIAL_MODULES = [
  'DEV_CONTROL',
  'DEVELOPER',
  'DEVELOPER_PRIVACY_GUARD',
  'RCCE',
  'RCCE_ERROR_HANDLER',
  'BIOMETRIC_SECURITY',
  'SYSTEM_BACKUP',
  'DEPLOYMENT',
  'PLATFORM_ENGINE',
  'DEV_TELEMETRY',
  'INTRUSION_SENTINEL',
  'LIVE_PRODUCTION',
  'PRESENCE'
];

const DEVELOPER_CONFIDENTIAL_MODULE_SET = new Set(DEVELOPER_CONFIDENTIAL_MODULES);

const DEVELOPER_CONFIDENTIAL_ACTION_PREFIXES = [
  'DEV_',
  'DEVELOPER_',
  'RCCE_',
  'SYSTEM_ROLLBACK',
  'ROLLBACK_',
  'MASTER_PIN_',
  'PLATFORM_',
  'TENANT_LOCKOUT',
  'TENANT_PURGE',
  'TENANT_SUBSCRIPTION_POLICY',
  'BACKUP_',
  'RESTORE_',
  'INTRUSION_',
  'FACIAL_VERIFY',
  'POST_PRESENCE_',
  'GET_PRESENCE_'
];

const DEVELOPER_SENSITIVE_DETAIL_REGEX = /(\[Role:\s*DEVELOPER\]|\b(developer|dev-control|developer-control|dev_token|gabosei|gabriel\s*kubi|osei-appiah|0554594193|rcce|master\s*pin|system\s+developer|usr_dev_master|dev-gbs-root|dev_root|rollback|biometric\s+security|live\s+frame\s+sha|intrusion\s+sentinel|tenant\s*console|sharding|subscription\s+expiry\s+monitor)\b)/i;

function isDeveloperCaller(user = null) {
  return String(user?.role || '').trim().toUpperCase() === 'DEVELOPER';
}

function isDeveloperActivityLog(entry = null) {
  if (!entry || typeof entry !== 'object') return false;

  const actorRole = String(entry.user?.role || entry.userRole || entry.role || '').trim().toUpperCase();
  if (actorRole === 'DEVELOPER') return true;

  if (entry.userId === 0 || String(entry.userId || '').toLowerCase().includes('dev_master')) {
    return true;
  }

  const email = String(entry.user?.email || entry.operatorEmail || entry.email || '').trim().toLowerCase();
  if (email && (email.includes('gabosei') || email.includes('developer@'))) {
    return true;
  }

  const mod = String(entry.module || '').trim().toUpperCase();
  if (DEVELOPER_CONFIDENTIAL_MODULE_SET.has(mod)) {
    return true;
  }

  const action = String(entry.action || '').trim().toUpperCase();
  if (
    action.includes('DEVELOPER') ||
    action.includes('RCCE') ||
    DEVELOPER_CONFIDENTIAL_ACTION_PREFIXES.some((prefix) => action.startsWith(prefix))
  ) {
    return true;
  }

  const detailsStr = typeof entry.details === 'string' ? entry.details : JSON.stringify(entry.details || '');
  if (DEVELOPER_SENSITIVE_DETAIL_REGEX.test(detailsStr)) {
    return true;
  }

  return false;
}

function nonDeveloperAuditWhere(tenantId) {
  return {
    tenantId: Number(tenantId) || 1,
    module: { notIn: DEVELOPER_CONFIDENTIAL_MODULES },
    NOT: [
      { details: { contains: '[Role:DEVELOPER]', mode: 'insensitive' } },
      { details: { contains: 'developer', mode: 'insensitive' } },
      { action: { contains: 'DEVELOPER', mode: 'insensitive' } }
    ]
  };
}

function sanitizePublicAuditEntry(entry) {
  if (!entry || typeof entry !== 'object') return entry;
  const copy = { ...entry };
  delete copy.ipAddress;
  delete copy.userAgent;
  if (copy.user && typeof copy.user === 'object') {
    copy.user = {
      id: copy.user.id,
      firstName: copy.user.firstName,
      lastName: copy.user.lastName,
      role: copy.user.role
    };
  }
  return copy;
}

function filterLogsForCaller(logs = [], callerUser = null) {
  if (!Array.isArray(logs)) return [];
  if (isDeveloperCaller(callerUser)) return logs;
  return logs.filter((entry) => !isDeveloperActivityLog(entry)).map(sanitizePublicAuditEntry);
}

module.exports = {
  DEVELOPER_CONFIDENTIAL_MODULES,
  isDeveloperCaller,
  isDeveloperActivityLog,
  nonDeveloperAuditWhere,
  filterLogsForCaller
};

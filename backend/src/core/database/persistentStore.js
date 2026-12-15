'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');

const DATA_DIR = path.resolve(__dirname, '../../../data');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const STORE_FILE = path.join(DATA_DIR, 'gbs_persistent_store.json');

let _storeCacheData = null;
let _storeCacheMtimeMs = -1;
let _storeCacheSize = -1;
let _storeCacheDeletedSet = new Set();
let _storeCacheDeletedLowerSet = new Set();

function _refreshCacheIndexes(data) {
  _storeCacheData = data;
  const list = Array.isArray(data?.permanentlyDeletedIds) ? data.permanentlyDeletedIds : [];
  _storeCacheDeletedSet = new Set(list.map((x) => String(x).trim()));
  _storeCacheDeletedLowerSet = new Set(list.map((x) => String(x).trim().toLowerCase()));
}

function _normalizeStoreShape(parsed) {
  if (!Array.isArray(parsed.topicVideos)) parsed.topicVideos = [];
  if (!Array.isArray(parsed.institutions)) parsed.institutions = [];
  if (!Array.isArray(parsed.users)) parsed.users = [];
  if (!Array.isArray(parsed.subscriptions)) parsed.subscriptions = [];
  if (!Array.isArray(parsed.registeredUsers)) parsed.registeredUsers = [];
  if (!Array.isArray(parsed.deletedTenantArchives)) parsed.deletedTenantArchives = [];
  if (!Array.isArray(parsed.deletedTenantLockouts)) parsed.deletedTenantLockouts = [];
  if (!Array.isArray(parsed.permanentlyDeletedIds)) parsed.permanentlyDeletedIds = [];
  if (!Array.isArray(parsed.enterpriseLicenses)) parsed.enterpriseLicenses = [];
  if (!Array.isArray(parsed.headmasterMessages)) parsed.headmasterMessages = [];
  if (!Array.isArray(parsed.translatedMessages)) parsed.translatedMessages = [];
  if (!Array.isArray(parsed.intrusionViolations)) parsed.intrusionViolations = [];
  if (!Array.isArray(parsed.staffBreachTrials)) parsed.staffBreachTrials = [];
  if (!Array.isArray(parsed.usedTrialInstitutions)) parsed.usedTrialInstitutions = [];
  if (!Array.isArray(parsed.institutionalPositions)) parsed.institutionalPositions = [];
  if (!Array.isArray(parsed.positionAssignments)) parsed.positionAssignments = [];
  if (!Array.isArray(parsed.positionWorkLogs)) parsed.positionWorkLogs = [];
  if (!Array.isArray(parsed.cctvRecordings)) parsed.cctvRecordings = [];
  if (!parsed.headmasterOpsByTenant || typeof parsed.headmasterOpsByTenant !== 'object') parsed.headmasterOpsByTenant = {};
  if (!parsed.teacherOpsByTenant || typeof parsed.teacherOpsByTenant !== 'object') parsed.teacherOpsByTenant = {};
  if (!parsed.prismaModels || typeof parsed.prismaModels !== 'object') parsed.prismaModels = {};
  if (!parsed.rawSqlTables || typeof parsed.rawSqlTables !== 'object') parsed.rawSqlTables = {};
  if (!parsed.systemEnvironment) {
    parsed.systemEnvironment = (process.env.GBS_ENVIRONMENT || process.env.NODE_ENV || 'PRODUCTION').toUpperCase();
  }
  return parsed;
}

function getCachedReadOnlyStore() {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const st = fs.statSync(STORE_FILE);
      if (_storeCacheData && st.mtimeMs === _storeCacheMtimeMs && st.size === _storeCacheSize) {
        return _storeCacheData;
      }
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = _normalizeStoreShape(JSON.parse(raw));
      _storeCacheMtimeMs = st.mtimeMs;
      _storeCacheSize = st.size;
      _refreshCacheIndexes(parsed);
      return _storeCacheData;
    }
  } catch (_) { }
  return ensureStoreFile();
}

function ensureDirectories() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  }
}

function getActiveEnvironment() {
  try {
    const snap = getCachedReadOnlyStore();
    if (snap?.systemEnvironment) return snap.systemEnvironment;
  } catch (_) { }
  return (process.env.GBS_ENVIRONMENT || process.env.NODE_ENV || 'PRODUCTION').toUpperCase();
}

function tagRecordMetadata(record, defaultOrigin = 'GENUINE_PRODUCTION', source = 'LIVE_API') {
  if (!record || typeof record !== 'object') return record;
  const now = new Date().toISOString();
  return {
    ...record,
    environment: record.environment || getActiveEnvironment(),
    origin: record.origin || defaultOrigin,
    source: record.source || source,
    createdAt: record.createdAt || now,
    updatedAt: now
  };
}

function ensureStoreFile() {
  try {
    ensureDirectories();
    if (!fs.existsSync(STORE_FILE)) {
      const initial = {
        systemEnvironment: getActiveEnvironment(),
        institutions: [],
        users: [],
        topicVideos: [],
        subscriptions: [],
        registeredUsers: [],
        deletedTenantArchives: [],
        deletedTenantLockouts: [],
        permanentlyDeletedIds: [],
        enterpriseLicenses: [],
        headmasterMessages: [],
        translatedMessages: [],
        intrusionViolations: [],
        staffBreachTrials: [],
        usedTrialInstitutions: [],
        institutionalPositions: [],
        positionAssignments: [],
        positionWorkLogs: [],
        cctvRecordings: [],
        headmasterOpsByTenant: {},
        teacherOpsByTenant: {},
        prismaModels: {},
        rawSqlTables: {},
        updatedAt: new Date().toISOString()
      };
      fs.writeFileSync(STORE_FILE, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.topicVideos)) parsed.topicVideos = [];
    if (!Array.isArray(parsed.institutions)) parsed.institutions = [];
    if (!Array.isArray(parsed.users)) parsed.users = [];
    if (!Array.isArray(parsed.subscriptions)) parsed.subscriptions = [];
    if (!Array.isArray(parsed.registeredUsers)) parsed.registeredUsers = [];
    if (!Array.isArray(parsed.deletedTenantArchives)) parsed.deletedTenantArchives = [];
    if (!Array.isArray(parsed.deletedTenantLockouts)) parsed.deletedTenantLockouts = [];
    if (!Array.isArray(parsed.permanentlyDeletedIds)) parsed.permanentlyDeletedIds = [];
    if (!Array.isArray(parsed.enterpriseLicenses)) parsed.enterpriseLicenses = [];
    if (!Array.isArray(parsed.headmasterMessages)) parsed.headmasterMessages = [];
    if (!Array.isArray(parsed.translatedMessages)) parsed.translatedMessages = [];
    if (!Array.isArray(parsed.intrusionViolations)) parsed.intrusionViolations = [];
    if (!Array.isArray(parsed.staffBreachTrials)) parsed.staffBreachTrials = [];
    if (!Array.isArray(parsed.usedTrialInstitutions)) parsed.usedTrialInstitutions = [];
    if (!Array.isArray(parsed.institutionalPositions)) parsed.institutionalPositions = [];
    if (!Array.isArray(parsed.positionAssignments)) parsed.positionAssignments = [];
    if (!Array.isArray(parsed.positionWorkLogs)) parsed.positionWorkLogs = [];
    if (!Array.isArray(parsed.cctvRecordings)) parsed.cctvRecordings = [];
    if (!parsed.headmasterOpsByTenant || typeof parsed.headmasterOpsByTenant !== 'object') parsed.headmasterOpsByTenant = {};
    if (!parsed.teacherOpsByTenant || typeof parsed.teacherOpsByTenant !== 'object') parsed.teacherOpsByTenant = {};
    if (!parsed.prismaModels || typeof parsed.prismaModels !== 'object') parsed.prismaModels = {};
    if (!parsed.rawSqlTables || typeof parsed.rawSqlTables !== 'object') parsed.rawSqlTables = {};
    if (!parsed.systemEnvironment) parsed.systemEnvironment = getActiveEnvironment();
    return parsed;
  } catch (err) {
    return {
      systemEnvironment: getActiveEnvironment(),
      institutions: [],
      users: [],
      topicVideos: [],
      subscriptions: [],
      registeredUsers: [],
      deletedTenantArchives: [],
      deletedTenantLockouts: [],
      permanentlyDeletedIds: [],
      enterpriseLicenses: [],
      headmasterMessages: [],
      intrusionViolations: [],
      staffBreachTrials: [],
      usedTrialInstitutions: [],
      prismaModels: {},
      rawSqlTables: {}
    };
  }
}

function readPersistentStore() {
  const cached = getCachedReadOnlyStore();
  try {
    return typeof structuredClone === 'function' ? structuredClone(cached) : JSON.parse(JSON.stringify(cached));
  } catch {
    return ensureStoreFile();
  }
}

function writePersistentStore(updater) {
  try {
    const current = readPersistentStore();
    const updated = _normalizeStoreShape(
      typeof updater === 'function' ? updater(current) : { ...current, ...updater }
    );
    updated.updatedAt = new Date().toISOString();
    fs.writeFileSync(STORE_FILE, JSON.stringify(updated, null, 2), 'utf8');
    try {
      const st = fs.statSync(STORE_FILE);
      _storeCacheMtimeMs = st.mtimeMs;
      _storeCacheSize = st.size;
      _refreshCacheIndexes(updated);
    } catch { }
    return updated;
  } catch (err) {
    return ensureStoreFile();
  }
}

function addPermanentlyDeletedIds(ids) {
  const list = Array.isArray(ids) ? ids : [ids];
  const normalized = list
    .filter((id) => id !== undefined && id !== null && String(id).trim() !== '')
    .map((id) => String(id).trim());
  if (normalized.length === 0) return;
  writePersistentStore((current) => {
    const set = new Set(Array.isArray(current.permanentlyDeletedIds) ? current.permanentlyDeletedIds.map(String) : []);
    normalized.forEach((id) => set.add(id));
    return {
      ...current,
      permanentlyDeletedIds: Array.from(set)
    };
  });
}

function isPermanentlyDeleted(id) {
  if (id === undefined || id === null) return false;
  const target = String(id).trim();
  if (!target) return false;
  getCachedReadOnlyStore();
  return _storeCacheDeletedSet.has(target);
}

function addDeletedTenantLockout(lockoutEntry) {
  if (!lockoutEntry || typeof lockoutEntry !== 'object') return;
  writePersistentStore((current) => {
    const lockouts = Array.isArray(current.deletedTenantLockouts) ? [...current.deletedTenantLockouts] : [];
    const targetId = String(lockoutEntry.id || lockoutEntry.tenantId || '').trim().toLowerCase();
    const targetCode = String(lockoutEntry.code || lockoutEntry.tenantCode || '').trim().toLowerCase();
    const targetEmail = String(lockoutEntry.email || lockoutEntry.adminEmail || '').trim().toLowerCase();
    const exists = lockouts.some((l) => {
      const lId = String(l.id || l.tenantId || '').trim().toLowerCase();
      const lCode = String(l.code || l.tenantCode || '').trim().toLowerCase();
      const lEmail = String(l.email || l.adminEmail || '').trim().toLowerCase();
      return (targetId && lId === targetId) || (targetCode && lCode === targetCode) || (targetEmail && lEmail === targetEmail);
    });
    if (!exists) {
      lockouts.unshift({
        ...lockoutEntry,
        lockedAt: lockoutEntry.lockedAt || new Date().toISOString(),
        permanentAccessDenied: true
      });
    }
    const deletedIds = new Set(Array.isArray(current.permanentlyDeletedIds) ? current.permanentlyDeletedIds.map(String) : []);
    if (lockoutEntry.id) deletedIds.add(`Tenant:${lockoutEntry.id}`);
    if (lockoutEntry.tenantId) deletedIds.add(`Tenant:${lockoutEntry.tenantId}`);
    if (lockoutEntry.code) deletedIds.add(String(lockoutEntry.code));
    if (lockoutEntry.email) deletedIds.add(String(lockoutEntry.email).toLowerCase());
    if (lockoutEntry.adminEmail) deletedIds.add(String(lockoutEntry.adminEmail).toLowerCase());
    return {
      ...current,
      deletedTenantLockouts: lockouts,
      permanentlyDeletedIds: Array.from(deletedIds)
    };
  });
}

function isTenantLockedOut(criteria = {}) {
  if (!criteria || typeof criteria !== 'object') return false;
  const store = getCachedReadOnlyStore();
  const lockouts = [
    ...(Array.isArray(store.deletedTenantLockouts) ? store.deletedTenantLockouts : []),
    ...(Array.isArray(store.deletedTenantArchives) ? store.deletedTenantArchives : [])
  ];
  const deletedIds = _storeCacheDeletedLowerSet;

  const cId = String(criteria.id || criteria.tenantId || '').trim().toLowerCase();
  const cCode = String(criteria.code || criteria.tenantCode || '').trim().toLowerCase();
  const cName = String(criteria.name || criteria.schoolName || '').trim().toLowerCase();
  const cEmail = String(criteria.email || criteria.adminEmail || '').trim().toLowerCase();

  // Never lock out the primary demo sovereign tenant ID 1 unless explicitly deleted by exact email
  if ((cId === '1' || cCode === 'gbs-accra-01') && lockouts.length === 0) {
    return false;
  }

  if (cId && cId !== '1' && deletedIds.has(`tenant:${cId}`)) return true;
  if (cCode && deletedIds.has(cCode)) return true;
  if (cEmail && deletedIds.has(cEmail)) return true;

  return lockouts.some((l) => {
    const lId = String(l.id || l.tenantId || '').trim().toLowerCase();
    const lCode = String(l.code || l.tenantCode || '').trim().toLowerCase();
    const lName = String(l.name || l.schoolName || '').trim().toLowerCase();
    const lEmail = String(l.email || l.adminEmail || '').trim().toLowerCase();

    if (cCode && lCode) {
      if (cCode === lCode) return true;
      // If both have distinct tenant codes, do not match on a recycled numeric ID
      if (cEmail && lEmail && cEmail === lEmail) return true;
      return false;
    }

    if (cId && lId && cId === lId) return true;
    if (cName && lName && cName.length > 3 && cName === lName) return true;
    if (cEmail && lEmail && cEmail === lEmail) return true;
    return false;
  });
}

function removeDeletedTenantLockout(criteria = {}) {
  if (!criteria || typeof criteria !== 'object') return;
  const cId = String(criteria.id || criteria.tenantId || '').trim().toLowerCase();
  const cCode = String(criteria.code || criteria.tenantCode || '').trim().toLowerCase();
  const cName = String(criteria.name || criteria.schoolName || criteria.institutionName || '').trim().toLowerCase();
  const cEmail = String(criteria.email || criteria.adminEmail || criteria.officialEmail || '').trim().toLowerCase();

  writePersistentStore((current) => {
    const matches = (l) => {
      const lId = String(l.id || l.tenantId || '').trim().toLowerCase();
      const lCode = String(l.code || l.tenantCode || '').trim().toLowerCase();
      const lName = String(l.name || l.schoolName || l.tenantName || '').trim().toLowerCase();
      const lEmail = String(l.email || l.adminEmail || l.headmasterEmail || '').trim().toLowerCase();
      return (
        (cId && lId && cId === lId) ||
        (cCode && lCode && cCode === lCode) ||
        (cName && lName && cName.length > 3 && cName === lName) ||
        (cEmail && lEmail && cEmail === lEmail)
      );
    };

    const lockouts = Array.isArray(current.deletedTenantLockouts)
      ? current.deletedTenantLockouts.filter((l) => !matches(l))
      : [];
    const archives = Array.isArray(current.deletedTenantArchives)
      ? current.deletedTenantArchives.filter((a) => !matches(a))
      : [];
    const deletedIds = Array.isArray(current.permanentlyDeletedIds)
      ? current.permanentlyDeletedIds.filter((x) => {
        const val = String(x).trim().toLowerCase();
        if (cId && (val === cId || val === `tenant:${cId}`)) return false;
        if (cCode && val === cCode) return false;
        if (cName && val === cName) return false;
        if (cEmail && val === cEmail) return false;
        return true;
      })
      : [];

    return {
      ...current,
      deletedTenantLockouts: lockouts,
      deletedTenantArchives: archives,
      permanentlyDeletedIds: deletedIds
    };
  });
}

/**
 * Extract safe PostgreSQL host, port, and database metadata without exposing credentials.
 */
function getPostgresTargetInfo() {
  const dbUrl = process.env.DATABASE_URL || '';
  if (!dbUrl) {
    return { configured: false, host: 'localhost', port: 5432, database: 'gbs_system', ssl: false };
  }
  try {
    const parsed = new URL(dbUrl);
    return {
      configured: true,
      host: parsed.hostname || 'localhost',
      port: parseInt(parsed.port || '5432', 10),
      database: (parsed.pathname || '/gbs_system').replace(/^\//, '') || 'gbs_system',
      ssl: parsed.searchParams.get('sslmode') === 'require' || /ssl=true/i.test(dbUrl)
    };
  } catch {
    return { configured: Boolean(dbUrl), host: 'localhost', port: 5432, database: 'gbs_system', ssl: false };
  }
}

/**
 * Non-throwing TCP socket check to see if PostgreSQL is listening on the configured host & port.
 * TCP connect returns in <5ms when reachable; timeout floor prevents false-negative cloud latency blackouts.
 */
function checkPostgresReachable(timeoutMs = 2000) {
  return new Promise((resolve) => {
    const dbUrl = process.env.DATABASE_URL || '';
    if (!dbUrl) {
      return resolve(false);
    }
    const { host, port } = getPostgresTargetInfo();
    const effectiveTimeout = Math.max(Number(timeoutMs) || 2000, 1200);

    const socket = new net.Socket();
    let settled = false;
    const finish = (ok) => {
      if (!settled) {
        settled = true;
        try {
          socket.destroy();
        } catch { }
        resolve(ok);
      }
    };

    socket.setTimeout(effectiveTimeout);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    try {
      socket.connect(port, host);
    } catch {
      finish(false);
    }
  });
}

/**
 * Safe Database Backup & Restore Protection Mechanism
 */
function createDatabaseBackup(label = 'manual') {
  ensureDirectories();
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeLabel = String(label || 'manual').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `gbs_backup_${timestamp}_${safeLabel}.json`;
  const targetPath = path.join(BACKUPS_DIR, fileName);

  const currentData = readPersistentStore();
  fs.writeFileSync(targetPath, JSON.stringify(currentData, null, 2), 'utf8');

  const stats = fs.statSync(targetPath);
  return {
    fileName,
    filePath: targetPath,
    fileSizeBytes: stats.size,
    fileSizeKb: (stats.size / 1024).toFixed(1),
    environment: currentData.systemEnvironment || 'PRODUCTION',
    totalInstitutions: (currentData.institutions || []).length,
    totalSubscriptions: (currentData.subscriptions || []).length,
    totalUsers: (currentData.users || []).length + (currentData.registeredUsers || []).length,
    timestamp: new Date().toISOString()
  };
}

function listDatabaseBackups() {
  ensureDirectories();
  const files = fs.readdirSync(BACKUPS_DIR);
  return files
    .filter((f) => f.endsWith('.json'))
    .map((fileName) => {
      const fullPath = path.join(BACKUPS_DIR, fileName);
      try {
        const stats = fs.statSync(fullPath);
        return {
          fileName,
          sizeBytes: stats.size,
          sizeKb: (stats.size / 1024).toFixed(1),
          createdAt: stats.birthtime ? stats.birthtime.toISOString() : stats.mtime.toISOString(),
          isAutomatic: fileName.includes('auto') || fileName.includes('snapshot')
        };
      } catch (_) {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function restoreDatabaseBackup(fileName) {
  ensureDirectories();
  const rawName = String(fileName || '').trim();
  if (!rawName || rawName.includes('..') || rawName.includes('/') || rawName.includes('\\') || !/\.json$/i.test(rawName)) {
    const err = new Error('Invalid backup filename. Must be a valid .json snapshot filename.');
    err.statusCode = 400;
    throw err;
  }
  const safeName = path.basename(rawName);
  const backupPath = path.join(BACKUPS_DIR, safeName);
  if (!fs.existsSync(backupPath)) {
    const err = new Error(`Backup file '${safeName}' does not exist.`);
    err.statusCode = 404;
    throw err;
  }

  // Pre-restore safety snapshot
  createDatabaseBackup('pre_restore_safety_snapshot');

  const raw = fs.readFileSync(backupPath, 'utf8');
  const parsed = JSON.parse(raw);
  parsed.updatedAt = new Date().toISOString();
  fs.writeFileSync(STORE_FILE, JSON.stringify(parsed, null, 2), 'utf8');

  return {
    restoredFrom: safeName,
    restoredAt: new Date().toISOString(),
    recordsCount: {
      institutions: (parsed.institutions || []).length,
      subscriptions: (parsed.subscriptions || []).length,
      users: (parsed.users || []).length + (parsed.registeredUsers || []).length
    }
  };
}

module.exports = {
  readPersistentStore,
  getCachedReadOnlyStore,
  writePersistentStore,
  addPermanentlyDeletedIds,
  isPermanentlyDeleted,
  addDeletedTenantLockout,
  removeDeletedTenantLockout,
  isTenantLockedOut,
  checkPostgresReachable,
  getPostgresTargetInfo,
  tagRecordMetadata,
  getActiveEnvironment,
  createDatabaseBackup,
  listDatabaseBackups,
  restoreDatabaseBackup,
  STORE_FILE,
  BACKUPS_DIR
};

'use strict';

const crypto = require('crypto');
const os = require('os');
const path = require('path');

const BUILTIN_ALLOWED_COMMANDS = Object.freeze([
  'LOCK',
  'UNLOCK',
  'SUSPEND',
  'REACTIVATE',
  'RENEW',
  'CHANGE_LICENSE',
  'REVOKE_LICENSE',
  'APPROVE',
  'REJECT',
  'REQUEST_CORRECTIONS',
  'REQUEST_MAINTENANCE',
  'REVOKE_SESSION',
  'REVOKE_INTEGRATION_CREDENTIAL',
  'INITIATE_CONTROLLED_DELETION'
]);

function canonicalJsonStringifyFallback(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJsonStringifyFallback).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys
    .filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJsonStringifyFallback(value[k])}`)
    .join(',')}}`;
}

function createNativeCryptoFallbackSdk() {
  class FallbackNonceStore {
    constructor() {
      this.seen = new Map();
    }
    consumeOnce(nonceKey, expiresAtMs) {
      const now = Date.now();
      if (this.seen.size > 5000) {
        for (const [k, exp] of this.seen.entries()) {
          if (exp <= now) this.seen.delete(k);
        }
      }
      const existing = this.seen.get(nonceKey);
      if (existing !== undefined && existing > now) return false;
      this.seen.set(nonceKey, expiresAtMs);
      return true;
    }
  }

  return {
    ALLOWED_GBS_LIFECYCLE_COMMANDS: BUILTIN_ALLOWED_COMMANDS,
    InMemoryCommandNonceStore: FallbackNonceStore,
    async verifySignedCentralCommand(envelope, options) {
      if (!envelope || envelope.algorithm !== 'Ed25519' || !envelope.payload || !envelope.signatureBase64) {
        return { valid: false, code: 'MALFORMED_COMMAND_ENVELOPE', message: 'Malformed Ed25519 command envelope.' };
      }
      const p = envelope.payload;
      if (!BUILTIN_ALLOWED_COMMANDS.includes(p.operation)) {
        return { valid: false, code: 'DISALLOWED_COMMAND_OPERATION', message: `Operation '${p.operation}' is disallowed.` };
      }
      const expectedSys = String(options.expectedSystemCode || '').trim().toUpperCase();
      if (String(p.systemCode || '').trim().toUpperCase() !== expectedSys) {
        return { valid: false, code: 'COMMAND_SYSTEM_MISMATCH', message: 'Command systemCode mismatch.' };
      }
      const nowMs = Date.now();
      const expiresMs = Date.parse(p.expiresAt);
      if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
        return { valid: false, code: 'COMMAND_EXPIRED', message: 'Signed command TTL has expired.' };
      }
      let sigOk = false;
      try {
        sigOk = crypto.verify(
          null,
          Buffer.from(canonicalJsonStringifyFallback(p), 'utf8'),
          crypto.createPublicKey(options.controlPlanePublicKeyPem),
          Buffer.from(envelope.signatureBase64, 'base64')
        );
      } catch {
        sigOk = false;
      }
      if (!sigOk) {
        return { valid: false, code: 'INVALID_COMMAND_SIGNATURE', message: 'Ed25519 signature verification failed.' };
      }
      const accepted = await options.nonceStore.consumeOnce(`${expectedSys}:${p.commandId}:${p.nonce}`, expiresMs + 60_000);
      if (!accepted) {
        return { valid: false, code: 'COMMAND_REPLAY_DETECTED', message: 'Duplicate signed command nonce rejected.' };
      }
      return { valid: true, payload: p };
    },
    verifySignedGbsLicense(envelope, options) {
      if (!envelope || envelope.algorithm !== 'Ed25519' || !envelope.payload || !envelope.signatureBase64) {
        return { valid: false, code: 'MALFORMED_LICENSE_ENVELOPE', message: 'Malformed license envelope.' };
      }
      const p = envelope.payload;
      let sigOk = false;
      try {
        sigOk = crypto.verify(
          null,
          Buffer.from(canonicalJsonStringifyFallback(p), 'utf8'),
          crypto.createPublicKey(options.controlPlanePublicKeyPem),
          Buffer.from(envelope.signatureBase64, 'base64')
        );
      } catch {
        sigOk = false;
      }
      if (!sigOk) {
        return { valid: false, code: 'LICENSE_SIGNATURE_INVALID', message: 'License signature invalid.' };
      }
      if (String(p.systemCode || '').toUpperCase() !== String(options.expectedSystemCode || '').toUpperCase()) {
        return { valid: false, code: 'LICENSE_SYSTEM_MISMATCH', message: 'License system mismatch.' };
      }
      if (p.tenantId !== options.expectedTenantId) {
        return { valid: false, code: 'LICENSE_TENANT_MISMATCH', message: 'License tenant mismatch.' };
      }
      if (options.revokedLicenseIds && options.revokedLicenseIds.has && options.revokedLicenseIds.has(p.licenseId)) {
        return { valid: false, code: 'LICENSE_REVOKED_LOCALLY', message: 'License revoked.' };
      }
      const nowMs = Date.now();
      const expMs = Date.parse(p.expiresAt);
      if (!Number.isFinite(expMs) || nowMs > expMs) {
        return { valid: false, code: 'LICENSE_EXPIRED', message: 'License expired.' };
      }
      return {
        valid: true,
        inGracePeriod: p.status === 'GRACE_PERIOD',
        daysRemaining: Math.max(0, Math.ceil((expMs - nowMs) / 86_400_000)),
        payload: p
      };
    },
    GbsCentralServiceClient: class FallbackServiceClient {
      constructor(cfg) {
        this.baseUrl = String(cfg.controlPlaneBaseUrl).replace(/\/+$/, '');
        this.systemCode = String(cfg.systemCode).trim().toUpperCase();
        this.keyId = String(cfg.keyId).trim();
        this.signingSecret = String(cfg.signingSecret);
      }
      async reportHealthTelemetry(payload) {
        const apiPath = '/api/v1/health-telemetry/report';
        const bodyRaw = JSON.stringify(payload);
        const timestamp = String(Date.now());
        const nonce = crypto.randomBytes(16).toString('hex');
        const bodyHash = crypto.createHash('sha256').update(bodyRaw, 'utf8').digest('hex');
        const canonical = `POST\n${apiPath}\n${timestamp}\n${nonce}\n${bodyHash}`;
        const sig = crypto.createHmac('sha256', this.signingSecret).update(canonical, 'utf8').digest('hex');
        const resp = await fetch(`${this.baseUrl}${apiPath}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-GBS-System-Code': this.systemCode,
            'X-GBS-Key-Id': this.keyId,
            'X-GBS-Timestamp': timestamp,
            'X-GBS-Nonce': nonce,
            'X-GBS-Signature': sig
          },
          body: bodyRaw
        });
        let body = null;
        try {
          body = await resp.json();
        } catch {
          body = null;
        }
        return { ok: resp.ok, httpStatus: resp.status, body };
      }
    }
  };
}

let sdkCache = null;
function loadCentralControlSdk() {
  if (sdkCache) return sdkCache;
  try {
    const sdkPath = path.resolve(__dirname, '../../../../central-developer-ecosystem/sdk/dist/index.js');
    // eslint-disable-next-line global-require, import/no-dynamic-require
    sdkCache = require(sdkPath);
    return sdkCache;
  } catch {
    sdkCache = createNativeCryptoFallbackSdk();
    return sdkCache;
  }
}

const DEFAULT_SYSTEM_CODE = 'GBS_SCHOOL';
const ADAPTER_API_VERSION = '1.0.0';

let nonceStoreInstance = null;
function getNonceStore() {
  if (!nonceStoreInstance) {
    const sdk = loadCentralControlSdk();
    nonceStoreInstance = new sdk.InMemoryCommandNonceStore();
  }
  return nonceStoreInstance;
}

// Isolated in-memory adapter state & receipt log (never mutates gbs_persistent_store.json unless explicitly persisted in PostgreSQL)
const adapterTenantStates = new Map();
const adapterReceipts = new Map();
const localRevokedLicenseIds = new Set();

function normalizePem(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\\n/g, '\n');
  return trimmed.includes('BEGIN PUBLIC KEY') ? trimmed : null;
}

function isCentralAdapterEnabled() {
  return String(process.env.CENTRAL_CONTROL_PLANE_ENABLED || 'false').trim().toLowerCase() === 'true';
}

function resolveCommandPublicKeyPem(keyId) {
  const mapJson = process.env.CENTRAL_COMMAND_PUBLIC_KEYS_JSON;
  if (mapJson) {
    try {
      const parsed = JSON.parse(mapJson);
      if (parsed && typeof parsed === 'object') {
        if (keyId && parsed[keyId]) {
          const hit = normalizePem(parsed[keyId]);
          if (hit) return hit;
        }
        const firstVal = Object.values(parsed)[0];
        const fallback = normalizePem(firstVal);
        if (fallback) return fallback;
      }
    } catch {
      // Fall through to single key env var
    }
  }
  return normalizePem(process.env.CENTRAL_COMMAND_PUBLIC_KEY_PEM);
}

function resolveLicensePublicKeyPem() {
  return (
    normalizePem(process.env.CENTRAL_LICENSE_PUBLIC_KEY_PEM) ||
    resolveCommandPublicKeyPem(null)
  );
}

function mapOperationToLocalSubscriptionStatus(operation, currentStatus) {
  switch (operation) {
    case 'LOCK':
    case 'INITIATE_CONTROLLED_DELETION':
      return { status: 'LOCKED', isActive: false };
    case 'SUSPEND':
    case 'REVOKE_LICENSE':
    case 'REJECT':
      return { status: 'SUSPENDED', isActive: false };
    case 'UNLOCK':
    case 'REACTIVATE':
    case 'RENEW':
    case 'APPROVE':
      return { status: 'ACTIVE', isActive: true };
    case 'CHANGE_LICENSE':
    case 'REQUEST_CORRECTIONS':
    case 'REQUEST_MAINTENANCE':
    case 'REVOKE_SESSION':
    case 'REVOKE_INTEGRATION_CREDENTIAL':
    default:
      return {
        status: currentStatus || 'ACTIVE',
        isActive: !['LOCKED', 'SUSPENDED', 'EXPIRED'].includes(currentStatus || 'ACTIVE')
      };
  }
}

function getAdapterStatus() {
  const sdk = loadCentralControlSdk();
  const enabled = isCentralAdapterEnabled();
  return {
    enabled,
    mode: enabled ? 'CENTRAL_CONTROL_PLANE_CONNECTED' : 'STANDALONE_INDEPENDENT',
    systemCode: process.env.CENTRAL_SYSTEM_CODE || DEFAULT_SYSTEM_CODE,
    apiVersion: ADAPTER_API_VERSION,
    supportedCommands: [...sdk.ALLOWED_GBS_LIFECYCLE_COMMANDS],
    commandVerificationKeyConfigured: Boolean(resolveCommandPublicKeyPem(null)),
    licenseVerificationKeyConfigured: Boolean(resolveLicensePublicKeyPem()),
    outboundTelemetryConfigured: Boolean(
      process.env.CENTRAL_CONTROL_PLANE_URL &&
        process.env.CENTRAL_SERVICE_KEY_ID &&
        process.env.CENTRAL_SERVICE_SHARED_SECRET
    ),
    processedCommandCount: adapterReceipts.size,
    localRevokedLicensesCount: localRevokedLicenseIds.size,
    checkedAt: new Date().toISOString()
  };
}

async function buildAdapterHealthReport() {
  const startedMs = Date.now();
  let databaseStatus = 'STANDBY_FALLBACK';
  let databaseActive = false;
  let activeTenantCount = 0;

  try {
    const prisma = require('../../core/database/prisma.client');
    if (typeof prisma.getPostgresLiveStatus === 'function') {
      const pg = await Promise.race([
        prisma.getPostgresLiveStatus(),
        new Promise((r) => setTimeout(() => r({ active: false, status: 'TIMEOUT' }), 2500))
      ]);
      databaseActive = Boolean(pg && (pg.active || pg.connected));
      databaseStatus = databaseActive ? 'ONLINE' : String(pg?.status || 'DEGRADED');
    }
    if (databaseActive && prisma.tenant && typeof prisma.tenant.count === 'function') {
      activeTenantCount = await prisma.tenant.count({ where: { isDeleted: false, isActive: true } }).catch(() => 0);
    }
  } catch {
    databaseActive = false;
    databaseStatus = 'UNREACHABLE';
  }

  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const memoryPct = Number((((totalMem - freeMem) / Math.max(1, totalMem)) * 100).toFixed(2));
  const responseTimeMs = Math.max(1, Date.now() - startedMs);

  return {
    status: databaseActive ? 'HEALTHY' : 'DEGRADED',
    systemCode: process.env.CENTRAL_SYSTEM_CODE || DEFAULT_SYSTEM_CODE,
    version: ADAPTER_API_VERSION,
    adapterEnabled: isCentralAdapterEnabled(),
    databaseStatus,
    databaseActive,
    activeTenantCount,
    latencyMs: responseTimeMs,
    memoryPct,
    uptimeSeconds: Math.floor(process.uptime()),
    checkedAt: new Date().toISOString()
  };
}

/**
 * Verifies and executes a signed Ed25519 lifecycle command dispatched by Layer A Central Control Plane.
 * Enforces opt-in feature flag, cryptographic authenticity, system scope, TTL, single-use nonce replay guard,
 * and idempotent receipt handling.
 */
async function executeVerifiedCentralCommand(envelope) {
  if (!isCentralAdapterEnabled()) {
    return {
      httpStatus: 503,
      body: {
        acknowledged: false,
        status: 'error',
        code: 'CENTRAL_ADAPTER_DISABLED',
        message: 'GBS_SCHOOL Central Control Plane adapter is disabled (CENTRAL_CONTROL_PLANE_ENABLED=false).'
      }
    };
  }

  const sdk = loadCentralControlSdk();
  const expectedSystemCode = (process.env.CENTRAL_SYSTEM_CODE || DEFAULT_SYSTEM_CODE).trim().toUpperCase();
  const publicKeyPem = resolveCommandPublicKeyPem(envelope && envelope.keyId);

  if (!publicKeyPem) {
    return {
      httpStatus: 503,
      body: {
        acknowledged: false,
        status: 'error',
        code: 'CENTRAL_PUBLIC_KEY_NOT_CONFIGURED',
        message: 'CENTRAL_COMMAND_PUBLIC_KEY_PEM is not configured on this GBS product instance.'
      }
    };
  }

  // Exact idempotent replay returns prior verified receipt ONLY if the signature itself is authentic
  const verification = await sdk.verifySignedCentralCommand(envelope, {
    controlPlanePublicKeyPem: publicKeyPem,
    expectedSystemCode,
    nonceStore: getNonceStore()
  });

  if (!verification.valid) {
    const httpStatus =
      verification.code === 'COMMAND_REPLAY_DETECTED'
        ? 409
        : verification.code === 'DISALLOWED_COMMAND_OPERATION' || verification.code === 'COMMAND_SYSTEM_MISMATCH'
          ? 403
          : 401;

    return {
      httpStatus,
      body: {
        acknowledged: false,
        status: 'error',
        code: verification.code,
        message: verification.message
      }
    };
  }

  const p = verification.payload;
  const externalTenantId =
    p.parameters && typeof p.parameters.externalTenantId === 'string'
      ? p.parameters.externalTenantId.trim()
      : null;

  // Idempotent return if identical idempotencyKey was already applied
  if (adapterReceipts.has(p.idempotencyKey)) {
    return {
      httpStatus: 200,
      body: {
        ...adapterReceipts.get(p.idempotencyKey),
        idempotentReplay: true
      }
    };
  }

  let previousLocalState = adapterTenantStates.get(p.tenantId) || 'ACTIVE';
  let persistenceTarget = 'ADAPTER_STATE_REGISTRY';
  let matchedLocalTenantCode = externalTenantId || p.tenantUid || p.tenantId;

  // Attempt live PostgreSQL Tenant update if externalTenantId matches an existing Layer B school tenant
  try {
    const prisma = require('../../core/database/prisma.client');
    if (externalTenantId && prisma && prisma.tenant && typeof prisma.tenant.findFirst === 'function') {
      const numericId = /^\d+$/.test(externalTenantId) ? Number(externalTenantId) : null;
      const whereClause = numericId
        ? { OR: [{ id: numericId }, { code: externalTenantId }], isDeleted: false }
        : { code: externalTenantId, isDeleted: false };

      const dbTenant = await prisma.tenant.findFirst({ where: whereClause }).catch(() => null);
      if (dbTenant) {
        previousLocalState = dbTenant.status || 'ACTIVE';
        const nextLocal = mapOperationToLocalSubscriptionStatus(p.operation, previousLocalState);
        await prisma.tenant.update({
          where: { id: dbTenant.id },
          data: {
            status: nextLocal.status,
            isActive: nextLocal.isActive
          }
        });
        persistenceTarget = 'POSTGRESQL_TENANTS_TABLE';
        matchedLocalTenantCode = dbTenant.code;
      }
    }
  } catch {
    // Graceful fallback to isolated adapter registry if PostgreSQL is unreachable
  }

  const mappedNext = mapOperationToLocalSubscriptionStatus(p.operation, previousLocalState);
  adapterTenantStates.set(p.tenantId, mappedNext.status);

  if (p.operation === 'REVOKE_LICENSE' && p.parameters && typeof p.parameters.licenseId === 'string') {
    localRevokedLicenseIds.add(p.parameters.licenseId);
  }

  const receipt = {
    acknowledged: true,
    status: 'success',
    adapterReceiptId: `GBS-SCH-RCPT-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
    commandId: p.commandId,
    idempotencyKey: p.idempotencyKey,
    systemCode: expectedSystemCode,
    tenantId: p.tenantId,
    tenantUid: p.tenantUid || null,
    externalTenantId: matchedLocalTenantCode,
    operation: p.operation,
    previousLocalState,
    newLocalState: mappedNext.status,
    localIsActive: mappedNext.isActive,
    persistenceTarget,
    appliedAt: new Date().toISOString()
  };

  adapterReceipts.set(p.idempotencyKey, receipt);
  return { httpStatus: 200, body: receipt };
}

/**
 * Offline-capable cryptographic verification of an Ed25519 GBS License Certificate.
 * Works seamlessly even when the Layer A Central Control Plane is offline!
 */
function verifyLocalTenantLicenseOffline(envelope, expectedTenantId) {
  const publicKeyPem = resolveLicensePublicKeyPem();
  if (!publicKeyPem) {
    return {
      httpStatus: 503,
      body: {
        valid: false,
        status: 'error',
        code: 'CENTRAL_LICENSE_PUBLIC_KEY_NOT_CONFIGURED',
        message: 'CENTRAL_LICENSE_PUBLIC_KEY_PEM is not configured for offline license verification.'
      }
    };
  }

  const sdk = loadCentralControlSdk();
  const expectedSystemCode = (process.env.CENTRAL_SYSTEM_CODE || DEFAULT_SYSTEM_CODE).trim().toUpperCase();
  const result = sdk.verifySignedGbsLicense(envelope, {
    controlPlanePublicKeyPem: publicKeyPem,
    expectedSystemCode,
    expectedTenantId,
    revokedLicenseIds: localRevokedLicenseIds
  });

  if (!result.valid) {
    return {
      httpStatus: 403,
      body: {
        valid: false,
        status: 'error',
        code: result.code,
        message: result.message
      }
    };
  }

  return {
    httpStatus: 200,
    body: {
      valid: true,
      status: 'success',
      verificationMode: 'OFFLINE_ED25519_VERIFIED',
      inGracePeriod: result.inGracePeriod,
      daysRemaining: result.daysRemaining,
      license: result.payload
    }
  };
}

/**
 * Pushes signed real health telemetry from Layer B GBS_SCHOOL to Layer A /api/v1/health-telemetry/report.
 */
async function pushSignedHealthTelemetryToCentral() {
  if (!isCentralAdapterEnabled()) {
    return { sent: false, reason: 'CENTRAL_ADAPTER_DISABLED' };
  }
  const baseUrl = process.env.CENTRAL_CONTROL_PLANE_URL;
  const keyId = process.env.CENTRAL_SERVICE_KEY_ID;
  const sharedSecret = process.env.CENTRAL_SERVICE_SHARED_SECRET;
  if (!baseUrl || !keyId || !sharedSecret) {
    return { sent: false, reason: 'CENTRAL_SERVICE_CREDENTIALS_NOT_CONFIGURED' };
  }

  const sdk = loadCentralControlSdk();
  const report = await buildAdapterHealthReport();
  const client = new sdk.GbsCentralServiceClient({
    controlPlaneBaseUrl: baseUrl,
    systemCode: (process.env.CENTRAL_SYSTEM_CODE || DEFAULT_SYSTEM_CODE).trim().toUpperCase(),
    keyId,
    signingSecret: sharedSecret
  });

  const resp = await client.reportHealthTelemetry({
    status: report.status,
    version: report.version,
    databaseStatus: report.databaseStatus,
    activeTenantCount: report.activeTenantCount,
    latencyMs: report.latencyMs,
    details: {
      memoryPct: report.memoryPct,
      uptimeSeconds: report.uptimeSeconds,
      adapterEnabled: report.adapterEnabled
    }
  });

  return {
    sent: resp.ok,
    httpStatus: resp.httpStatus,
    response: resp.body
  };
}

function resetAdapterStateForTest() {
  adapterTenantStates.clear();
  adapterReceipts.clear();
  localRevokedLicenseIds.clear();
  nonceStoreInstance = null;
}

module.exports = {
  isCentralAdapterEnabled,
  getAdapterStatus,
  buildAdapterHealthReport,
  executeVerifiedCentralCommand,
  verifyLocalTenantLicenseOffline,
  pushSignedHealthTelemetryToCentral,
  resetAdapterStateForTest
};

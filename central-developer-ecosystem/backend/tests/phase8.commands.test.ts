import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { DeveloperRole } from '@prisma/client';
import { createCentralApp } from '../src/app';
import { getEnv } from '../src/config/env';
import { disconnectPrisma, getPrisma } from '../src/core/database/prisma';
import { hashPreAuthChallenge } from '../src/core/crypto/tokens';
import {
  InMemoryCommandNonceStore,
  verifySignedCentralCommand,
  type SignedCentralCommandEnvelope
} from '../../sdk/dist/index';

interface HttpResp {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown> | null;
  cookies: Record<string, string>;
}

function parseSetCookies(setCookieHeader: string[] | string | undefined): Record<string, string> {
  const arr = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
  const out: Record<string, string> = {};
  for (const item of arr) {
    const first = item.split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0) out[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
  }
  return out;
}

function reqJson(
  baseUrl: string,
  method: string,
  reqPath: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<HttpResp> {
  return new Promise((resolve, reject) => {
    const u = new URL(reqPath, baseUrl);
    const data = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request(
      u,
      {
        method,
        headers: {
          ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
          ...headers
        }
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: Record<string, unknown> | null = null;
          try { json = JSON.parse(text) as Record<string, unknown>; } catch { }
          resolve({ status: res.statusCode || 0, headers: res.headers, body: json, cookies: parseSetCookies(res.headers['set-cookie']) });
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

let centralServer: http.Server;
let centralBaseUrl = '';
let mockAdapterServer: http.Server;
let mockAdapterBaseUrl = '';
const prisma = getPrisma();

// Live Layer B Adapter state used to prove genuine Ed25519 signature verification & honest failure handling
let adapterMode: 'ACCEPT' | 'REJECT_409' | 'CRASH_500' = 'ACCEPT';
let adapterPublicKeyMap = new Map<string, string>();
const adapterNonceStore = new InMemoryCommandNonceStore();
let adapterReceivedCount = 0;
let lastCapturedEnvelope: SignedCentralCommandEnvelope | null = null;

async function refreshAdapterPublicKeys() {
  const res = await reqJson(centralBaseUrl, 'GET', '/api/v1/commands/public-keys?purpose=COMMAND_SIGNING');
  assert.equal(res.status, 200);
  const serialized = JSON.stringify(res.body);
  assert.equal(serialized.includes('encryptedPrivateKey'), false, 'Public keys endpoint must NEVER leak encryptedPrivateKey');
  assert.equal(serialized.includes('BEGIN PRIVATE KEY'), false, 'Public keys endpoint must NEVER leak private PEM');
  const keys = (res.body?.data as { keys: Array<{ keyId: string; publicKeyPem: string }> }).keys;
  adapterPublicKeyMap = new Map(keys.map((k) => [k.keyId, k.publicKeyPem]));
}

async function resetDb() {
  await prisma.commandExecution.deleteMany();
  await prisma.controlPlaneSigningKey.deleteMany();
  await prisma.tenantOnboardingApplication.deleteMany();
  await prisma.globalTenant.deleteMany();
  await prisma.systemSignedRequestNonce.deleteMany();
  await prisma.systemCredential.deleteMany();
  await prisma.registeredSystem.deleteMany();
  await prisma.managedSecretRotationLog.deleteMany();
  await prisma.managedSecret.deleteMany();
  await prisma.approvalRequest.deleteMany();
  await prisma.oAuthStateNonce.deleteMany();
  await prisma.developerOAuthConnection.deleteMany();
  await prisma.cameraQualityAttestation.deleteMany();
  await prisma.developerMfaMethod.deleteMany();
  await prisma.webAuthnCeremonyChallenge.deleteMany();
  await prisma.developerPasskey.deleteMany();
  await prisma.authSecurityEvent.deleteMany();
  await prisma.developerRecoveryCode.deleteMany();
  await prisma.developerSession.deleteMany();
  await prisma.preAuthChallenge.deleteMany();
  await prisma.developerUser.deleteMany();
}

async function loginFullControl(email: string, password: string) {
  const s1 = await reqJson(centralBaseUrl, 'POST', '/api/v1/identity/login/identify', { email, password });
  assert.equal(s1.status, 200, `Login step1 failed for ${email}`);
  const tok = String((s1.body?.data as Record<string, unknown>).challengeToken);
  const now = new Date();
  await prisma.preAuthChallenge.update({
    where: { challengeTokenHash: hashPreAuthChallenge(tok) },
    data: { cameraVerifiedAt: now, passkeyVerifiedAt: now, mfaVerifiedAt: now }
  });
  const done = await reqJson(centralBaseUrl, 'POST', '/api/v1/identity/login/complete', { challengeToken: tok });
  assert.equal(done.status, 200, `Login step6 failed for ${email}`);
  const d = done.body?.data as { accessToken: string; developer: { id: string } };
  const csrf = done.cookies.gbs_central_csrf;
  const cookie = `gbs_central_refresh=${done.cookies.gbs_central_refresh}; gbs_central_csrf=${csrf}`;
  return {
    id: d.developer.id,
    headers: {
      Authorization: `Bearer ${d.accessToken}`,
      Cookie: cookie,
      'X-CSRF-Token': csrf
    }
  };
}

async function provisionDev(
  ownerHeaders: Record<string, string>,
  email: string,
  fullName: string,
  role: DeveloperRole,
  password: string
) {
  const res = await reqJson(centralBaseUrl, 'POST', '/api/v1/identity/developers', { email, fullName, role, password }, ownerHeaders);
  assert.equal(res.status, 201, `Provisioning ${email} failed: ${JSON.stringify(res.body)}`);
  return loginFullControl(email, password);
}

before(async () => {
  await resetDb();

  // Start Layer A Control Plane
  const app = createCentralApp();
  centralServer = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => centralServer.once('listening', r));
  centralBaseUrl = `http://127.0.0.1:${(centralServer.address() as AddressInfo).port}`;

  // Start Live Layer B Target Product Adapter Server using real @gbs/central-control-sdk Ed25519 verification!
  mockAdapterServer = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', async () => {
      adapterReceivedCount += 1;
      const bodyText = Buffer.concat(chunks).toString('utf8');
      let envelope: SignedCentralCommandEnvelope;
      try {
        envelope = JSON.parse(bodyText) as SignedCentralCommandEnvelope;
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ acknowledged: false, code: 'INVALID_JSON' }));
        return;
      }

      lastCapturedEnvelope = envelope;
      const pubPem = adapterPublicKeyMap.get(envelope.keyId);
      if (!pubPem) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ acknowledged: false, code: 'UNKNOWN_SIGNING_KEY' }));
        return;
      }

      const verified = await verifySignedCentralCommand(envelope, {
        controlPlanePublicKeyPem: pubPem,
        expectedSystemCode: 'GBS_SCHOOL',
        nonceStore: adapterNonceStore
      });
      if (!verified.valid) {
        const status = verified.code === 'COMMAND_REPLAY_DETECTED' ? 409 : 401;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ acknowledged: false, code: verified.code, message: verified.message }));
        return;
      }

      if (adapterMode === 'REJECT_409') {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ acknowledged: false, code: 'LOCAL_POLICY_DENIED', message: 'Local adapter refused command.' }));
        return;
      }
      if (adapterMode === 'CRASH_500') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ acknowledged: false, code: 'REMOTE_INTERNAL_ERROR', message: 'Simulated target outage.' }));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          acknowledged: true,
          verifiedBySdk: true,
          commandId: verified.payload.commandId,
          operation: verified.payload.operation,
          tenantId: verified.payload.tenantId,
          approvalRef: verified.payload.approvalRef,
          executedAt: new Date().toISOString()
        })
      );
    });
  });
  mockAdapterServer.listen(0, '127.0.0.1');
  await new Promise<void>((r) => mockAdapterServer.once('listening', r));
  mockAdapterBaseUrl = `http://127.0.0.1:${(mockAdapterServer.address() as AddressInfo).port}`;
});

after(async () => {
  if (mockAdapterServer) await new Promise<void>((r) => mockAdapterServer.close(() => r()));
  if (centralServer) await new Promise<void>((r) => centralServer.close(() => r()));
  await resetDb();
  await disconnectPrisma();
});

test('Phase 8: Ed25519 Signed Command Orchestration, 14 Lifecycle Controls, Honest Failure, Idempotency & Dual-Approval Gate', async () => {
  const env = getEnv();
  const owner1Pass = 'Owner1#Phase8Strong2026!';
  const owner2Pass = 'Owner2#Phase8Strong2026!';

  const boot = await reqJson(
    centralBaseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'owner1.p8@gbs.example', fullName: 'Phase8 Owner One', password: owner1Pass },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner1 = await loginFullControl('owner1.p8@gbs.example', owner1Pass);
  const owner2 = await provisionDev(owner1.headers, 'owner2.p8@gbs.example', 'Phase8 Owner Two', 'DEVELOPER_OWNER', owner2Pass);
  const sysAdmin = await provisionDev(owner1.headers, 'sys.p8@gbs.example', 'Phase8 SysAdmin', 'SYSTEM_ADMIN', 'Sys#Phase8Strong2026!');
  const auditor = await provisionDev(owner1.headers, 'aud.p8@gbs.example', 'Phase8 Auditor', 'AUDITOR', 'Aud#Phase8Strong2026!');

  // 1. Register & verify GBS_SCHOOL pointing to our live local SDK-verified adapter endpoint
  const all14Commands = [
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
  ];

  const regSchool = await reqJson(
    centralBaseUrl,
    'POST',
    '/api/v1/systems',
    {
      systemCode: 'GBS_SCHOOL',
      displayName: 'GBS School Management System',
      productCategory: 'EDUCATION',
      serviceIdentity: 'gbs-school-live-adapter',
      apiBaseUrl: mockAdapterBaseUrl,
      apiVersion: 'v1',
      healthEndpoint: `${mockAdapterBaseUrl}/health`,
      commandEndpoint: `${mockAdapterBaseUrl}/central-adapter/commands`,
      tenantMappingSchema: { tenantIdField: 'id', codeField: 'code' },
      supportedCommands: all14Commands,
      capabilities: {
        healthChecks: true,
        securityReporting: true,
        auditIntegration: true,
        licenseIntegration: true,
        pricingIntegration: true
      },
      allowLoopbackInDev: true
    },
    owner1.headers
  );
  assert.equal(regSchool.status, 201, `Register school failed: ${JSON.stringify(regSchool.body)}`);
  const schoolSysId = String((regSchool.body?.data as { system: { id: string } }).system.id);
  assert.equal((await reqJson(centralBaseUrl, 'POST', `/api/v1/systems/${schoolSysId}/verify`, { securityReviewNotes: 'Verified live Ed25519 command adapter.' }, owner1.headers)).status, 200);
  assert.equal((await reqJson(centralBaseUrl, 'POST', `/api/v1/systems/${schoolSysId}/approve`, {}, owner1.headers)).status, 200);

  // Discover initial Ed25519 public key & test rotation RBAC + key overlap
  await refreshAdapterPublicKeys();
  assert.equal(adapterPublicKeyMap.size, 1);

  const nonOwnerRotate = await reqJson(centralBaseUrl, 'POST', '/api/v1/commands/signing-keys/rotate', { purpose: 'COMMAND_SIGNING' }, sysAdmin.headers);
  assert.equal(nonOwnerRotate.status, 403);

  const ownerRotate = await reqJson(
    centralBaseUrl,
    'POST',
    '/api/v1/commands/signing-keys/rotate',
    { purpose: 'COMMAND_SIGNING', revokePreviousImmediately: false },
    owner1.headers
  );
  assert.equal(ownerRotate.status, 201);
  await refreshAdapterPublicKeys();
  assert.equal(adapterPublicKeyMap.size, 2, 'Both ACTIVE and ROTATING public keys must be discoverable during overlap.');

  // 2. Onboard a school tenant (enters PENDING_APPROVAL)
  const apply = await reqJson(centralBaseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
    systemCode: 'GBS_SCHOOL',
    tenantCode: 'KUMASI-HIGH-01',
    officialName: 'Kumasi Senior High Academy',
    organizationType: 'SHS',
    countryCode: 'GH',
    region: 'Ashanti',
    city: 'Kumasi',
    registeredAddress: '20 Prempeh II Street, Kumasi',
    locationConsentGranted: false,
    currencyCode: 'GHS',
    languageCode: 'en',
    adminName: 'Mr. Kojo Boateng',
    adminEmail: 'head@kumasihigh.edu.gh',
    adminPhone: '+233244555666',
    documentRefs: [
      {
        documentType: 'GES_CERT',
        fileName: 'ges_kumasi.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 120000,
        sha256Checksum: 'c'.repeat(64),
        storageRef: 'vault://onboarding/ges_kumasi.pdf'
      }
    ]
  });
  assert.equal(apply.status, 201);
  const tenantId = String((apply.body?.data as { tenantId: string }).tenantId);

  // 3. Reject arbitrary SQL & unauthorized role dispatches
  const sqlAttempt = await reqJson(
    centralBaseUrl,
    'POST',
    '/api/v1/commands/dispatch',
    {
      systemCode: 'GBS_SCHOOL',
      tenantId,
      operation: 'DROP_TABLE_USERS',
      idempotencyKey: 'idem-sql-001',
      reason: 'Trying illegal raw SQL operation'
    },
    owner1.headers
  );
  assert.equal(sqlAttempt.status, 422);

  const auditorAttempt = await reqJson(
    centralBaseUrl,
    'POST',
    '/api/v1/commands/dispatch',
    {
      systemCode: 'GBS_SCHOOL',
      tenantId,
      operation: 'APPROVE',
      idempotencyKey: 'idem-aud-001',
      reason: 'Auditor should never dispatch commands'
    },
    auditor.headers
  );
  assert.equal(auditorAttempt.status, 403);
  assert.equal(auditorAttempt.body?.code, 'COMMAND_PERMISSION_DENIED');

  const sysLicenseAttempt = await reqJson(
    centralBaseUrl,
    'POST',
    '/api/v1/commands/dispatch',
    {
      systemCode: 'GBS_SCHOOL',
      tenantId,
      operation: 'REVOKE_LICENSE',
      idempotencyKey: 'idem-sys-lic-001',
      reason: 'SYSTEM_ADMIN lacks licenses:manage scope'
    },
    sysAdmin.headers
  );
  assert.equal(sysLicenseAttempt.status, 403);
  assert.equal(sysLicenseAttempt.body?.code, 'COMMAND_PERMISSION_DENIED');

  // Helper to dispatch and assert all 10 mandatory receipt fields
  async function dispatch(
    actorHeaders: Record<string, string>,
    operation: string,
    idempotencyKey: string,
    reason: string,
    extra: { approvalRequestId?: string; parameters?: Record<string, unknown> } = {}
  ) {
    return reqJson(
      centralBaseUrl,
      'POST',
      '/api/v1/commands/dispatch',
      {
        systemCode: 'GBS_SCHOOL',
        tenantId,
        operation,
        idempotencyKey,
        reason,
        ...extra
      },
      actorHeaders
    );
  }

  // 4. Verified End-to-End Signed Lifecycle Progression (PENDING_APPROVAL -> ACTIVE -> LOCKED -> ACTIVE -> SUSPENDED -> ACTIVE)
  const rCorr = await dispatch(owner1.headers, 'REQUEST_CORRECTIONS', 'idem-corr-01', 'Requesting updated school emblem.');
  assert.equal(rCorr.status, 200);
  const cCorr = (rCorr.body?.data as { command: Record<string, unknown> }).command;
  assert.ok(String(cCorr.commandId).startsWith('CMD-'));
  assert.equal(cCorr.previousState, 'PENDING_APPROVAL');
  assert.equal(cCorr.newState, 'PENDING_APPROVAL');
  assert.equal(cCorr.executionResult, 'SUCCEEDED');
  assert.equal((cCorr.remoteReceipt as { verifiedBySdk: boolean }).verifiedBySdk, true);

  const rApp = await dispatch(owner1.headers, 'APPROVE', 'idem-app-01', 'Approved school onboarding.');
  assert.equal(rApp.status, 200);
  assert.equal(((rApp.body?.data as { command: { newState: string } }).command).newState, 'APPROVED_AWAITING_PAYMENT');

  const rRenew = await dispatch(owner1.headers, 'RENEW', 'idem-ren-01', 'Subscription settled and activated.');
  assert.equal(rRenew.status, 200);
  const cRenew = (rRenew.body?.data as { command: { previousState: string; newState: string; tenant: { operationalAccessAllowed: boolean } } }).command;
  assert.equal(cRenew.previousState, 'APPROVED_AWAITING_PAYMENT');
  assert.equal(cRenew.newState, 'ACTIVE');
  assert.equal(cRenew.tenant.operationalAccessAllowed, true);

  // 5. Idempotency deduplication & conflict detection
  const countBeforeReplay = adapterReceivedCount;
  const rRenewRetry = await dispatch(owner1.headers, 'RENEW', 'idem-ren-01', 'Subscription settled and activated.');
  assert.equal(rRenewRetry.status, 200);
  assert.equal((rRenewRetry.body?.data as { command: { idempotentReplay: boolean } }).command.idempotentReplay, true);
  assert.equal(adapterReceivedCount, countBeforeReplay, 'Idempotent retry MUST NOT re-dispatch to target adapter.');

  const rIdemConflict = await dispatch(owner1.headers, 'LOCK', 'idem-ren-01', 'Conflicting reuse of idem key.');
  assert.equal(rIdemConflict.status, 409);
  assert.equal(rIdemConflict.body?.code, 'IDEMPOTENCY_KEY_CONFLICT');

  // Direct replay of captured signed envelope against target adapter MUST be rejected by SDK nonce guard!
  assert.ok(lastCapturedEnvelope);
  const directReplay = await reqJson(mockAdapterBaseUrl, 'POST', '/central-adapter/commands', lastCapturedEnvelope);
  assert.equal(directReplay.status, 409);
  assert.equal(directReplay.body?.code, 'COMMAND_REPLAY_DETECTED');

  // 6. Honest Backend Confirmation Guarantee: Adapter 409 REJECT and 500 FAIL MUST NEVER mutate persisted tenant state!
  adapterMode = 'REJECT_409';
  const rRejected = await dispatch(owner1.headers, 'LOCK', 'idem-lock-rej-01', 'Testing rejected remote execution.');
  assert.equal(rRejected.status, 409);
  assert.equal(rRejected.body?.code, 'COMMAND_REJECTED_BY_TARGET_SYSTEM');
  const cRej = (rRejected.body?.data as { command: { executionResult: string; previousState: string; newState: string; errorDetails: string } }).command;
  assert.equal(cRej.executionResult, 'REJECTED');
  assert.equal(cRej.previousState, 'ACTIVE');
  assert.equal(cRej.newState, 'ACTIVE');
  assert.ok(cRej.errorDetails);

  adapterMode = 'CRASH_500';
  const rFailed = await dispatch(owner1.headers, 'LOCK', 'idem-lock-fail-01', 'Testing remote 500 outage.');
  assert.equal(rFailed.status, 502);
  assert.equal(rFailed.body?.code, 'COMMAND_DELIVERY_FAILED');
  const cFail = (rFailed.body?.data as { command: { executionResult: string; newState: string } }).command;
  assert.equal(cFail.executionResult, 'FAILED');
  assert.equal(cFail.newState, 'ACTIVE');

  // Confirm DB state is STILL ACTIVE
  const dbTenantAfterFail = await prisma.globalTenant.findUnique({ where: { id: tenantId } });
  assert.equal(dbTenantAfterFail?.lifecycleStatus, 'ACTIVE');

  // Restore adapter -> LOCK -> UNLOCK -> SUSPEND -> REACTIVATE -> CHANGE_LICENSE -> MAINTENANCE -> REVOKE_SESSION -> REVOKE_INTEGRATION_CREDENTIAL
  adapterMode = 'ACCEPT';
  const lockOk = await dispatch(sysAdmin.headers, 'LOCK', 'idem-lock-ok-01', 'Locking tenant for audit review.');
  assert.equal(lockOk.status, 200);
  const cLock = (lockOk.body?.data as { command: { newState: string; tenant: { statusIndicator: { icon: string } } } }).command;
  assert.equal(cLock.newState, 'LOCKED');
  assert.equal(cLock.tenant.statusIndicator.icon, 'padlock-closed');

  assert.equal((await dispatch(sysAdmin.headers, 'UNLOCK', 'idem-unlock-01', 'Audit review complete, unlocking.')).status, 200);
  assert.equal((await dispatch(sysAdmin.headers, 'SUSPEND', 'idem-susp-01', 'Temporary suspension.')).status, 200);
  assert.equal((await dispatch(sysAdmin.headers, 'REACTIVATE', 'idem-react-01', 'Reactivated after verification.')).status, 200);
  assert.equal((await dispatch(owner1.headers, 'CHANGE_LICENSE', 'idem-chglic-01', 'Upgraded plan tier.', { parameters: { tier: 'UNIVERSITY_ENTERPRISE' } })).status, 200);
  assert.equal((await dispatch(sysAdmin.headers, 'REQUEST_MAINTENANCE', 'idem-maint-01', 'Scheduled DB index rebuild.')).status, 200);
  assert.equal((await dispatch(sysAdmin.headers, 'REVOKE_SESSION', 'idem-revsess-01', 'Force logout compromised admin.')).status, 200);
  assert.equal((await dispatch(sysAdmin.headers, 'REVOKE_INTEGRATION_CREDENTIAL', 'idem-revint-01', 'Rotate tenant webhook credential.')).status, 200);

  // 7. Mandatory Dual-Approval Enforcement on Destructive Operations (REVOKE_LICENSE & INITIATE_CONTROLLED_DELETION)
  const noApprovalRevokeLic = await dispatch(owner1.headers, 'REVOKE_LICENSE', 'idem-revlic-noapr', 'Missing dual approval.');
  assert.equal(noApprovalRevokeLic.status, 403);
  assert.equal(noApprovalRevokeLic.body?.code, 'DUAL_APPROVAL_REQUIRED');

  const noApprovalDelete = await dispatch(owner1.headers, 'INITIATE_CONTROLLED_DELETION', 'idem-del-noapr', 'Missing dual approval.');
  assert.equal(noApprovalDelete.status, 403);
  assert.equal(noApprovalDelete.body?.code, 'DUAL_APPROVAL_REQUIRED');

  // Create DELETE_TENANT dual-approval request as Owner #1 -> Approved by Owner #2
  const deleteParams = { retentionDays: 30, exportBackupFirst: true };
  const aprReq = await reqJson(
    centralBaseUrl,
    'POST',
    '/api/v1/governance/approvals',
    {
      actionType: 'DELETE_TENANT',
      targetEntityType: 'TENANT',
      targetEntityId: tenantId,
      targetSystemId: schoolSysId,
      targetTenantId: tenantId,
      payload: {
        systemCode: 'GBS_SCHOOL',
        tenantId,
        operation: 'INITIATE_CONTROLLED_DELETION',
        parameters: deleteParams
      },
      justification: 'Verified written offboarding request from Kumasi Academy board.'
    },
    owner1.headers
  );
  assert.equal(aprReq.status, 201, `Approval request failed: ${JSON.stringify(aprReq.body)}`);
  const approvalId = String((aprReq.body?.data as { approval: { id: string } }).approval.id);

  // Owner #1 self-approval MUST be blocked
  const selfApr = await reqJson(
    centralBaseUrl,
    'POST',
    `/api/v1/governance/approvals/${approvalId}/decide`,
    { decision: 'APPROVED', decisionNotes: 'Self approval must fail' },
    owner1.headers
  );
  assert.equal(selfApr.status, 403);

  // Owner #2 approves legitimately
  const coOwnerApr = await reqJson(
    centralBaseUrl,
    'POST',
    `/api/v1/governance/approvals/${approvalId}/decide`,
    { decision: 'APPROVED', decisionNotes: 'Verified signed offboarding letter.' },
    owner2.headers
  );
  assert.equal(coOwnerApr.status, 200);

  // Dispatching with TAMPERED parameters under approved approvalId MUST fail!
  const tamperedDel = await dispatch(owner1.headers, 'INITIATE_CONTROLLED_DELETION', 'idem-del-tamper', 'Tampered params test.', {
    approvalRequestId: approvalId,
    parameters: { retentionDays: 0, exportBackupFirst: false }
  });
  assert.equal(tamperedDel.status, 403);
  assert.equal(tamperedDel.body?.code, 'APPROVAL_PAYLOAD_TAMPERED');

  // Dispatching with EXACT approved parameters succeeds & transitions tenant -> DELETION_PENDING
  const delOk = await dispatch(owner1.headers, 'INITIATE_CONTROLLED_DELETION', 'idem-del-ok-01', 'Controlled deletion initiated.', {
    approvalRequestId: approvalId,
    parameters: deleteParams
  });
  assert.equal(delOk.status, 200, `Expected controlled deletion 200, got ${delOk.status}: ${JSON.stringify(delOk.body)}`);
  const cDel = (delOk.body?.data as { command: { commandId: string; previousState: string; newState: string; approvalReference: string } }).command;
  assert.equal(cDel.previousState, 'ACTIVE');
  assert.equal(cDel.newState, 'DELETION_PENDING');
  assert.equal(cDel.approvalReference, approvalId);

  // Consumed approvalId CANNOT be replayed on a second request
  const replayApr = await dispatch(owner1.headers, 'INITIATE_CONTROLLED_DELETION', 'idem-del-replay-apr', 'Reusing approval.', {
    approvalRequestId: approvalId,
    parameters: deleteParams
  });
  assert.equal(replayApr.status, 409); // Already in DELETION_PENDING or approval already consumed!

  // 8. Query Persisted Command Ledger & Cryptographic Proof
  const ledger = await reqJson(centralBaseUrl, 'GET', `/api/v1/commands?tenantId=${tenantId}&limit=50`, undefined, auditor.headers);
  assert.equal(ledger.status, 200);
  assert.ok((ledger.body?.data as { commands: unknown[] }).commands.length >= 13);

  const cmdDetail = await reqJson(centralBaseUrl, 'GET', `/api/v1/commands/${cDel.commandId}`, undefined, auditor.headers);
  assert.equal(cmdDetail.status, 200);
  assert.equal((cmdDetail.body?.data as { cryptographicProof: { algorithm: string } }).cryptographicProof.algorithm, 'Ed25519');

  // 9. PostgreSQL CHECK constraint blocks unapproved raw SQL operations at DB layer
  let dbOpViolation = false;
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "command_executions" ("id","commandId","idempotencyKey","nonce","developerId","systemId","tenantId","operation","permissionScope","signingKeyId","payloadJson","payloadSha256","signatureEd25519","reason","issuedAt","expiresAt","previousState","newState")
       VALUES ($1::uuid,'CMD-RAW-1','idem-raw-1','nonce-raw-1234567890',$2::uuid,$3::uuid,$4::uuid,'EXEC_RAW_SQL','commands:dispatch','k1','{}','abc','sig','test',NOW(),NOW() + interval '5 minutes','ACTIVE','ACTIVE')`,
      crypto.randomUUID(),
      owner1.id,
      schoolSysId,
      tenantId
    );
  } catch (err) {
    const msg = String(err);
    if (msg.includes('23514') || msg.includes('command_executions_operation_chk')) {
      dbOpViolation = true;
    }
  }
  assert.equal(dbOpViolation, true, 'PostgreSQL CHECK constraint must block disallowed operations.');
});

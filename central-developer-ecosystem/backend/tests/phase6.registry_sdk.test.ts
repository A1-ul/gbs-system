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
  GbsCentralServiceClient,
  InMemoryCommandNonceStore,
  signCentralCommand,
  signGbsLicenseCertificate,
  verifySignedCentralCommand,
  verifySignedGbsLicense,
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

let server: http.Server;
let baseUrl = '';
const prisma = getPrisma();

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
  const s1 = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', { email, password });
  assert.equal(s1.status, 200, `Login step1 failed for ${email}`);
  const tok = String((s1.body?.data as Record<string, unknown>).challengeToken);
  const now = new Date();
  await prisma.preAuthChallenge.update({
    where: { challengeTokenHash: hashPreAuthChallenge(tok) },
    data: { cameraVerifiedAt: now, passkeyVerifiedAt: now, mfaVerifiedAt: now }
  });
  const done = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/complete', { challengeToken: tok });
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

async function createDevAccount(
  ownerHeaders: Record<string, string>,
  email: string,
  fullName: string,
  role: DeveloperRole,
  password: string
) {
  const res = await reqJson(baseUrl, 'POST', '/api/v1/identity/developers', { email, fullName, role, password }, ownerHeaders);
  assert.equal(res.status, 201, `Provisioning ${email} failed: ${JSON.stringify(res.body)}`);
  return loginFullControl(email, password);
}

before(async () => {
  await resetDb();
  const app = createCentralApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (server) await new Promise<void>((r) => server.close(() => r()));
  await resetDb();
  await disconnectPrisma();
});

test('Phase 6A: System Registry SSRF defenses, verification gate, DEVELOPER_OWNER approval & SDK zero-trust signed auth', async () => {
  const env = getEnv();
  const ownerPass = 'Owner#Phase6Strong2026!';
  const sysPass = 'SysAdmin#Phase6Strong2026!';

  const boot = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    {
      email: 'owner.p6@gbs.example',
      fullName: 'Phase6 Owner',
      password: ownerPass
    },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201, `Bootstrap failed: ${JSON.stringify(boot.body)}`);
  const owner = await loginFullControl('owner.p6@gbs.example', ownerPass);
  const sysAdmin = await createDevAccount(owner.headers, 'sys.p6@gbs.example', 'Phase6 SysAdmin', 'SYSTEM_ADMIN', sysPass);

  const validCapabilities = {
    healthChecks: true,
    securityReporting: true,
    auditIntegration: true,
    licenseIntegration: true,
    pricingIntegration: true
  };

  const basePayload = {
    systemCode: 'GBS_SCHOOL',
    displayName: 'GBS School Management System',
    productCategory: 'EDUCATION',
    serviceIdentity: 'gbs-school-prod.internal-id',
    apiBaseUrl: 'https://gbs-system.onrender.com',
    apiVersion: 'v1',
    healthEndpoint: 'https://gbs-system.onrender.com/api/v1/health',
    commandEndpoint: 'https://gbs-system.onrender.com/api/v1/central-adapter/commands',
    tenantMappingSchema: { tenantIdField: 'id', codeField: 'schoolCode' },
    supportedCommands: ['LOCK', 'UNLOCK', 'SUSPEND', 'REACTIVATE', 'RENEW', 'CHANGE_LICENSE', 'REVOKE_LICENSE'],
    capabilities: validCapabilities
  };

  // 1. SSRF attacks MUST be blocked
  const ssrfCases = [
    { apiBaseUrl: 'http://169.254.169.254/latest/meta-data', expectedCode: 'SSRF_BLOCKED_HOST' },
    { apiBaseUrl: 'https://metadata.google.internal/computeMetadata/v1', expectedCode: 'SSRF_BLOCKED_HOST' },
    { apiBaseUrl: 'https://10.0.0.5/api', expectedCode: 'SSRF_BLOCKED_PRIVATE_IP' },
    { apiBaseUrl: 'https://192.168.1.50/api', expectedCode: 'SSRF_BLOCKED_PRIVATE_IP' },
    { apiBaseUrl: 'https://172.16.0.10/api', expectedCode: 'SSRF_BLOCKED_PRIVATE_IP' },
    { apiBaseUrl: 'https://user:secret@gbs-system.onrender.com', expectedCode: 'SSRF_BLOCKED_EMBEDDED_CREDENTIALS' },
    { apiBaseUrl: 'ftp://gbs-system.onrender.com/files', expectedCode: 'SSRF_BLOCKED_PROTOCOL' },
    { apiBaseUrl: 'http://127.0.0.1:4000', expectedCode: 'SSRF_BLOCKED_LOOPBACK' }
  ];

  for (const sc of ssrfCases) {
    const r = await reqJson(baseUrl, 'POST', '/api/v1/systems', { ...basePayload, apiBaseUrl: sc.apiBaseUrl }, sysAdmin.headers);
    assert.equal(r.status, 400, `Expected SSRF block for ${sc.apiBaseUrl}, got ${r.status}`);
    assert.equal(r.body?.code, sc.expectedCode);
  }

  // 2. Disallowed command capability (arbitrary SQL) MUST be rejected
  const badCmd = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/systems',
    { ...basePayload, supportedCommands: ['LOCK', 'EXEC_RAW_SQL'] },
    sysAdmin.headers
  );
  assert.equal(badCmd.status, 400);
  assert.equal(badCmd.body?.code, 'UNSUPPORTED_COMMAND_CAPABILITY');

  // 3. Invalid Ed25519 adapter key rejected
  const badKey = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/systems',
    { ...basePayload, adapterPublicKeyPem: 'NOT_A_VALID_PEM_KEY' },
    sysAdmin.headers
  );
  assert.equal(badKey.status, 400);
  assert.equal(badKey.body?.code, 'INVALID_ADAPTER_PUBLIC_KEY');

  // 4. Register GBS_SCHOOL and GBS_HOSPITAL cleanly with real Ed25519 public key
  const schoolKeyPair = crypto.generateKeyPairSync('ed25519');
  const schoolPubPem = schoolKeyPair.publicKey.export({ type: 'spki', format: 'pem' }).toString();

  const regSchool = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/systems',
    { ...basePayload, adapterPublicKeyPem: schoolPubPem },
    sysAdmin.headers
  );
  assert.equal(regSchool.status, 201);
  const schoolSys = (regSchool.body?.data as { system: { id: string; verificationStatus: string } }).system;
  assert.equal(schoolSys.verificationStatus, 'PENDING_VERIFICATION');

  // Duplicate systemCode blocked
  const dup = await reqJson(baseUrl, 'POST', '/api/v1/systems', basePayload, sysAdmin.headers);
  assert.equal(dup.status, 409);
  assert.equal(dup.body?.code, 'SYSTEM_ALREADY_REGISTERED');

  // Register second independent product (GBS_HOSPITAL)
  const regHospital = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/systems',
    {
      ...basePayload,
      systemCode: 'GBS_HOSPITAL',
      displayName: 'GBS Hospital Management System',
      productCategory: 'HEALTHCARE',
      serviceIdentity: 'gbs-hospital-prod',
      apiBaseUrl: 'https://hospital.gbs-system.example',
      healthEndpoint: 'https://hospital.gbs-system.example/api/v1/health',
      commandEndpoint: 'https://hospital.gbs-system.example/api/v1/central-adapter/commands'
    },
    sysAdmin.headers
  );
  assert.equal(regHospital.status, 201);

  // 5. Approval BEFORE verification checks MUST fail (409), and SYSTEM_ADMIN cannot approve (403)
  const sysApproveBlocked = await reqJson(baseUrl, 'POST', `/api/v1/systems/${schoolSys.id}/approve`, {}, sysAdmin.headers);
  assert.equal(sysApproveBlocked.status, 403);

  const preVerifyApprove = await reqJson(baseUrl, 'POST', `/api/v1/systems/${schoolSys.id}/approve`, {}, owner.headers);
  assert.equal(preVerifyApprove.status, 409);
  assert.equal(preVerifyApprove.body?.code, 'VERIFICATION_INCOMPLETE');

  // 6. Run technical & security verification checks -> pass
  const ver = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/systems/${schoolSys.id}/verify`,
    { securityReviewNotes: 'Verified TLS endpoints, Ed25519 adapter key, and tenant isolation contract.' },
    sysAdmin.headers
  );
  assert.equal(ver.status, 200);
  const verData = ver.body?.data as { verificationReport: { technicalCheckPassed: boolean; securityCheckPassed: boolean } };
  assert.equal(verData.verificationReport.technicalCheckPassed, true);
  assert.equal(verData.verificationReport.securityCheckPassed, true);

  // 7. DEVELOPER_OWNER approves -> transitions to VERIFIED + mints one-time credential
  const appResp = await reqJson(baseUrl, 'POST', `/api/v1/systems/${schoolSys.id}/approve`, {}, owner.headers);
  assert.equal(appResp.status, 200);
  const appData = appResp.body?.data as {
    system: { verificationStatus: string };
    initialCredential: { keyId: string; rawSecret: string; fingerprint: string };
  };
  assert.equal(appData.system.verificationStatus, 'VERIFIED');
  assert.ok(appData.initialCredential.keyId.startsWith('gbsk_'));
  assert.ok(appData.initialCredential.rawSecret.length >= 40);

  // 8. GET /api/v1/systems NEVER leaks rawSecret, encryptedSecret, iv, or authTag
  const listResp = await reqJson(baseUrl, 'GET', '/api/v1/systems', undefined, owner.headers);
  assert.equal(listResp.status, 200);
  const serializedList = JSON.stringify(listResp.body);
  assert.equal(serializedList.includes(appData.initialCredential.rawSecret), false);
  assert.equal(serializedList.includes('encryptedSecret'), false);
  assert.equal(serializedList.includes('authTag'), false);

  // 9. Zero-Trust Layer B -> Layer A Handshake using @gbs/central-control-sdk GbsCentralServiceClient
  const schoolClient = new GbsCentralServiceClient({
    controlPlaneBaseUrl: baseUrl,
    systemCode: 'GBS_SCHOOL',
    keyId: appData.initialCredential.keyId,
    signingSecret: appData.initialCredential.rawSecret
  });

  const pingOk = await schoolClient.sendSignedHandshake({ version: '3.2.31', product: 'GBS_SCHOOL' });
  assert.equal(pingOk.httpStatus, 200);
  assert.equal((pingOk.body as { data: { authenticated: boolean; system: { systemCode: string } } }).data.authenticated, true);
  assert.equal((pingOk.body as { data: { system: { systemCode: string } } }).data.system.systemCode, 'GBS_SCHOOL');

  // 10. Nonce replay MUST return 409 SYSTEM_REQUEST_REPLAY_DETECTED
  const fixedNonce = crypto.randomBytes(16).toString('hex');
  const fixedTs = String(Date.now());
  const firstUse = await schoolClient.requestSigned('POST', '/api/v1/systems/handshake/ping', { probe: 1 }, { nonce: fixedNonce, timestamp: fixedTs });
  assert.equal(firstUse.httpStatus, 200);
  const replayUse = await schoolClient.requestSigned('POST', '/api/v1/systems/handshake/ping', { probe: 1 }, { nonce: fixedNonce, timestamp: fixedTs });
  assert.equal(replayUse.httpStatus, 409);
  assert.equal((replayUse.body as { code: string }).code, 'SYSTEM_REQUEST_REPLAY_DETECTED');

  // 11. Tampered signature -> 401 SYSTEM_SIGNATURE_INVALID
  const tampered = await schoolClient.requestSigned(
    'POST',
    '/api/v1/systems/handshake/ping',
    { probe: 2 },
    { signatureOverride: '0'.repeat(64) }
  );
  assert.equal(tampered.httpStatus, 401);
  assert.equal((tampered.body as { code: string }).code, 'SYSTEM_SIGNATURE_INVALID');

  // 12. Expired timestamp (>120s) -> 401 SYSTEM_SIGNATURE_TIMESTAMP_EXPIRED
  const expiredTs = String(Date.now() - 180_000);
  const expiredReq = await schoolClient.requestSigned('POST', '/api/v1/systems/handshake/ping', { probe: 3 }, { timestamp: expiredTs });
  assert.equal(expiredReq.httpStatus, 401);
  assert.equal((expiredReq.body as { code: string }).code, 'SYSTEM_SIGNATURE_TIMESTAMP_EXPIRED');

  // 13. Cross-system credential spoofing (using GBS_SCHOOL key claiming GBS_HOSPITAL) -> 403 SYSTEM_IDENTITY_MISMATCH
  const spoofClient = new GbsCentralServiceClient({
    controlPlaneBaseUrl: baseUrl,
    systemCode: 'GBS_HOSPITAL',
    keyId: appData.initialCredential.keyId,
    signingSecret: appData.initialCredential.rawSecret
  });
  const spoofResp = await spoofClient.sendSignedHandshake({ spoof: true });
  assert.equal(spoofResp.httpStatus, 403);
  assert.equal((spoofResp.body as { code: string }).code, 'SYSTEM_IDENTITY_MISMATCH');

  // 14. System suspension immediately blocks connection (403 SYSTEM_NOT_VERIFIED) and reactivation restores it
  const susp = await reqJson(baseUrl, 'PATCH', `/api/v1/systems/${schoolSys.id}/status`, { status: 'SUSPENDED' }, owner.headers);
  assert.equal(susp.status, 200);
  const blockedWhileSuspended = await schoolClient.sendSignedHandshake({ whileSuspended: true });
  assert.equal(blockedWhileSuspended.httpStatus, 403);
  assert.equal((blockedWhileSuspended.body as { code: string }).code, 'SYSTEM_NOT_VERIFIED');

  const react = await reqJson(baseUrl, 'PATCH', `/api/v1/systems/${schoolSys.id}/status`, { status: 'VERIFIED' }, owner.headers);
  assert.equal(react.status, 200);
  const okAfterReact = await schoolClient.sendSignedHandshake({ afterReactivate: true });
  assert.equal(okAfterReact.httpStatus, 200);

  // 15. Zero-downtime credential rotation & explicit revocation
  const rotResp = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/systems/${schoolSys.id}/credentials/rotate`,
    { revokePreviousImmediately: false },
    owner.headers
  );
  assert.equal(rotResp.status, 201);
  const newCred = (rotResp.body?.data as { credential: { keyId: string; rawSecret: string } }).credential;
  const rotatedClient = new GbsCentralServiceClient({
    controlPlaneBaseUrl: baseUrl,
    systemCode: 'GBS_SCHOOL',
    keyId: newCred.keyId,
    signingSecret: newCred.rawSecret
  });

  assert.equal((await schoolClient.sendSignedHandshake({ phase: 'overlap_old' })).httpStatus, 200);
  assert.equal((await rotatedClient.sendSignedHandshake({ phase: 'overlap_new' })).httpStatus, 200);

  // Revoke old key -> old fails 401, new still 200
  const revKey = await reqJson(
    baseUrl,
    'DELETE',
    `/api/v1/systems/${schoolSys.id}/credentials/${appData.initialCredential.keyId}`,
    undefined,
    owner.headers
  );
  assert.equal(revKey.status, 200);
  assert.equal((await schoolClient.sendSignedHandshake({ phase: 'after_revoke_old' })).httpStatus, 401);
  assert.equal((await rotatedClient.sendSignedHandshake({ phase: 'after_revoke_new' })).httpStatus, 200);

  // Revoke entire system -> atomically revokes remaining active credentials
  const revSys = await reqJson(baseUrl, 'PATCH', `/api/v1/systems/${schoolSys.id}/status`, { status: 'REVOKED' }, owner.headers);
  assert.equal(revSys.status, 200);
  assert.equal((await rotatedClient.sendSignedHandshake({ phase: 'after_system_revoke' })).httpStatus, 401);
});

test('Phase 6B: @gbs/central-control-sdk Ed25519 Signed Command Verifier & Offline License Certificate Verifier', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  const nonceStore = new InMemoryCommandNonceStore();
  const now = Date.now();
  const validPayload = {
    commandId: 'cmd-001',
    systemCode: 'GBS_SCHOOL',
    tenantId: 'tenant-school-001',
    operation: 'LOCK' as const,
    idempotencyKey: 'idem-001',
    nonce: crypto.randomBytes(16).toString('hex'),
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 5 * 60_000).toISOString(),
    actorId: 'dev-owner-001',
    approvalRef: 'apr-001',
    reason: 'Overdue invoice lock',
    parameters: { graceNotice: true }
  };

  const envelope = signCentralCommand(validPayload, privPem, 'cp-ed25519-v1');

  // Valid signed command passes
  const okCmd = await verifySignedCentralCommand(envelope, {
    controlPlanePublicKeyPem: pubPem,
    expectedSystemCode: 'GBS_SCHOOL',
    expectedTenantId: 'tenant-school-001',
    nonceStore,
    nowMs: now + 1000
  });
  assert.equal(okCmd.valid, true);

  // Replay exact same command -> rejected
  const replayCmd = await verifySignedCentralCommand(envelope, {
    controlPlanePublicKeyPem: pubPem,
    expectedSystemCode: 'GBS_SCHOOL',
    expectedTenantId: 'tenant-school-001',
    nonceStore,
    nowMs: now + 2000
  });
  assert.equal(replayCmd.valid, false);
  if (!replayCmd.valid) assert.equal(replayCmd.code, 'COMMAND_REPLAY_DETECTED');

  // Tampered payload -> signature verification fails
  const tamperedEnv: SignedCentralCommandEnvelope = {
    ...envelope,
    payload: { ...envelope.payload, nonce: crypto.randomBytes(16).toString('hex'), reason: 'TAMPERED' }
  };
  const tamperedRes = await verifySignedCentralCommand(tamperedEnv, {
    controlPlanePublicKeyPem: pubPem,
    expectedSystemCode: 'GBS_SCHOOL',
    nonceStore,
    nowMs: now + 1000
  });
  assert.equal(tamperedRes.valid, false);
  if (!tamperedRes.valid) assert.equal(tamperedRes.code, 'INVALID_COMMAND_SIGNATURE');

  // Cross-system mismatch rejected
  const wrongSys = await verifySignedCentralCommand(envelope, {
    controlPlanePublicKeyPem: pubPem,
    expectedSystemCode: 'GBS_HOSPITAL',
    nonceStore,
    nowMs: now + 1000
  });
  assert.equal(wrongSys.valid, false);
  if (!wrongSys.valid) assert.equal(wrongSys.code, 'COMMAND_SYSTEM_MISMATCH');

  // Cross-tenant mismatch rejected
  const wrongTenant = await verifySignedCentralCommand(envelope, {
    controlPlanePublicKeyPem: pubPem,
    expectedSystemCode: 'GBS_SCHOOL',
    expectedTenantId: 'tenant-school-999',
    nonceStore,
    nowMs: now + 1000
  });
  assert.equal(wrongTenant.valid, false);
  if (!wrongTenant.valid) assert.equal(wrongTenant.code, 'COMMAND_TENANT_MISMATCH');

  // Expired command rejected
  const expiredRes = await verifySignedCentralCommand(envelope, {
    controlPlanePublicKeyPem: pubPem,
    expectedSystemCode: 'GBS_SCHOOL',
    nonceStore,
    nowMs: now + 10 * 60_000
  });
  assert.equal(expiredRes.valid, false);
  if (!expiredRes.valid) assert.equal(expiredRes.code, 'COMMAND_EXPIRED');

  // Arbitrary SQL / disallowed operation rejected immediately
  const sqlInjectionEnvelope = {
    ...envelope,
    payload: { ...envelope.payload, operation: 'EXECUTE_RAW_SQL' }
  } as unknown as SignedCentralCommandEnvelope;
  const sqlRes = await verifySignedCentralCommand(sqlInjectionEnvelope, {
    controlPlanePublicKeyPem: pubPem,
    expectedSystemCode: 'GBS_SCHOOL',
    nonceStore,
    nowMs: now + 1000
  });
  assert.equal(sqlRes.valid, false);
  if (!sqlRes.valid) assert.equal(sqlRes.code, 'DISALLOWED_COMMAND_OPERATION');

  // Offline Ed25519 License Certificate Verification
  const dayMs = 24 * 60 * 60 * 1000;
  const licenseEnv = signGbsLicenseCertificate(
    {
      licenseId: 'lic-school-001',
      licenseSerial: 'GBS-LIC-2026-0001',
      systemCode: 'GBS_SCHOOL',
      tenantId: 'tenant-school-001',
      tenantLegalName: 'Accra Royal Academy',
      tierCode: 'SHS_STANDARD',
      currency: 'GHS',
      maxStudents: 1500,
      modulesEnabled: ['ACADEMICS', 'FINANCE', 'EXAMS', 'CLINIC'],
      status: 'ACTIVE',
      issuedAt: new Date(now).toISOString(),
      validFrom: new Date(now - dayMs).toISOString(),
      expiresAt: new Date(now + 30 * dayMs).toISOString(),
      graceEndsAt: new Date(now + 37 * dayMs).toISOString()
    },
    privPem,
    'lic-ed25519-v1'
  );

  // Active valid offline license
  const licOk = verifySignedGbsLicense(licenseEnv, {
    controlPlanePublicKeyPem: pubPem,
    expectedSystemCode: 'GBS_SCHOOL',
    expectedTenantId: 'tenant-school-001',
    nowMs: now
  });
  assert.equal(licOk.valid, true);
  if (licOk.valid) {
    assert.equal(licOk.inGracePeriod, false);
    assert.equal(licOk.daysRemaining, 30);
  }

  // Tampered student limit rejected
  const licTampered = verifySignedGbsLicense(
    { ...licenseEnv, payload: { ...licenseEnv.payload, maxStudents: 999999 } },
    { controlPlanePublicKeyPem: pubPem, expectedSystemCode: 'GBS_SCHOOL', expectedTenantId: 'tenant-school-001', nowMs: now }
  );
  assert.equal(licTampered.valid, false);
  if (!licTampered.valid) assert.equal(licTampered.code, 'LICENSE_SIGNATURE_INVALID');

  // Cross-product / cross-tenant license rejected
  const licWrongSys = verifySignedGbsLicense(licenseEnv, {
    controlPlanePublicKeyPem: pubPem,
    expectedSystemCode: 'GBS_HOSPITAL',
    expectedTenantId: 'tenant-school-001',
    nowMs: now
  });
  assert.equal(licWrongSys.valid, false);
  if (!licWrongSys.valid) assert.equal(licWrongSys.code, 'LICENSE_SYSTEM_MISMATCH');

  const licWrongTenant = verifySignedGbsLicense(licenseEnv, {
    controlPlanePublicKeyPem: pubPem,
    expectedSystemCode: 'GBS_SCHOOL',
    expectedTenantId: 'tenant-school-other',
    nowMs: now
  });
  assert.equal(licWrongTenant.valid, false);
  if (!licWrongTenant.valid) assert.equal(licWrongTenant.code, 'LICENSE_TENANT_MISMATCH');

  // Local revocation list blocks offline immediately
  const licRevoked = verifySignedGbsLicense(licenseEnv, {
    controlPlanePublicKeyPem: pubPem,
    expectedSystemCode: 'GBS_SCHOOL',
    expectedTenantId: 'tenant-school-001',
    revokedLicenseIds: new Set(['lic-school-001']),
    nowMs: now
  });
  assert.equal(licRevoked.valid, false);
  if (!licRevoked.valid) assert.equal(licRevoked.code, 'LICENSE_REVOKED_LOCALLY');

  // Grace period supported offline
  const licGrace = verifySignedGbsLicense(licenseEnv, {
    controlPlanePublicKeyPem: pubPem,
    expectedSystemCode: 'GBS_SCHOOL',
    expectedTenantId: 'tenant-school-001',
    nowMs: now + 33 * dayMs
  });
  assert.equal(licGrace.valid, true);
  if (licGrace.valid) assert.equal(licGrace.inGracePeriod, true);

  // Expired past grace period rejected
  const licExpired = verifySignedGbsLicense(licenseEnv, {
    controlPlanePublicKeyPem: pubPem,
    expectedSystemCode: 'GBS_SCHOOL',
    expectedTenantId: 'tenant-school-001',
    nowMs: now + 40 * dayMs
  });
  assert.equal(licExpired.valid, false);
  if (!licExpired.valid) assert.equal(licExpired.code, 'LICENSE_EXPIRED');
});

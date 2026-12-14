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
import { resetSocRuleSeedFlagForTest } from '../src/modules/soc/soc.service';
import { GbsCentralServiceClient } from '../../sdk/dist/index';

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
  resetSocRuleSeedFlagForTest();
  await prisma.emergencyLockdown.deleteMany();
  await prisma.securityIpBlock.deleteMany();
  await prisma.securityIncident.deleteMany();
  await prisma.securityRiskRule.deleteMany();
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
  assert.equal(s1.status, 200, `Login step1 failed for ${email}: ${JSON.stringify(s1.body)}`);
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

async function provisionDev(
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

async function registerAndVerifyProduct(
  ownerHeaders: Record<string, string>,
  systemCode: string,
  displayName: string,
  productCategory: string
) {
  const slug = systemCode.toLowerCase().replace(/_/g, '-');
  const reg = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/systems',
    {
      systemCode,
      displayName,
      productCategory,
      serviceIdentity: `${slug}-soc-svc`,
      apiBaseUrl: `https://${slug}.gbs-system.example`,
      apiVersion: 'v1',
      healthEndpoint: `https://${slug}.gbs-system.example/api/v1/health`,
      commandEndpoint: `https://${slug}.gbs-system.example/api/v1/central-adapter/commands`,
      tenantMappingSchema: { tenantIdField: 'id', codeField: 'code' },
      supportedCommands: ['LOCK', 'UNLOCK', 'SUSPEND', 'REACTIVATE'],
      capabilities: {
        healthChecks: true,
        securityReporting: true,
        auditIntegration: true,
        licenseIntegration: true,
        pricingIntegration: true
      }
    },
    ownerHeaders
  );
  assert.equal(reg.status, 201);
  const sysId = String((reg.body?.data as { system: { id: string } }).system.id);
  assert.equal((await reqJson(baseUrl, 'POST', `/api/v1/systems/${sysId}/verify`, { securityReviewNotes: `Verified SOC telemetry integration for ${systemCode}.` }, ownerHeaders)).status, 200);
  const appResp = await reqJson(baseUrl, 'POST', `/api/v1/systems/${sysId}/approve`, {}, ownerHeaders);
  assert.equal(appResp.status, 200);
  const cred = (appResp.body?.data as { initialCredential: { keyId: string; rawSecret: string } }).initialCredential;
  return { systemId: sysId, credential: cred };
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

test('Phase 9: SOC Early 2-Attempt Alerts, Risk Scoring, Covert Capture Block, Correlation, Containment & Emergency Lockdown', async () => {
  const env = getEnv();
  const ownerPass = 'Owner#Phase9Strong2026!';
  const targetPass = 'TargetDev#Phase9Strong2026!';

  const boot = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'owner.p9@gbs.example', fullName: 'Phase9 Owner', password: ownerPass },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner = await loginFullControl('owner.p9@gbs.example', ownerPass);
  const secAdmin = await provisionDev(owner.headers, 'sec.p9@gbs.example', 'Phase9 SecAdmin', 'SECURITY_ADMIN', 'SecAdmin#Phase9Strong2026!');
  const sysAdmin = await provisionDev(owner.headers, 'sys.p9@gbs.example', 'Phase9 SysAdmin', 'SYSTEM_ADMIN', 'SysAdmin#Phase9Strong2026!');
  const auditor = await provisionDev(owner.headers, 'aud.p9@gbs.example', 'Phase9 Auditor', 'AUDITOR', 'Auditor#Phase9Strong2026!');
  const targetDev = await provisionDev(owner.headers, 'target.p9@gbs.example', 'Target Admin', 'BILLING_ADMIN', targetPass);

  // Register & verify GBS_SCHOOL and GBS_HOSPITAL + onboard one school tenant
  const schoolSys = await registerAndVerifyProduct(owner.headers, 'GBS_SCHOOL', 'GBS School System', 'EDUCATION');
  const hospitalSys = await registerAndVerifyProduct(owner.headers, 'GBS_HOSPITAL', 'GBS Hospital System', 'HEALTHCARE');

  const applySchool = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
    systemCode: 'GBS_SCHOOL',
    tenantCode: 'TEMA-ACADEMY-01',
    officialName: 'Tema Coastal Academy',
    organizationType: 'JHS',
    countryCode: 'GH',
    region: 'Greater Accra',
    city: 'Tema',
    registeredAddress: '14 Harbour View Ave, Tema',
    locationConsentGranted: false,
    currencyCode: 'GHS',
    languageCode: 'en',
    adminName: 'Mrs. Efua Mensah',
    adminEmail: 'head@temaacademy.edu.gh',
    adminPhone: '+233244777888',
    documentRefs: [
      {
        documentType: 'REG_CERT',
        fileName: 'tema_cert.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 100000,
        sha256Checksum: 'd'.repeat(64),
        storageRef: 'vault://docs/tema_cert.pdf'
      }
    ]
  });
  assert.equal(applySchool.status, 201);
  const schoolTenantId = String((applySchool.body?.data as { tenantId: string }).tenantId);

  // 1. RBAC Matrix Checks for SOC Endpoints
  assert.equal((await reqJson(baseUrl, 'GET', '/api/v1/soc/incidents', undefined, sysAdmin.headers)).status, 403);
  assert.equal((await reqJson(baseUrl, 'GET', '/api/v1/soc/incidents', undefined, targetDev.headers)).status, 403); // BILLING_ADMIN
  assert.equal((await reqJson(baseUrl, 'GET', '/api/v1/soc/incidents', undefined, auditor.headers)).status, 200);
  assert.equal((await reqJson(baseUrl, 'GET', '/api/v1/soc/rules', undefined, auditor.headers)).status, 200);
  assert.equal(
    (await reqJson(baseUrl, 'PATCH', '/api/v1/soc/rules/FAILED_LOGIN_2X', { baseRiskPoints: 50 }, auditor.headers)).status,
    403
  );

  // 2. Real-time 2-Attempt Early Security Alert on Control Plane Developer Login
  // Attempt 1: LOW auth event only, NO FAILED_LOGIN_2X SOC incident yet!
  const fail1 = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', {
    email: 'target.p9@gbs.example',
    password: 'WrongPassword#111'
  });
  assert.equal(fail1.status, 401);
  const after1Count = await prisma.securityIncident.count({
    where: { protectedAccountRef: 'target.p9@gbs.example', eventType: 'FAILED_LOGIN_2X' }
  });
  assert.equal(after1Count, 0, 'Single failed attempt should NOT prematurely trigger FAILED_LOGIN_2X.');

  // Attempt 2: IMMEDIATELY generates real SOC SecurityIncident (informational, NOT assuming criminal intent)
  const fail2 = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', {
    email: 'target.p9@gbs.example',
    password: 'WrongPassword#222'
  });
  assert.equal(fail2.status, 401);

  const notifResp = await reqJson(baseUrl, 'GET', '/api/v1/soc/notifications', undefined, secAdmin.headers);
  assert.equal(notifResp.status, 200);
  const alerts = (notifResp.body?.data as {
    unacknowledgedCount: number;
    alerts: Array<{
      id: string;
      incidentCode: string;
      eventType: string;
      protectedAccountRef: string;
      securityAction: string;
      detectionReason: string;
      riskScore: number;
    }>;
  }).alerts;
  const earlyAlert = alerts.find((a) => a.protectedAccountRef === 'target.p9@gbs.example' && a.eventType === 'FAILED_LOGIN_2X');
  assert.ok(earlyAlert, '2nd failed attempt MUST trigger SOC monitoring notification in real time.');
  assert.equal(earlyAlert.securityAction, 'EARLY_MONITORING_NOTIFICATION');
  assert.ok(earlyAlert.detectionReason.includes('does not assume criminal intent'));

  // 3. Configurable Risk Scoring Rule Modification
  const ruleUpdate = await reqJson(
    baseUrl,
    'PATCH',
    '/api/v1/soc/rules/FAILED_LOGIN_2X',
    { baseRiskPoints: 62, severity: 'HIGH' },
    secAdmin.headers
  );
  assert.equal(ruleUpdate.status, 200);

  // 4. Signed Layer B -> Layer A SDK Telemetry Ingestion, Zero Covert Surveillance Guard & Cross-System Isolation
  const schoolSdk = new GbsCentralServiceClient({
    controlPlaneBaseUrl: baseUrl,
    systemCode: 'GBS_SCHOOL',
    keyId: schoolSys.credential.keyId,
    signingSecret: schoolSys.credential.rawSecret
  });
  const hospitalSdk = new GbsCentralServiceClient({
    controlPlaneBaseUrl: baseUrl,
    systemCode: 'GBS_HOSPITAL',
    keyId: hospitalSys.credential.keyId,
    signingSecret: hospitalSys.credential.rawSecret
  });

  // 4a. Covert camera/microphone/intruder image payloads MUST be blocked at API (400) AND DB CHECK constraint (23514)!
  const covertAttempt = await schoolSdk.reportSecurityEvent({
    eventType: 'FAILED_LOGIN_2X',
    tenantId: schoolTenantId,
    protectedAccountRef: 'staff@temaacademy.edu.gh',
    sourceIp: '198.51.100.10',
    summary: 'Tried sending stealth webcam capture',
    metadata: { covertWebcamCapture: 'data:image/jpeg;base64,/9j/4AAQ' }
  });
  assert.equal(covertAttempt.httpStatus, 400);
  assert.equal((covertAttempt.body as { code: string }).code, 'COVERT_SURVEILLANCE_PROHIBITED');

  let dbCovertBlocked = false;
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "security_incidents" ("id","incidentCode","protectedAccountRef","eventType","ipAddress","detectionReason","securityAction","metadataJson","updatedAt")
       VALUES ($1::uuid,'INC-COVERT-RAW','user@x.org','FAILED_LOGIN_2X','1.2.3.4','raw sql covert test','ALERT_ONLY','{"covertWebcamCapture":"abc"}'::jsonb,NOW())`,
      crypto.randomUUID()
    );
  } catch (err) {
    if (String(err).includes('23514') || String(err).includes('security_incidents_no_covert_capture_chk')) {
      dbCovertBlocked = true;
    }
  }
  assert.equal(dbCovertBlocked, true, 'PostgreSQL CHECK constraint must block covert surveillance blobs at DB level.');

  // 4b. Cross-product tenant spoofing (GBS_HOSPITAL reporting incident referencing GBS_SCHOOL tenantId) -> 403
  const spoofTenant = await hospitalSdk.reportSecurityEvent({
    eventType: 'CROSS_TENANT_ATTEMPT',
    tenantId: schoolTenantId,
    protectedAccountRef: 'intruder@hospital.example',
    sourceIp: '198.51.100.20',
    summary: 'Cross-product tenant spoofing probe'
  });
  assert.equal(spoofTenant.httpStatus, 403);
  assert.equal((spoofTenant.body as { code: string }).code, 'CROSS_SYSTEM_TENANT_FORBIDDEN');

  // 4c. Dynamic Rule Pickup + Impossible Travel Detection (Accra -> Tokyo within seconds!)
  const loc1 = await schoolSdk.reportSecurityEvent({
    eventType: 'FAILED_LOGIN_2X',
    tenantId: schoolTenantId,
    protectedAccountRef: 'bursar@temaacademy.edu.gh',
    sourceIp: '41.215.170.20',
    deviceSummary: 'Chrome 132 / Windows 11',
    approxNetworkLocation: { countryCode: 'GH', city: 'Accra', lat: 5.6037, lon: -0.1870 },
    summary: '2 failed logins on bursar portal from Accra network.'
  });
  assert.equal(loc1.httpStatus, 201);
  const inc1 = (loc1.body as { data: { incident: { riskScore: number; severity: string } } }).data.incident;
  assert.equal(inc1.riskScore, 62, 'Updated FAILED_LOGIN_2X rule score (62) should apply immediately.');
  assert.equal(inc1.severity, 'HIGH');

  const loc2Tokyo = await schoolSdk.reportSecurityEvent({
    eventType: 'UNUSUAL_DEVICE',
    tenantId: schoolTenantId,
    protectedAccountRef: 'bursar@temaacademy.edu.gh',
    sourceIp: '133.242.10.5',
    deviceSummary: 'Unknown Headless Chromium',
    approxNetworkLocation: { countryCode: 'JP', city: 'Tokyo', lat: 35.6762, lon: 139.6503 },
    summary: 'Login from Tokyo immediately after Accra.'
  });
  assert.equal(loc2Tokyo.httpStatus, 201);
  const incTravel = (loc2Tokyo.body as { data: { incident: { eventType: string; severity: string; riskScore: number; securityAction: string; approxNetworkLocation: string } } }).data.incident;
  assert.equal(incTravel.eventType, 'IMPOSSIBLE_TRAVEL');
  assert.equal(incTravel.severity, 'CRITICAL');
  assert.equal(incTravel.riskScore, 90);
  assert.equal(incTravel.securityAction, 'REVOKE_SESSION');
  assert.ok(incTravel.approxNetworkLocation.includes('network-derived approximate'));

  // 4d. Password Spray Correlation + Automated TEMP_BLOCK_IP across 4 distinct accounts from single IP
  const sprayIp = '203.0.113.88';
  for (let i = 1; i <= 4; i++) {
    const sprayRes = await schoolSdk.reportSecurityEvent({
      eventType: 'FAILED_LOGIN_2X',
      tenantId: schoolTenantId,
      protectedAccountRef: `student${i}@temaacademy.edu.gh`,
      sourceIp: sprayIp,
      deviceSummary: 'Python-Requests Spray Script',
      summary: `Failed attempt targeting account #${i}`
    });
    assert.equal(sprayRes.httpStatus, 201);
    if (i === 4) {
      assert.ok((sprayRes.body as { data: { correlatedSprayIncidentId: string | null } }).data.correlatedSprayIncidentId);
    }
  }

  // Confirm 203.0.113.88 now appears in active IP blocks cleanly!
  const ipBlocksResp = await reqJson(baseUrl, 'GET', '/api/v1/soc/ip-blocks', undefined, secAdmin.headers);
  assert.equal(ipBlocksResp.status, 200);
  const sprayBlock = (ipBlocksResp.body?.data as { blocks: Array<{ id: string; ipAddress: string }> }).blocks.find(
    (b) => b.ipAddress === sprayIp
  );
  assert.ok(sprayBlock, 'Correlated PASSWORD_SPRAY rule should automatically block attacker IP.');

  // 5. SOC Incident Investigation & Containment (Session Revocation kills targetDev's live token!)
  assert.equal((await reqJson(baseUrl, 'GET', '/api/v1/governance/rbac-matrix', undefined, targetDev.headers)).status, 200);

  const containRes = await reqJson(
    baseUrl,
    'PATCH',
    `/api/v1/soc/incidents/${earlyAlert.id}/investigate`,
    {
      investigationStatus: 'CONTAINED',
      resolutionNotes: 'Revoking active sessions for safety review and notifying target admin.',
      containmentAction: 'REVOKE_DEVELOPER_SESSIONS'
    },
    secAdmin.headers
  );
  assert.equal(containRes.status, 200);
  assert.equal((containRes.body?.data as { incident: { investigationStatus: string } }).incident.investigationStatus, 'CONTAINED');

  // Target developer's previously active session is immediately rejected (401 SESSION_REVOKED_OR_EXPIRED)
  const postContainmentAccess = await reqJson(baseUrl, 'GET', '/api/v1/governance/rbac-matrix', undefined, targetDev.headers);
  assert.equal(postContainmentAccess.status, 401);
  assert.equal(postContainmentAccess.body?.code, 'SESSION_REVOKED_OR_EXPIRED');

  // Revoke automated IP block
  const unblockResp = await reqJson(baseUrl, 'POST', `/api/v1/soc/ip-blocks/${sprayBlock.id}/revoke`, {}, secAdmin.headers);
  assert.equal(unblockResp.status, 200);

  // 6. Dual-Approved Emergency Lockdown Enforcement & Recovery
  const noAprLock = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/soc/lockdowns',
    { scope: 'CONTROL_PLANE', reason: 'Missing approval emergency test.', approvalRequestId: crypto.randomUUID() },
    secAdmin.headers
  );
  assert.equal(noAprLock.status, 404);

  const lockPayload = { scope: 'CONTROL_PLANE', reason: 'Active credential-stuffing emergency containment test.' };
  const reqLockApr = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/governance/approvals',
    {
      actionType: 'EMERGENCY_LOCKDOWN',
      targetEntityType: 'CONTROL_PLANE',
      targetEntityId: 'GLOBAL_CONTROL_PLANE',
      payload: lockPayload,
      justification: 'SOC Lead requesting global lockdown under dual-control.'
    },
    secAdmin.headers
  );
  assert.equal(reqLockApr.status, 201);
  const aprId = String((reqLockApr.body?.data as { approval: { id: string } }).approval.id);
  assert.equal(
    (await reqJson(baseUrl, 'POST', `/api/v1/governance/approvals/${aprId}/decide`, { decision: 'APPROVED', decisionNotes: 'Owner concurs with lockdown drill.' }, owner.headers)).status,
    200
  );

  const activateLock = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/soc/lockdowns',
    { ...lockPayload, approvalRequestId: aprId },
    secAdmin.headers
  );
  assert.equal(activateLock.status, 201);
  const lockdownId = String((activateLock.body?.data as { lockdown: { id: string } }).lockdown.id);

  // While lockdown is active, mutating operational endpoints MUST return 503 EMERGENCY_LOCKDOWN_ACTIVE!
  const blockedApply = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {});
  assert.equal(blockedApply.status, 503);
  assert.equal(blockedApply.body?.code, 'EMERGENCY_LOCKDOWN_ACTIVE');

  // SOC responders lift the emergency lockdown cleanly
  const liftRes = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/soc/lockdowns/${lockdownId}/lift`,
    { liftedReason: 'Containment drill verified and threat mitigated.' },
    secAdmin.headers
  );
  assert.equal(liftRes.status, 200);
  assert.equal((liftRes.body?.data as { lockdown: { status: string } }).lockdown.status, 'LIFTED');

  // Normal validation (not 503) immediately restored after lockdown lift
  const afterLift = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {});
  assert.equal(afterLift.status, 422);
});

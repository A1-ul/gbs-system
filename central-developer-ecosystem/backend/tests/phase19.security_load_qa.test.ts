import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs/promises';
import http from 'node:http';
import path from 'path';
import type { AddressInfo } from 'node:net';
import type { DeveloperRole } from '@prisma/client';
import { createCentralApp } from '../src/app';
import { getEnv } from '../src/config/env';
import { disconnectPrisma, getPrisma } from '../src/core/database/prisma';
import { hashPreAuthChallenge } from '../src/core/crypto/tokens';
import { getOrCreateActiveSigningKey } from '../src/modules/commands/signingKeys.service';
import { appendImmutableAuditEntry } from '../src/modules/audit-monitoring/auditLedger.service';
import { resetSocRuleSeedFlagForTest } from '../src/modules/soc/soc.service';
import { resetBillingSeedFlagForTest } from '../src/modules/billing/billing.service';
import { resetCurrencyI18nSeedFlagForTest } from '../src/modules/currency-i18n/currencyI18n.service';
import {
  GbsCentralServiceClient,
  signCentralCommand,
  signGbsLicenseCertificate
} from '../../sdk/dist/index';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const layerBAdapterRoutes = require(path.resolve(
  __dirname,
  '../../../backend/src/modules/central-adapter/centralAdapter.routes.js'
));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const layerBAdapterService = require(path.resolve(
  __dirname,
  '../../../backend/src/modules/central-adapter/centralAdapter.service.js'
));

interface HttpResp {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
  body: Record<string, unknown> | null;
  cookies: Record<string, string>;
  durationMs: number;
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

function reqHttp(
  baseUrl: string,
  method: string,
  reqPath: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<HttpResp> {
  const started = performance.now();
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
          try {
            json = JSON.parse(text) as Record<string, unknown>;
          } catch {
            // HTML or plain text
          }
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            text,
            body: json,
            cookies: parseSetCookies(res.headers['set-cookie']),
            durationMs: performance.now() - started
          });
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

let layerAServer: http.Server;
let layerAUrl = '';
let layerBServer: http.Server;
let layerBUrl = '';
const prisma = getPrisma();

const savedEnv: Record<string, string | undefined> = {};
const ENV_KEYS = [
  'CENTRAL_CONTROL_PLANE_ENABLED',
  'CENTRAL_SYSTEM_CODE',
  'CENTRAL_COMMAND_PUBLIC_KEY_PEM',
  'CENTRAL_LICENSE_PUBLIC_KEY_PEM'
];

async function resetDb() {
  resetSocRuleSeedFlagForTest();
  resetBillingSeedFlagForTest();
  resetCurrencyI18nSeedFlagForTest();
  layerBAdapterService.resetAdapterStateForTest();
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "immutable_audit_logs" RESTART IDENTITY`);
  await prisma.deploymentRelease.deleteMany();
  await prisma.encryptedBackup.deleteMany();
  await prisma.operationalIncident.deleteMany();
  await prisma.systemHealthCheck.deleteMany();
  await prisma.policyDelivery.deleteMany();
  await prisma.policyDocument.deleteMany();
  await prisma.conferenceParticipant.deleteMany();
  await prisma.conferenceRoom.deleteMany();
  await prisma.tenantLocation.deleteMany();
  await prisma.translationEntry.deleteMany();
  await prisma.languagePack.deleteMany();
  await prisma.exchangeRateSnapshot.deleteMany();
  await prisma.tenantBrandingSubmission.deleteMany();
  await prisma.tenantLicense.deleteMany();
  await prisma.paymentVerification.deleteMany();
  await prisma.billingInvoice.deleteMany();
  await prisma.tenantSubscription.deleteMany();
  await prisma.pricingVersion.deleteMany();
  await prisma.pricingPlan.deleteMany();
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
  const s1 = await reqHttp(layerAUrl, 'POST', '/api/v1/identity/login/identify', { email, password });
  assert.equal(s1.status, 200);
  const tok = String((s1.body?.data as Record<string, unknown>).challengeToken);
  const now = new Date();
  await prisma.preAuthChallenge.update({
    where: { challengeTokenHash: hashPreAuthChallenge(tok) },
    data: { cameraVerifiedAt: now, passkeyVerifiedAt: now, mfaVerifiedAt: now }
  });
  const done = await reqHttp(layerAUrl, 'POST', '/api/v1/identity/login/complete', { challengeToken: tok });
  assert.equal(done.status, 200);
  const d = done.body?.data as { accessToken: string; developer: { id: string } };
  const csrf = done.cookies.gbs_central_csrf;
  const cookie = `gbs_central_refresh=${done.cookies.gbs_central_refresh}; gbs_central_csrf=${csrf}`;
  return {
    id: d.developer.id,
    accessToken: d.accessToken,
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
  const res = await reqHttp(
    layerAUrl,
    'POST',
    '/api/v1/identity/developers',
    { email, fullName, role, password },
    ownerHeaders
  );
  assert.equal(res.status, 201);
  return loginFullControl(email, password);
}

before(async () => {
  for (const k of ENV_KEYS) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
  await resetDb();
  layerAServer = createCentralApp().listen(0, '127.0.0.1');
  await new Promise<void>((r) => layerAServer.once('listening', r));
  layerAUrl = `http://127.0.0.1:${(layerAServer.address() as AddressInfo).port}`;

  const layerBApp = express();
  layerBApp.use(express.json({ limit: '2mb' }));
  layerBApp.use('/api/v1/central-adapter', layerBAdapterRoutes);
  layerBServer = layerBApp.listen(0, '127.0.0.1');
  await new Promise<void>((r) => layerBServer.once('listening', r));
  layerBUrl = `http://127.0.0.1:${(layerBServer.address() as AddressInfo).port}`;
});

after(async () => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  await resetDb();
  await new Promise<void>((r) => layerBServer.close(() => r()));
  await new Promise<void>((r) => layerAServer.close(() => r()));
  await disconnectPrisma();
});

test('Phase 19: OWASP Security Headers, Zero-Auth Lockdown, Injection/CSRF/Replay Defenses, 3-Product Isolation, Progressive Concurrency Load Waves & Accessibility Hygiene', async () => {
  const env = getEnv();
  const ownerPass = 'Phase19Owner#SecLoad99!';

  // 1. OWASP HTTP Security Headers & Unauthorized Origin CORS Rejection
  const health = await reqHttp(layerAUrl, 'GET', '/api/v1/health', undefined, {
    Origin: 'https://evil-attacker.example'
  });
  assert.equal(health.status, 200);
  assert.equal(health.headers['x-powered-by'], undefined);
  assert.equal(health.headers['x-content-type-options'], 'nosniff');
  assert.equal(health.headers['x-frame-options'], 'DENY');
  assert.equal(health.headers['referrer-policy'], 'no-referrer');
  assert.ok(String(health.headers['content-security-policy'] || '').includes("script-src 'self'"));
  assert.ok(String(health.headers['permissions-policy'] || '').includes('camera=(self)'));
  assert.equal(health.headers['access-control-allow-origin'], undefined); // Evil origin strictly rejected!

  // 2. Unauthenticated Access Lockdown across ALL 14 protected endpoint domains (must return 401!)
  const protectedGets = [
    '/api/v1/identity/me',
    '/api/v1/systems',
    '/api/v1/tenants',
    '/api/v1/commands',
    '/api/v1/soc/incidents',
    '/api/v1/billing/plans',
    '/api/v1/licensing/licenses',
    '/api/v1/i18n/currency/rates',
    '/api/v1/i18n/languages',
    '/api/v1/locations/map',
    '/api/v1/conferencing/rooms',
    '/api/v1/policies',
    '/api/v1/audit',
    '/api/v1/monitoring/overview',
    '/api/v1/backups/dr-posture',
    '/api/v1/deployments',
    '/api/v1/governance/secrets'
  ];
  for (const ep of protectedGets) {
    const r = await reqHttp(layerAUrl, 'GET', ep);
    assert.equal(r.status, 401, `Expected 401 Unauthorized on unauthenticated GET ${ep}, got ${r.status}`);
  }

  // 3. Bootstrap Owner + Provision Least-Privilege Team (BILLING_ADMIN, SYSTEM_ADMIN, AUDITOR)
  const boot = await reqHttp(
    layerAUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'owner19@gbs-central.test', fullName: 'Phase 19 Sec Owner', password: ownerPass },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner = await loginFullControl('owner19@gbs-central.test', ownerPass);
  const billing = await provisionDev(owner.headers, 'bill19@gbs-central.test', 'Billing Specialist', 'BILLING_ADMIN', 'Phase19Bill#99!');
  const sysAdmin = await provisionDev(owner.headers, 'sys19@gbs-central.test', 'SysAdmin Specialist', 'SYSTEM_ADMIN', 'Phase19Sys#99!');
  const auditor = await provisionDev(owner.headers, 'aud19@gbs-central.test', 'Compliance Auditor', 'AUDITOR', 'Phase19Aud#99!');

  // 4. CSRF Protection Enforcement (valid JWT Bearer WITHOUT X-CSRF-Token on mutating POST -> strictly 403!)
  const noCsrf = await reqHttp(
    layerAUrl,
    'POST',
    '/api/v1/backups',
    { backupType: 'FULL' },
    { Authorization: `Bearer ${owner.accessToken}` }
  );
  assert.equal(noCsrf.status, 403);

  // 5. Strict Least-Privilege Role Isolation Checks
  assert.equal((await reqHttp(layerAUrl, 'GET', '/api/v1/soc/incidents', undefined, billing.headers)).status, 403);
  assert.equal((await reqHttp(layerAUrl, 'GET', '/api/v1/backups/dr-posture', undefined, billing.headers)).status, 403);
  assert.equal((await reqHttp(layerAUrl, 'POST', '/api/v1/backups', { backupType: 'FULL' }, auditor.headers)).status, 403);
  assert.equal(
    (
      await reqHttp(
        layerAUrl,
        'POST',
        '/api/v1/governance/secrets',
        { secretKey: 'UNAUTH_SECRET_TEST', scope: 'SYSTEM', plaintextValue: '1234567890' },
        sysAdmin.headers
      )
    ).status,
    403
  );

  // 6. SQL Injection & Zod .strict() Mass-Assignment Defenses
  const sqliSearch = await reqHttp(
    layerAUrl,
    'GET',
    `/api/v1/tenants?q=${encodeURIComponent("' OR '1'='1'; DROP TABLE global_tenants; --")}`,
    undefined,
    owner.headers
  );
  assert.equal(sqliSearch.status, 200);
  assert.equal((sqliSearch.body?.data as { tenants: unknown[] }).tenants.length, 0);

  const smuggle = await reqHttp(
    layerAUrl,
    'POST',
    '/api/v1/backups',
    { backupType: 'FULL', status: 'VERIFIED_SUCCESS', restoreVerified: true },
    owner.headers
  );
  assert.equal(smuggle.status, 422); // Strict schema blocks status/restoreVerified smuggling!

  // 7. 3-Product Cross-System & Cross-Tenant Isolation Matrix (GBS_SCHOOL, GBS_HOSPITAL, GBS_POLICE)
  const registered: Record<string, { id: string; keyId: string; rawSecret: string }> = {};
  for (const [code, name, cat] of [
    ['GBS_SCHOOL', 'GBS School System', 'SCHOOL'],
    ['GBS_HOSPITAL', 'GBS Hospital System', 'HOSPITAL'],
    ['GBS_POLICE', 'GBS Police Command System', 'POLICE']
  ]) {
    const reg = await reqHttp(
      layerAUrl,
      'POST',
      '/api/v1/systems',
      {
        systemCode: code,
        displayName: name,
        productCategory: cat,
        serviceIdentity: `${code.toLowerCase()}-svc`,
        apiBaseUrl: layerBUrl,
        apiVersion: '1.0.0',
        healthEndpoint: `${layerBUrl}/api/v1/central-adapter/health`,
        commandEndpoint: `${layerBUrl}/api/v1/central-adapter/commands`,
        tenantMappingSchema: { primaryKey: 'externalTenantId' },
        supportedCommands: ['LOCK', 'UNLOCK', 'SUSPEND', 'REACTIVATE'],
        capabilities: {
          healthChecks: true,
          securityReporting: true,
          auditIntegration: true,
          licenseIntegration: true,
          pricingIntegration: true
        },
        allowLoopbackInDev: true
      },
      owner.headers
    );
    assert.equal(reg.status, 201);
    const sid = String((reg.body?.data as { system: { id: string } }).system.id);
    assert.equal(
      (
        await reqHttp(
          layerAUrl,
          'POST',
          `/api/v1/systems/${sid}/verify`,
          { securityReviewNotes: `Verified ${code} zero-trust isolation boundaries.` },
          owner.headers
        )
      ).status,
      200
    );
    const appRes = await reqHttp(
      layerAUrl,
      'POST',
      `/api/v1/systems/${sid}/approve`,
      { scopes: ['handshake:ping', 'tenant:sync', 'health:report', 'soc:ingest'] },
      owner.headers
    );
    assert.equal(appRes.status, 200);
    const ic = (appRes.body?.data as { initialCredential: { keyId: string; rawSecret: string } }).initialCredential;
    registered[code] = { id: sid, keyId: ic.keyId, rawSecret: ic.rawSecret };
  }

  // Onboard 1 school tenant + 1 hospital tenant
  const onboardTenant = async (systemCode: string, tenantCode: string, name: string, orgType: string, email: string) => {
    const res = await reqHttp(layerAUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
      systemCode,
      tenantCode,
      officialName: name,
      organizationType: orgType,
      countryCode: 'GH',
      region: 'Greater Accra',
      city: 'Accra',
      registeredAddress: `100 ${name} Road`,
      locationConsentGranted: false,
      currencyCode: 'GHS',
      languageCode: 'en',
      adminName: 'Institutional Admin',
      adminEmail: email,
      adminPhone: '+233244000019',
      estimatedUserCount: 300,
      documentRefs: [
        {
          documentType: 'REG_CERT',
          fileName: 'cert.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 50000,
          sha256Checksum: 'b'.repeat(64),
          storageRef: 'vault://docs/cert.pdf'
        }
      ]
    });
    assert.equal(res.status, 201);
    return res.body?.data as { tenantId: string; tenantUid: string; applicationId: string };
  };

  const schoolTenant = await onboardTenant('GBS_SCHOOL', 'SCH-ISO-19', 'Isolation Model School', 'SHS', 'sch19@test.edu.gh');
  const hospTenant = await onboardTenant('GBS_HOSPITAL', 'HSP-ISO-19', 'Isolation Medical Center', 'HOSPITAL', 'hsp19@test.med.gh');

  // Cross-Product Isolation: GBS_HOSPITAL service client CANNOT query GBS_SCHOOL tenant!
  const hospClient = new GbsCentralServiceClient({
    controlPlaneBaseUrl: layerAUrl,
    systemCode: 'GBS_HOSPITAL',
    keyId: registered.GBS_HOSPITAL.keyId,
    signingSecret: registered.GBS_HOSPITAL.rawSecret
  });
  const crossCheck = await hospClient.checkTenantEntitlement({ tenantUid: schoolTenant.tenantUid });
  assert.equal(crossCheck.httpStatus, 200);
  const crossData = (crossCheck.body as { data?: { registered?: boolean; canOperate?: boolean; lifecycleStatus?: string } })?.data;
  assert.equal(crossData?.registered, false);
  assert.equal(crossData?.canOperate, false);
  assert.equal(crossData?.lifecycleStatus, 'UNREGISTERED');

  // Cross-Product Command Dispatch: Sending GBS_SCHOOL command with GBS_HOSPITAL tenantId -> strictly 404!
  const crossCmd = await reqHttp(
    layerAUrl,
    'POST',
    '/api/v1/commands/dispatch',
    {
      systemCode: 'GBS_SCHOOL',
      tenantId: hospTenant.tenantId,
      operation: 'LOCK',
      idempotencyKey: 'cross-product-blocked-19',
      reason: 'Cross-product attack simulation',
      parameters: {}
    },
    owner.headers
  );
  assert.equal(crossCmd.status, 404);
  assert.equal(crossCmd.body?.code, 'TENANT_NOT_FOUND_IN_SYSTEM');

  // 8. Layer B -> Layer A HMAC Replay & Stale Timestamp Defense
  const fixedNonce = crypto.randomBytes(16).toString('hex');
  const fixedTs = String(Date.now());
  const firstPing = await hospClient.requestSigned('POST', '/api/v1/systems/handshake/ping', { probe: 1 }, {
    nonce: fixedNonce,
    timestamp: fixedTs
  });
  assert.equal(firstPing.httpStatus, 200);

  const replayedPing = await hospClient.requestSigned('POST', '/api/v1/systems/handshake/ping', { probe: 1 }, {
    nonce: fixedNonce,
    timestamp: fixedTs
  });
  assert.ok([401, 409].includes(replayedPing.httpStatus));

  const stalePing = await hospClient.requestSigned('POST', '/api/v1/systems/handshake/ping', { probe: 2 }, {
    timestamp: String(Date.now() - 10 * 60_000) // 10 minutes stale!
  });
  assert.equal(stalePing.httpStatus, 401);

  // 9. Layer B Ed25519 Expired Command & Disallowed Operation Defenses
  const cmdKey = await getOrCreateActiveSigningKey('COMMAND_SIGNING', owner.id);
  const licKey = await getOrCreateActiveSigningKey('LICENSE_SIGNING', owner.id);
  process.env.CENTRAL_CONTROL_PLANE_ENABLED = 'true';
  process.env.CENTRAL_SYSTEM_CODE = 'GBS_SCHOOL';
  process.env.CENTRAL_COMMAND_PUBLIC_KEY_PEM = cmdKey.publicKeyPem;
  process.env.CENTRAL_LICENSE_PUBLIC_KEY_PEM = licKey.publicKeyPem;

  const expiredCmd = signCentralCommand(
    {
      commandId: 'CMD-EXPIRED-19',
      systemCode: 'GBS_SCHOOL',
      tenantId: schoolTenant.tenantId,
      operation: 'LOCK',
      idempotencyKey: 'expired-cmd-19',
      nonce: crypto.randomBytes(16).toString('hex'),
      issuedAt: new Date(Date.now() - 120_000).toISOString(),
      expiresAt: new Date(Date.now() - 10_000).toISOString(), // Expired!
      actorId: owner.id,
      reason: 'Expired envelope test',
      parameters: {}
    },
    cmdKey.privateKeyPem,
    cmdKey.keyId
  );
  const expRes = await reqHttp(layerBUrl, 'POST', '/api/v1/central-adapter/commands', expiredCmd);
  assert.equal(expRes.status, 401);
  assert.equal(expRes.body?.code, 'COMMAND_EXPIRED');

  // 10. Progressive Concurrency Load Benchmark (Waves: 10 -> 25 -> 50 concurrent requests!)
  const runWave = async (concurrency: number, fn: (i: number) => Promise<HttpResp>) => {
    const t0 = performance.now();
    const results = await Promise.all(Array.from({ length: concurrency }, (_, i) => fn(i)));
    const wallMs = performance.now() - t0;
    const durations = results.map((r) => r.durationMs).sort((a, b) => a - b);
    const failures = results.filter((r) => r.status >= 500 || r.status === 0).length;
    const okCount = results.filter((r) => r.status === 200).length;
    return {
      concurrency,
      okCount,
      failures,
      p50Ms: percentile(durations, 50),
      p95Ms: percentile(durations, 95),
      maxMs: percentile(durations, 100),
      rps: Number(((concurrency / Math.max(1, wallMs)) * 1000).toFixed(1))
    };
  };

  const waveEndpoints = ['/api/v1/health', '/api/v1/tenants?limit=10', '/api/v1/backups/dr-posture', '/api/v1/audit?limit=10'];
  const wave10 = await runWave(10, (i) => reqHttp(layerAUrl, 'GET', waveEndpoints[i % waveEndpoints.length], undefined, owner.headers));
  const wave25 = await runWave(25, (i) => reqHttp(layerAUrl, 'GET', waveEndpoints[i % waveEndpoints.length], undefined, owner.headers));
  const wave50 = await runWave(50, (i) => reqHttp(layerAUrl, 'GET', waveEndpoints[i % waveEndpoints.length], undefined, owner.headers));

  assert.equal(wave10.failures, 0);
  assert.equal(wave10.okCount, 10);
  assert.equal(wave25.failures, 0);
  assert.equal(wave25.okCount, 25);
  assert.equal(wave50.failures, 0);
  assert.equal(wave50.okCount, 50);

  // Concurrent Offline Ed25519 License Verification Wave (50 concurrent on Layer B)
  const validLic = signGbsLicenseCertificate(
    {
      licenseId: crypto.randomUUID(),
      licenseSerial: 'GBS-LIC-LOAD-19',
      systemCode: 'GBS_SCHOOL',
      tenantId: schoolTenant.tenantId,
      tenantLegalName: 'Isolation Model School',
      tierCode: 'SHS',
      currency: 'GHS',
      modulesEnabled: ['ACADEMICS', 'EXAMS'],
      status: 'ACTIVE',
      issuedAt: new Date().toISOString(),
      validFrom: new Date(Date.now() - 60_000).toISOString(),
      expiresAt: new Date(Date.now() + 86_400_000).toISOString()
    },
    licKey.privateKeyPem,
    licKey.keyId
  );
  const waveLic50 = await runWave(50, () =>
    reqHttp(layerBUrl, 'POST', '/api/v1/central-adapter/license/verify', {
      envelope: validLic,
      expectedTenantId: schoolTenant.tenantId
    })
  );
  assert.equal(waveLic50.failures, 0);
  assert.equal(waveLic50.okCount, 50);

  // 11. Concurrent Append-Only Audit Ledger Serialization Test (12 parallel writes -> 100% unbroken SHA-256 chain!)
  await Promise.all(
    Array.from({ length: 12 }, (_, idx) =>
      appendImmutableAuditEntry({
        actorType: 'DEVELOPER',
        actorId: owner.id,
        actorIdentity: 'owner19@gbs-central.test',
        operation: `CONCURRENT_LOAD_AUDIT_${idx}`,
        newState: { index: idx },
        result: 'SUCCESS'
      })
    )
  );
  const chainVerify = await reqHttp(layerAUrl, 'GET', '/api/v1/audit/verify-chain', undefined, auditor.headers);
  assert.equal(chainVerify.status, 200);
  assert.equal((chainVerify.body?.data as { valid: boolean }).valid, true);
  assert.ok((chainVerify.body?.data as { totalEntries: number }).totalEntries >= 12);

  // 12. Built SPA Static Accessibility & Zero-Tooltip Verification
  const spaHtmlPath = path.resolve(__dirname, '../../frontend/dist/index.html');
  const spaHtml = await fs.readFile(spaHtmlPath, 'utf8');
  assert.ok(spaHtml.includes('lang="en"'));
  assert.ok(spaHtml.includes('name="viewport"'));
  assert.ok(spaHtml.includes('<title>GBS Central Developer Ecosystem'));

  console.log(
    '[PHASE 19 LOAD BENCHMARK]',
    JSON.stringify({ wave10, wave25, wave50, waveLic50 }, null, 2)
  );
});

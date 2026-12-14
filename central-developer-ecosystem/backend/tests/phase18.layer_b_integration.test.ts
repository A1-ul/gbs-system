import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import express from 'express';
import http from 'node:http';
import path from 'path';
import type { AddressInfo } from 'node:net';
import { createCentralApp } from '../src/app';
import { getEnv } from '../src/config/env';
import { disconnectPrisma, getPrisma } from '../src/core/database/prisma';
import { hashPreAuthChallenge } from '../src/core/crypto/tokens';
import { getOrCreateActiveSigningKey } from '../src/modules/commands/signingKeys.service';
import { resetSocRuleSeedFlagForTest } from '../src/modules/soc/soc.service';
import { resetBillingSeedFlagForTest } from '../src/modules/billing/billing.service';
import { resetCurrencyI18nSeedFlagForTest } from '../src/modules/currency-i18n/currencyI18n.service';
import { signCentralCommand, signGbsLicenseCertificate } from '../../sdk/dist/index';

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
            cookies: parseSetCookies(res.headers['set-cookie'])
          });
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

let layerAServer: http.Server;
let layerAUrl = '';
let layerBServer: http.Server;
let layerBUrl = '';
const prisma = getPrisma();

const savedCentralEnv: Record<string, string | undefined> = {};
const CENTRAL_ENV_KEYS = [
  'CENTRAL_CONTROL_PLANE_ENABLED',
  'CENTRAL_SYSTEM_CODE',
  'CENTRAL_COMMAND_PUBLIC_KEY_PEM',
  'CENTRAL_COMMAND_PUBLIC_KEYS_JSON',
  'CENTRAL_LICENSE_PUBLIC_KEY_PEM',
  'CENTRAL_CONTROL_PLANE_URL',
  'CENTRAL_SERVICE_KEY_ID',
  'CENTRAL_SERVICE_SHARED_SECRET'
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
    headers: {
      Authorization: `Bearer ${d.accessToken}`,
      Cookie: cookie,
      'X-CSRF-Token': csrf
    }
  };
}

before(async () => {
  for (const k of CENTRAL_ENV_KEYS) {
    savedCentralEnv[k] = process.env[k];
    delete process.env[k];
  }
  await resetDb();

  // Start Layer A Central Control Plane
  layerAServer = createCentralApp().listen(0, '127.0.0.1');
  await new Promise<void>((r) => layerAServer.once('listening', r));
  layerAUrl = `http://127.0.0.1:${(layerAServer.address() as AddressInfo).port}`;

  // Mount real Layer B GBS_SCHOOL Central Adapter router on its own independent HTTP server
  const layerBApp = express();
  layerBApp.use(express.json({ limit: '2mb' }));
  layerBApp.use('/api/v1/central-adapter', layerBAdapterRoutes);
  layerBServer = layerBApp.listen(0, '127.0.0.1');
  await new Promise<void>((r) => layerBServer.once('listening', r));
  layerBUrl = `http://127.0.0.1:${(layerBServer.address() as AddressInfo).port}`;
});

after(async () => {
  for (const k of CENTRAL_ENV_KEYS) {
    if (savedCentralEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedCentralEnv[k];
  }
  await resetDb();
  await new Promise<void>((r) => layerBServer.close(() => r()));
  await new Promise<void>((r) => layerAServer.close(() => r()));
  await disconnectPrisma();
});

test('Phase 18: Opt-In Layer B GBS_SCHOOL Signed Adapter Handshake, Offline Ed25519 License Verification, Signed Health Telemetry & Layer A SPA Delivery', async () => {
  const env = getEnv();
  const ownerPass = 'Phase18Owner#Bridge99!';

  // 1. Default-OFF Feature Flag Safety: Layer B starts strictly standalone & refuses commands with 503
  const statusOff = await reqHttp(layerBUrl, 'GET', '/api/v1/central-adapter/status');
  assert.equal(statusOff.status, 200);
  assert.equal((statusOff.body?.data as { enabled: boolean; mode: string }).enabled, false);
  assert.equal((statusOff.body?.data as { mode: string }).mode, 'STANDALONE_INDEPENDENT');

  const cmdWhileOff = await reqHttp(layerBUrl, 'POST', '/api/v1/central-adapter/commands', { test: true });
  assert.equal(cmdWhileOff.status, 503);
  assert.equal(cmdWhileOff.body?.code, 'CENTRAL_ADAPTER_DISABLED');

  // 2. Verify Layer A serves built React Control Plane SPA on GET / while preserving JSON 404 on unknown /api/*
  const spaRes = await reqHttp(layerAUrl, 'GET', '/');
  assert.equal(spaRes.status, 200);
  assert.ok(spaRes.text.includes('GBS Central Developer Ecosystem'));

  const api404 = await reqHttp(layerAUrl, 'GET', '/api/v1/nonexistent-route-phase18');
  assert.equal(api404.status, 404);
  assert.equal(api404.body?.status, 'fail');

  // 3. Bootstrap Layer A owner & register + verify + approve Layer B GBS_SCHOOL
  const boot = await reqHttp(
    layerAUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'owner18@gbs-central.test', fullName: 'Central Ecosystem Owner', password: ownerPass },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner = await loginFullControl('owner18@gbs-central.test', ownerPass);

  const regSys = await reqHttp(
    layerAUrl,
    'POST',
    '/api/v1/systems',
    {
      systemCode: 'GBS_SCHOOL',
      displayName: 'GBS School Management System',
      productCategory: 'SCHOOL',
      serviceIdentity: 'gbs-school-adapter',
      apiBaseUrl: layerBUrl,
      apiVersion: '1.0.0',
      healthEndpoint: `${layerBUrl}/api/v1/central-adapter/health`,
      commandEndpoint: `${layerBUrl}/api/v1/central-adapter/commands`,
      tenantMappingSchema: { primaryKey: 'externalTenantId', codeField: 'tenantCode' },
      supportedCommands: [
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
      ],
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
  assert.equal(regSys.status, 201);
  const systemId = String((regSys.body?.data as { system: { id: string } }).system.id);

  const verSys = await reqHttp(
    layerAUrl,
    'POST',
    `/api/v1/systems/${systemId}/verify`,
    { securityReviewNotes: 'Verified Layer B GBS_SCHOOL signed Ed25519 adapter and opt-in feature flag.' },
    owner.headers
  );
  assert.equal(verSys.status, 200);

  const appSys = await reqHttp(
    layerAUrl,
    'POST',
    `/api/v1/systems/${systemId}/approve`,
    { scopes: ['handshake:ping', 'tenant:sync', 'health:report', 'soc:ingest', 'license:verify'] },
    owner.headers
  );
  assert.equal(appSys.status, 200);
  const issuedCred = (appSys.body?.data as { initialCredential: { keyId: string; rawSecret: string } }).initialCredential;
  assert.ok(issuedCred.keyId && issuedCred.rawSecret);

  // 4. Enable Layer B opt-in adapter & wire Layer A's live Ed25519 public keys + service HMAC credentials
  const cmdSigningKey = await getOrCreateActiveSigningKey('COMMAND_SIGNING', owner.id);
  const licSigningKey = await getOrCreateActiveSigningKey('LICENSE_SIGNING', owner.id);

  process.env.CENTRAL_CONTROL_PLANE_ENABLED = 'true';
  process.env.CENTRAL_SYSTEM_CODE = 'GBS_SCHOOL';
  process.env.CENTRAL_COMMAND_PUBLIC_KEY_PEM = cmdSigningKey.publicKeyPem;
  process.env.CENTRAL_LICENSE_PUBLIC_KEY_PEM = licSigningKey.publicKeyPem;
  process.env.CENTRAL_CONTROL_PLANE_URL = layerAUrl;
  process.env.CENTRAL_SERVICE_KEY_ID = issuedCred.keyId;
  process.env.CENTRAL_SERVICE_SHARED_SECRET = issuedCred.rawSecret;

  const statusOn = await reqHttp(layerBUrl, 'GET', '/api/v1/central-adapter/status');
  assert.equal(statusOn.status, 200);
  const sOnData = statusOn.body?.data as {
    enabled: boolean;
    commandVerificationKeyConfigured: boolean;
    licenseVerificationKeyConfigured: boolean;
    outboundTelemetryConfigured: boolean;
  };
  assert.equal(sOnData.enabled, true);
  assert.equal(sOnData.commandVerificationKeyConfigured, true);
  assert.equal(sOnData.licenseVerificationKeyConfigured, true);
  assert.equal(sOnData.outboundTelemetryConfigured, true);

  // 5. Reject forged Ed25519 command sent directly to Layer B!
  const fakeKeyPair = crypto.generateKeyPairSync('ed25519');
  const forgedEnv = signCentralCommand(
    {
      commandId: 'CMD-FORGED-001',
      systemCode: 'GBS_SCHOOL',
      tenantId: crypto.randomUUID(),
      operation: 'LOCK',
      idempotencyKey: 'forged-idem-001',
      nonce: crypto.randomBytes(16).toString('hex'),
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      actorId: owner.id,
      reason: 'Forged external key attempt',
      parameters: {}
    },
    fakeKeyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    'forged-key'
  );
  const forgedResp = await reqHttp(layerBUrl, 'POST', '/api/v1/central-adapter/commands', forgedEnv);
  assert.equal(forgedResp.status, 401);
  assert.equal(forgedResp.body?.code, 'INVALID_COMMAND_SIGNATURE');
  assert.equal(forgedResp.body?.acknowledged, false);

  // 6. Onboard & approve a real GBS_SCHOOL tenant on Layer A
  const applyRes = await reqHttp(layerAUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
    systemCode: 'GBS_SCHOOL',
    tenantCode: 'GBS-SHS-18',
    officialName: 'St. Gabriel Model Senior High School',
    organizationType: 'SHS',
    countryCode: 'GH',
    region: 'Greater Accra',
    city: 'Accra',
    registeredAddress: '18 Independence Ave, Accra',
    locationConsentGranted: false,
    currencyCode: 'GHS',
    languageCode: 'en',
    adminName: 'Headmaster Kwame Mensah',
    adminEmail: 'headmaster@stgabriel.edu.gh',
    adminPhone: '+233244001818',
    estimatedUserCount: 650,
    documentRefs: [
      {
        documentType: 'GES_ACCREDITATION',
        fileName: 'ges-cert-2026.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 245000,
        sha256Checksum: 'a'.repeat(64),
        storageRef: 'vault://onboarding/ges-cert-2026.pdf'
      }
    ]
  });
  assert.equal(applyRes.status, 201);
  const onboarded = applyRes.body?.data as {
    tenantId: string;
    tenantUid: string;
    applicationId: string;
  };

  const approveTenant = await reqHttp(
    layerAUrl,
    'POST',
    `/api/v1/tenants/onboarding/applications/${onboarded.applicationId}/review`,
    { decision: 'APPROVE', reviewNotes: 'Verified school registration credentials.' },
    owner.headers
  );
  assert.equal(approveTenant.status, 200);

  // 7. Real Layer A -> Layer B Ed25519 Signed LOCK & UNLOCK Handshake!
  const lockCmd = await reqHttp(
    layerAUrl,
    'POST',
    '/api/v1/commands/dispatch',
    {
      systemCode: 'GBS_SCHOOL',
      tenantId: onboarded.tenantId,
      operation: 'LOCK',
      idempotencyKey: 'phase18-lock-001',
      reason: 'Phase 18 end-to-end signed command verification LOCK',
      parameters: {}
    },
    owner.headers
  );
  assert.equal(lockCmd.status, 200);
  const lockReceipt = (lockCmd.body?.data as {
    command: {
      commandId: string;
      previousState: string;
      newState: string;
      executionResult: string;
      remoteReceipt: { acknowledged: boolean; newLocalState: string };
    };
  }).command;
  assert.equal(lockReceipt.executionResult, 'SUCCEEDED');
  assert.equal(lockReceipt.previousState, 'APPROVED_AWAITING_PAYMENT');
  assert.equal(lockReceipt.newState, 'LOCKED');
  assert.equal(lockReceipt.remoteReceipt.acknowledged, true);
  assert.equal(lockReceipt.remoteReceipt.newLocalState, 'LOCKED');

  const unlockCmd = await reqHttp(
    layerAUrl,
    'POST',
    '/api/v1/commands/dispatch',
    {
      systemCode: 'GBS_SCHOOL',
      tenantId: onboarded.tenantId,
      operation: 'UNLOCK',
      idempotencyKey: 'phase18-unlock-001',
      reason: 'Phase 18 end-to-end signed command verification UNLOCK',
      parameters: {}
    },
    owner.headers
  );
  assert.equal(unlockCmd.status, 200);
  const unlockReceipt = (unlockCmd.body?.data as {
    command: {
      previousState: string;
      newState: string;
      executionResult: string;
      remoteReceipt: { acknowledged: boolean; newLocalState: string };
    };
  }).command;
  assert.equal(unlockReceipt.executionResult, 'SUCCEEDED');
  assert.equal(unlockReceipt.previousState, 'LOCKED');
  assert.equal(unlockReceipt.newState, 'ACTIVE');
  assert.equal(unlockReceipt.remoteReceipt.newLocalState, 'ACTIVE');

  // 8. Replay protection directly on Layer B: re-sending exact signed command envelope returns 409!
  const storedCmd = await prisma.commandExecution.findUnique({ where: { commandId: lockReceipt.commandId } });
  assert.ok(storedCmd);
  const replayResp = await reqHttp(layerBUrl, 'POST', '/api/v1/central-adapter/commands', {
    algorithm: 'Ed25519',
    keyId: storedCmd!.signingKeyId,
    payload: storedCmd!.payloadJson,
    signatureBase64: storedCmd!.signatureEd25519
  });
  assert.equal(replayResp.status, 409);
  assert.equal(replayResp.body?.code, 'COMMAND_REPLAY_DETECTED');

  // 9. Offline Ed25519 License Certificate Verification on Layer B (zero call to Layer A!)
  const signedLicense = signGbsLicenseCertificate(
    {
      licenseId: crypto.randomUUID(),
      licenseSerial: 'GBS-LIC-2026-0018',
      systemCode: 'GBS_SCHOOL',
      tenantId: onboarded.tenantId,
      tenantUid: onboarded.tenantUid,
      tenantLegalName: 'St. Gabriel Model Senior High School',
      countryCode: 'GH',
      licenseType: 'STANDARD',
      gbsAttribution: 'Powered by GBS Company of Management System',
      tierCode: 'SHS',
      currency: 'GHS',
      maxStudents: 1000,
      modulesEnabled: ['ACADEMICS', 'FINANCE', 'EXAMS', 'CLINIC'],
      status: 'ACTIVE',
      issuedAt: new Date().toISOString(),
      validFrom: new Date(Date.now() - 60_000).toISOString(),
      expiresAt: new Date(Date.now() + 90 * 24 * 3600_000).toISOString()
    },
    licSigningKey.privateKeyPem,
    licSigningKey.keyId
  );

  const offlineVerify = await reqHttp(layerBUrl, 'POST', '/api/v1/central-adapter/license/verify', {
    envelope: signedLicense,
    expectedTenantId: onboarded.tenantId
  });
  assert.equal(offlineVerify.status, 200);
  assert.equal(offlineVerify.body?.valid, true);
  assert.equal(offlineVerify.body?.verificationMode, 'OFFLINE_ED25519_VERIFIED');

  // Tampering 1 character in the license payload fails offline verification immediately!
  const tamperedLicense = {
    ...signedLicense,
    payload: { ...signedLicense.payload, maxStudents: 999999 }
  };
  const tamperedVerify = await reqHttp(layerBUrl, 'POST', '/api/v1/central-adapter/license/verify', {
    envelope: tamperedLicense,
    expectedTenantId: onboarded.tenantId
  });
  assert.equal(tamperedVerify.status, 403);
  assert.equal(tamperedVerify.body?.code, 'LICENSE_SIGNATURE_INVALID');

  // 10. Signed Layer B -> Layer A Health Telemetry Push (HMAC-SHA256 verified by Layer A!)
  const pushResult = await layerBAdapterService.pushSignedHealthTelemetryToCentral();
  assert.equal(pushResult.sent, true);
  assert.equal(pushResult.httpStatus, 201);

  const monOverview = await reqHttp(layerAUrl, 'GET', '/api/v1/monitoring/overview', undefined, owner.headers);
  assert.equal(monOverview.status, 200);
  const monSystems = (monOverview.body?.data as {
    registeredSystems: Array<{ systemCode: string; overallStatus: string; staleHeartbeat: boolean }>;
  }).registeredSystems;
  const schoolMon = monSystems.find((s) => s.systemCode === 'GBS_SCHOOL');
  assert.ok(schoolMon);
  assert.equal(schoolMon!.staleHeartbeat, false);
  // Honest evaluation: never UNKNOWN after push, and never fabricated green if Layer B DB env is unset!
  assert.ok(['HEALTHY', 'DEGRADED', 'UNHEALTHY'].includes(schoolMon!.overallStatus));

  // 11. Verify full SHA-256 immutable audit chain remains intact
  const chainRes = await reqHttp(layerAUrl, 'GET', '/api/v1/audit/verify-chain', undefined, owner.headers);
  assert.equal(chainRes.status, 200);
  assert.equal((chainRes.body?.data as { valid: boolean }).valid, true);
});

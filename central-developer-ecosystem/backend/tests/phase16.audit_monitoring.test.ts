import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { DeveloperRole } from '@prisma/client';
import { createCentralApp } from '../src/app';
import { getEnv } from '../src/config/env';
import { disconnectPrisma, getPrisma } from '../src/core/database/prisma';
import { hashPreAuthChallenge } from '../src/core/crypto/tokens';
import { resetSocRuleSeedFlagForTest } from '../src/modules/soc/soc.service';
import { resetBillingSeedFlagForTest } from '../src/modules/billing/billing.service';
import { resetCurrencyI18nSeedFlagForTest } from '../src/modules/currency-i18n/currencyI18n.service';
import { appendImmutableAuditEntry } from '../src/modules/audit-monitoring/auditLedger.service';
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
let mockProductHealthServer: http.Server;
let mockProductHealthUrl = '';
let mockProductHealthy = true;
const prisma = getPrisma();

async function resetDb() {
  resetSocRuleSeedFlagForTest();
  resetBillingSeedFlagForTest();
  resetCurrencyI18nSeedFlagForTest();
  // Test-only clean genesis reset of immutable audit table via TRUNCATE (UPDATE/DELETE trigger remains strictly active!)
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "immutable_audit_logs" RESTART IDENTITY`);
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
  const s1 = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', { email, password });
  assert.equal(s1.status, 200);
  const tok = String((s1.body?.data as Record<string, unknown>).challengeToken);
  const now = new Date();
  await prisma.preAuthChallenge.update({
    where: { challengeTokenHash: hashPreAuthChallenge(tok) },
    data: { cameraVerifiedAt: now, passkeyVerifiedAt: now, mfaVerifiedAt: now }
  });
  const done = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/complete', { challengeToken: tok });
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

async function provisionDev(
  ownerHeaders: Record<string, string>,
  email: string,
  fullName: string,
  role: DeveloperRole,
  password: string
) {
  const res = await reqJson(baseUrl, 'POST', '/api/v1/identity/developers', { email, fullName, role, password }, ownerHeaders);
  assert.equal(res.status, 201);
  return loginFullControl(email, password);
}

before(async () => {
  await resetDb();
  const app = createCentralApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  mockProductHealthServer = http.createServer((_req, res) => {
    if (mockProductHealthy) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'success', data: { database: 'CONNECTED', version: '3.2.31' } }));
    } else {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'error', code: 'DB_OUTAGE' }));
    }
  });
  mockProductHealthServer.listen(0, '127.0.0.1');
  await new Promise<void>((r) => mockProductHealthServer.once('listening', r));
  mockProductHealthUrl = `http://127.0.0.1:${(mockProductHealthServer.address() as AddressInfo).port}`;
});

after(async () => {
  if (mockProductHealthServer) await new Promise<void>((r) => mockProductHealthServer.close(() => r()));
  if (server) await new Promise<void>((r) => server.close(() => r()));
  await resetDb();
  await disconnectPrisma();
});

test('Phase 16: Hash-Chained Immutable Audit Ledger (DB Trigger + Tamper Detection + Exports), Honest Live Health Probing & Incident Ops', async () => {
  const env = getEnv();
  const boot = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'owner.p16@gbs.example', fullName: 'Phase16 Owner', password: 'Owner#Phase16Strong2026!' },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner = await loginFullControl('owner.p16@gbs.example', 'Owner#Phase16Strong2026!');
  const auditor = await provisionDev(owner.headers, 'aud.p16@gbs.example', 'Phase16 Auditor', 'AUDITOR', 'Aud#Phase16Strong2026!');
  const billAdmin = await provisionDev(owner.headers, 'bill.p16@gbs.example', 'Phase16 Billing', 'BILLING_ADMIN', 'Bill#Phase16Strong2026!');

  // 1. Concurrent Hash-Chained Audit Ledger Appends (advisory-locked linear SHA-256 chain!)
  await Promise.all([
    appendImmutableAuditEntry({
      actorType: 'DEVELOPER',
      actorId: owner.id,
      actorIdentity: 'owner.p16@gbs.example',
      operation: 'SYSTEM_BOOTSTRAP_AUDIT',
      newState: { status: 'INITIALIZED' },
      result: 'SUCCESS'
    }),
    appendImmutableAuditEntry({
      actorType: 'DEVELOPER',
      actorId: owner.id,
      actorIdentity: 'owner.p16@gbs.example',
      operation: 'TENANT_APPROVED_AUDIT',
      previousState: { lifecycleStatus: 'PENDING_APPROVAL' },
      newState: { lifecycleStatus: 'APPROVED_AWAITING_PAYMENT' },
      result: 'SUCCESS'
    }),
    appendImmutableAuditEntry({
      actorType: 'SYSTEM',
      actorId: 'GBS_SCHOOL',
      actorIdentity: 'gbs-school-svc',
      operation: 'LICENSE_VERIFIED_AUDIT',
      result: 'SUCCESS'
    }),
    appendImmutableAuditEntry({
      actorType: 'DEVELOPER',
      actorId: owner.id,
      actorIdentity: 'owner.p16@gbs.example',
      operation: 'POLICY_PUBLISHED_AUDIT',
      result: 'SUCCESS'
    })
  ]);

  // Verify intact chain via API + check RBAC (BILLING_ADMIN lacks audit:read -> 403)
  assert.equal((await reqJson(baseUrl, 'GET', '/api/v1/audit/verify-chain', undefined, billAdmin.headers)).status, 403);
  const chainOk = await reqJson(baseUrl, 'GET', '/api/v1/audit/verify-chain', undefined, auditor.headers);
  assert.equal(chainOk.status, 200);
  assert.equal((chainOk.body?.data as { valid: boolean; totalEntries: number }).valid, true);
  assert.equal((chainOk.body?.data as { totalEntries: number }).totalEntries, 4);

  // Authorized Compliance Exports (JSON + CSV with SHA-256 digest)
  const expJson = await reqJson(baseUrl, 'GET', '/api/v1/audit/export?format=JSON', undefined, auditor.headers);
  assert.equal(expJson.status, 200);
  assert.equal((expJson.body?.data as { chainVerified: boolean; entryCount: number }).chainVerified, true);
  assert.equal((expJson.body?.data as { entryCount: number }).entryCount, 4);

  const expCsv = await reqJson(baseUrl, 'GET', '/api/v1/audit/export?format=CSV', undefined, auditor.headers);
  assert.equal(expCsv.status, 200);
  assert.ok(String((expCsv.body?.data as { content: string }).content).includes('SYSTEM_BOOTSTRAP_AUDIT'));

  // 2. PostgreSQL BEFORE UPDATE OR DELETE Trigger Strictly Blocks Silent Audit Modification!
  let updateBlocked = false;
  try {
    await prisma.$executeRawUnsafe(`UPDATE "immutable_audit_logs" SET "result" = 'DENIED' WHERE "seq" = 2`);
  } catch (err) {
    if (String(err).includes('IMMUTABLE_AUDIT_LOG_VIOLATION') || String(err).includes('55000')) {
      updateBlocked = true;
    }
  }
  assert.equal(updateBlocked, true, 'PostgreSQL trigger MUST block UPDATE on immutable_audit_logs.');

  let deleteBlocked = false;
  try {
    await prisma.$executeRawUnsafe(`DELETE FROM "immutable_audit_logs" WHERE "seq" = 2`);
  } catch (err) {
    if (String(err).includes('IMMUTABLE_AUDIT_LOG_VIOLATION') || String(err).includes('55000')) {
      deleteBlocked = true;
    }
  }
  assert.equal(deleteBlocked, true, 'PostgreSQL trigger MUST block DELETE on immutable_audit_logs.');

  // 3. Prove Cryptographic Chain Verifier Detects Out-of-Band Rogue DBA Tampering!
  await prisma.$executeRawUnsafe(`ALTER TABLE "immutable_audit_logs" DISABLE TRIGGER immutable_audit_logs_no_update_delete`);
  try {
    await prisma.$executeRawUnsafe(`UPDATE "immutable_audit_logs" SET "operation" = 'TAMPERED_OP' WHERE "seq" = 2`);
  } finally {
    await prisma.$executeRawUnsafe(`ALTER TABLE "immutable_audit_logs" ENABLE TRIGGER immutable_audit_logs_no_update_delete`);
  }
  const chainTampered = await reqJson(baseUrl, 'GET', '/api/v1/audit/verify-chain', undefined, auditor.headers);
  assert.equal(chainTampered.status, 409);
  assert.equal(chainTampered.body?.code, 'AUDIT_CHAIN_TAMPERING_DETECTED');
  assert.equal((chainTampered.body?.data as { valid: boolean; brokenAtSeq: string }).valid, false);
  assert.equal((chainTampered.body?.data as { brokenAtSeq: string }).brokenAtSeq, '2');

  // 4. Live Health Monitoring (ZERO Fabricated Green Statuses!) & SDK Telemetry Ingestion
  const regSys = async (code: string, name: string, healthEndpoint: string, allowLoopback: boolean) => {
    const slug = code.toLowerCase().replace(/_/g, '-');
    const r = await reqJson(baseUrl, 'POST', '/api/v1/systems', {
      systemCode: code,
      displayName: name,
      productCategory: 'CORE',
      serviceIdentity: `${slug}-mon-svc`,
      apiBaseUrl: allowLoopback ? mockProductHealthUrl : `https://${slug}.gbs-system.example`,
      apiVersion: 'v1',
      healthEndpoint,
      commandEndpoint: allowLoopback ? `${mockProductHealthUrl}/commands` : `https://${slug}.gbs-system.example/commands`,
      tenantMappingSchema: { id: 'id' },
      supportedCommands: ['LOCK', 'UNLOCK'],
      capabilities: { healthChecks: true, securityReporting: true, auditIntegration: true, licenseIntegration: true, pricingIntegration: true },
      allowLoopbackInDev: allowLoopback
    }, owner.headers);
    const id = String((r.body?.data as { system: { id: string } }).system.id);
    await reqJson(baseUrl, 'POST', `/api/v1/systems/${id}/verify`, { securityReviewNotes: 'Verified monitoring product.' }, owner.headers);
    const app = await reqJson(baseUrl, 'POST', `/api/v1/systems/${id}/approve`, {}, owner.headers);
    return {
      systemId: id,
      cred: (app.body?.data as { initialCredential: { keyId: string; rawSecret: string } }).initialCredential
    };
  };

  const schoolSys = await regSys('GBS_SCHOOL', 'GBS School System', `${mockProductHealthUrl}/api/v1/health`, true);
  await regSys('GBS_HOSPITAL', 'GBS Hospital System', 'https://hospital.gbs-system.example/health', false);

  // Overview BEFORE any telemetry: Control Plane is HEALTHY, Hospital & School MUST be UNKNOWN (never fabricated green!)
  const ovBefore = await reqJson(baseUrl, 'GET', '/api/v1/monitoring/overview', undefined, auditor.headers);
  assert.equal(ovBefore.status, 200);
  const ovBeforeData = ovBefore.body?.data as {
    controlPlane: { overallStatus: string; databaseStatus: string };
    registeredSystems: Array<{ systemCode: string; overallStatus: string }>;
    fabricatedStatusesAllowed: boolean;
  };
  assert.equal(ovBeforeData.fabricatedStatusesAllowed, false);
  assert.equal(ovBeforeData.controlPlane.databaseStatus, 'CONNECTED');
  assert.equal(ovBeforeData.registeredSystems.find((s) => s.systemCode === 'GBS_HOSPITAL')?.overallStatus, 'UNKNOWN');
  assert.equal(ovBeforeData.registeredSystems.find((s) => s.systemCode === 'GBS_SCHOOL')?.overallStatus, 'UNKNOWN');

  // Active Live HTTP Probe against GBS_SCHOOL (200 healthy -> HEALTHY; 503 outage -> UNHEALTHY!)
  mockProductHealthy = true;
  const probeOk = await reqJson(baseUrl, 'POST', `/api/v1/monitoring/systems/${schoolSys.systemId}/probe`, {}, owner.headers);
  assert.equal(probeOk.status, 200);
  assert.equal((probeOk.body?.data as { healthCheck: { overallStatus: string } }).healthCheck.overallStatus, 'HEALTHY');

  mockProductHealthy = false;
  const probeFail = await reqJson(baseUrl, 'POST', `/api/v1/monitoring/systems/${schoolSys.systemId}/probe`, {}, owner.headers);
  assert.equal(probeFail.status, 200);
  assert.equal((probeFail.body?.data as { healthCheck: { overallStatus: string } }).healthCheck.overallStatus, 'UNHEALTHY');

  // 5. Signed Layer B SDK Telemetry Ingestion + Automatic SEV1 Operational Incident Opening & Runbook Resolution!
  const schoolSdk = new GbsCentralServiceClient({
    controlPlaneBaseUrl: baseUrl,
    systemCode: 'GBS_SCHOOL',
    keyId: schoolSys.cred.keyId,
    signingSecret: schoolSys.cred.rawSecret
  });

  const outageTel = await schoolSdk.reportHealthTelemetry({
    status: 'UNHEALTHY',
    version: '3.2.31',
    databaseStatus: 'DISCONNECTED',
    activeTenantCount: 14,
    latencyMs: 4200,
    details: { region: 'eu-west' }
  });
  assert.equal(outageTel.httpStatus, 201);
  const incidentId = String((outageTel.body as { data: { autoOpenedIncidentId: string } }).data.autoOpenedIncidentId);
  assert.ok(incidentId, 'UNHEALTHY telemetry MUST automatically open a SEV1 OperationalIncident.');

  // Resolve incident cleanly through incident response workflow
  const resInc = await reqJson(
    baseUrl,
    'PATCH',
    `/api/v1/monitoring/incidents/${incidentId}`,
    {
      status: 'RESOLVED',
      note: 'Database failover completed and verified healthy.',
      rootCauseSummary: 'Primary DB pool exhaustion during peak exam submission.',
      resolutionSummary: 'Expanded connection pool and restarted read replica.',
      runbookRef: 'RUNBOOK-DB-FAILOVER-02'
    },
    owner.headers
  );
  assert.equal(resInc.status, 200);
  assert.equal((resInc.body?.data as { incident: { status: string } }).incident.status, 'RESOLVED');
});

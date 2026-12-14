import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import http from 'node:http';
import path from 'path';
import type { AddressInfo } from 'node:net';
import type { DeveloperRole } from '@prisma/client';
import { createCentralApp } from '../src/app';
import { getEnv } from '../src/config/env';
import { disconnectPrisma, getPrisma } from '../src/core/database/prisma';
import { hashPreAuthChallenge } from '../src/core/crypto/tokens';
import { resetSocRuleSeedFlagForTest } from '../src/modules/soc/soc.service';
import { resetBillingSeedFlagForTest } from '../src/modules/billing/billing.service';
import { resetCurrencyI18nSeedFlagForTest } from '../src/modules/currency-i18n/currencyI18n.service';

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
          try {
            json = JSON.parse(text) as Record<string, unknown>;
          } catch {
            // non-JSON
          }
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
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

let server: http.Server;
let baseUrl = '';
const prisma = getPrisma();
const stagingDir = path.resolve(__dirname, '../backups/staging');
const offsiteTestDir = path.resolve(__dirname, `../backups/offsite-mirror-test-${crypto.randomBytes(4).toString('hex')}`);
const createdArtifactFiles: string[] = [];

async function resetDb() {
  resetSocRuleSeedFlagForTest();
  resetBillingSeedFlagForTest();
  resetCurrencyI18nSeedFlagForTest();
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
  const res = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/developers',
    { email, fullName, role, password },
    ownerHeaders
  );
  assert.equal(res.status, 201);
  return loginFullControl(email, password);
}

before(async () => {
  await resetDb();
  server = createCentralApp().listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  for (const fp of createdArtifactFiles) {
    await fs.rm(fp, { force: true }).catch(() => {});
  }
  await fs.rm(offsiteTestDir, { recursive: true, force: true }).catch(() => {});
  await new Promise<void>((r) => server.close(() => r()));
  await disconnectPrisma();
});

test('Phase 17: Independent Key Separation, Encrypted Backups, Off-Site Replication, Restore Verification, Dual-Approved Restore, RPO/RTO & Controlled Deployments/Rollback', async () => {
  const env = getEnv();
  const ownerPass = 'Phase17Owner#Backup99!';
  const owner2Pass = 'Phase17Owner2#Backup99!';
  const sysPass = 'Phase17SysAdmin#Backup99!';
  const billPass = 'Phase17Billing#Backup99!';
  const audPass = 'Phase17Auditor#Backup99!';

  // 1. Bootstrap owner & provision team
  const boot = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'owner17@gbs-central.test', fullName: 'DR Owner 1', password: ownerPass },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner1 = await loginFullControl('owner17@gbs-central.test', ownerPass);
  const owner2 = await provisionDev(owner1.headers, 'owner17b@gbs-central.test', 'DR Owner 2', 'DEVELOPER_OWNER', owner2Pass);
  const sysAdmin = await provisionDev(owner1.headers, 'sys17@gbs-central.test', 'System DR Admin', 'SYSTEM_ADMIN', sysPass);
  const billingAdmin = await provisionDev(owner1.headers, 'bill17@gbs-central.test', 'Billing Admin', 'BILLING_ADMIN', billPass);
  const auditor = await provisionDev(owner1.headers, 'aud17@gbs-central.test', 'DR Auditor', 'AUDITOR', audPass);

  // Health probe reports Phase 17+
  const healthRes = await reqJson(baseUrl, 'GET', '/api/v1/health');
  assert.equal(healthRes.status, 200);
  assert.ok((healthRes.body?.data as { phase: number }).phase >= 17);

  // 2. RBAC & Honest initial DR posture (NON_COMPLIANT — never fake green!)
  const billBlocked = await reqJson(baseUrl, 'GET', '/api/v1/backups/dr-posture', undefined, billingAdmin.headers);
  assert.equal(billBlocked.status, 403);
  const audCreateBlocked = await reqJson(baseUrl, 'POST', '/api/v1/backups', { backupType: 'FULL' }, auditor.headers);
  assert.equal(audCreateBlocked.status, 403);

  const initialPosture = await reqJson(baseUrl, 'GET', '/api/v1/backups/dr-posture', undefined, auditor.headers);
  assert.equal(initialPosture.status, 200);
  const p0 = initialPosture.body?.data as {
    overallDrStatus: string;
    backupKeyConfigured: boolean;
    offsiteReplicationConfigured: boolean;
    rpoCompliant: boolean;
    rtoCompliant: boolean;
  };
  assert.equal(p0.overallDrStatus, 'NON_COMPLIANT');
  assert.equal(p0.backupKeyConfigured, false);
  assert.equal(p0.offsiteReplicationConfigured, false);
  assert.equal(p0.rpoCompliant, false);
  assert.equal(p0.rtoCompliant, false);

  // 3. Honest 503 before configuring independent backup encryption key
  const noKeyRes = await reqJson(baseUrl, 'POST', '/api/v1/backups', { backupType: 'FULL' }, sysAdmin.headers);
  assert.equal(noKeyRes.status, 503);
  assert.equal(noKeyRes.body?.code, 'BACKUP_ENCRYPTION_KEY_NOT_CONFIGURED');

  // 4. Key Separation Guard: setting BACKUP_ENCRYPTION_KEY_HEX === SECRETS_MASTER_KEK_HEX must be rejected!
  const sameKeySec = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/governance/secrets',
    {
      secretKey: 'BACKUP_ENCRYPTION_KEY_HEX',
      scope: 'BACKUP',
      plaintextValue: env.SECRETS_MASTER_KEK_HEX,
      description: 'Intentionally colliding key to verify separation check'
    },
    owner1.headers
  );
  assert.equal(sameKeySec.status, 201);

  const sameKeyBlocked = await reqJson(baseUrl, 'POST', '/api/v1/backups', { backupType: 'FULL' }, owner1.headers);
  assert.equal(sameKeyBlocked.status, 400);
  assert.equal(sameKeyBlocked.body?.code, 'BACKUP_KEY_MUST_BE_INDEPENDENT');

  // Dual-approved rotation of BACKUP_ENCRYPTION_KEY_HEX to a genuinely independent 256-bit key
  const independentKeyHex = crypto.randomBytes(32).toString('hex');
  assert.notEqual(independentKeyHex, env.SECRETS_MASTER_KEK_HEX.toLowerCase());

  const rotApprovalReq = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/governance/approvals',
    {
      actionType: 'ROTATE_CRITICAL_SECRET',
      targetEntityType: 'MANAGED_SECRET',
      targetEntityId: 'BACKUP_ENCRYPTION_KEY_HEX',
      payload: { secretKey: 'BACKUP_ENCRYPTION_KEY_HEX', scope: 'BACKUP' },
      justification: 'Replace colliding backup key with cryptographically independent AES-256-GCM key'
    },
    owner1.headers
  );
  assert.equal(rotApprovalReq.status, 201);
  const rotApprovalId = String((rotApprovalReq.body?.data as { approval: { id: string } }).approval.id);

  const rotApprove = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/governance/approvals/${rotApprovalId}/decide`,
    { decision: 'APPROVED', decisionNotes: 'Verified independent backup key rotation' },
    owner2.headers
  );
  assert.equal(rotApprove.status, 200);

  const rotExec = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/governance/secrets/BACKUP_ENCRYPTION_KEY_HEX/rotate',
    { newPlaintextValue: independentKeyHex, approvalRequestId: rotApprovalId },
    owner1.headers
  );
  assert.equal(rotExec.status, 200);

  // 5. Create real FULL encrypted backup -> strictly CREATED_UNVERIFIED
  const createFull = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/backups',
    { backupType: 'FULL', rpoTargetMinutes: 60, rtoTargetMinutes: 30 },
    sysAdmin.headers
  );
  assert.equal(createFull.status, 201);
  const bkp1 = (createFull.body?.data as {
    backup: {
      id: string;
      backupRef: string;
      status: string;
      backupKeyRef: string;
      localStagingPath: string;
      restoreVerified: boolean;
      offsiteReplicated: boolean;
      tableCountsJson: Record<string, number>;
    };
  }).backup;
  createdArtifactFiles.push(bkp1.localStagingPath);
  assert.equal(bkp1.status, 'CREATED_UNVERIFIED');
  assert.equal(bkp1.restoreVerified, false);
  assert.equal(bkp1.offsiteReplicated, false);
  assert.equal(bkp1.backupKeyRef, 'VAULT:BACKUP_ENCRYPTION_KEY_HEX:v2');
  assert.ok((bkp1.tableCountsJson.developer_users || 0) >= 5);

  // 6. PostgreSQL DB-level CHECK constraint encrypted_backups_verified_gate_chk blocks forcing VERIFIED_SUCCESS!
  await assert.rejects(
    async () => {
      await prisma.$executeRawUnsafe(
        `UPDATE "encrypted_backups" SET "status" = 'VERIFIED_SUCCESS' WHERE "id" = $1::uuid`,
        bkp1.id
      );
    },
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      return msg.includes('encrypted_backups_verified_gate_chk') || msg.includes('23514');
    }
  );

  // 7. Honest 503 before configuring off-site replication credentials
  const offsiteUnconfigured = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/backups/${bkp1.id}/replicate-offsite`,
    {},
    sysAdmin.headers
  );
  assert.equal(offsiteUnconfigured.status, 503);
  assert.equal(offsiteUnconfigured.body?.code, 'OFFSITE_BACKUP_NOT_CONFIGURED');

  // 8. Reject off-site target pointing inside local staging directory (must be independent!)
  for (const [k, v] of [
    ['OFFSITE_BACKUP_PROVIDER', 'OFFSITE_MIRROR_FS'],
    ['OFFSITE_BACKUP_BUCKET_URI', `file://${stagingDir}`],
    ['OFFSITE_BACKUP_ACCESS_KEY', 'offsite-independent-credential-001']
  ]) {
    const s = await reqJson(
      baseUrl,
      'POST',
      '/api/v1/governance/secrets',
      { secretKey: k, scope: 'SYSTEM', plaintextValue: v, description: 'Phase 17 off-site test config' },
      owner1.headers
    );
    assert.equal(s.status, 201);
  }
  const sameDirBlocked = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/backups/${bkp1.id}/replicate-offsite`,
    {},
    sysAdmin.headers
  );
  assert.equal(sameDirBlocked.status, 400);
  assert.equal(sameDirBlocked.body?.code, 'OFFSITE_LOCATION_NOT_INDEPENDENT');

  // Rotate OFFSITE_BACKUP_BUCKET_URI to truly independent off-site directory
  const rotUri = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/governance/secrets/OFFSITE_BACKUP_BUCKET_URI/rotate',
    { newPlaintextValue: `file://${offsiteTestDir}` },
    owner1.headers
  );
  assert.equal(rotUri.status, 200);

  // Replicate bkp1 off-site -> transitions to OFFSITE_REPLICATED (NOT VERIFIED_SUCCESS yet!)
  const rep1 = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/backups/${bkp1.id}/replicate-offsite`,
    { notes: 'Primary off-site replication' },
    sysAdmin.headers
  );
  assert.equal(rep1.status, 200);
  const bkp1Rep = (rep1.body?.data as {
    backup: { status: string; offsiteReplicated: boolean; offsiteProvider: string; offsiteUri: string };
  }).backup;
  assert.equal(bkp1Rep.status, 'OFFSITE_REPLICATED');
  assert.equal(bkp1Rep.offsiteReplicated, true);
  assert.equal(bkp1Rep.offsiteProvider, 'OFFSITE_MIRROR_FS');

  // 9. Automated restore test on bkp1 reading directly from OFFSITE_MIRROR_FS -> transitions to VERIFIED_SUCCESS!
  const test1 = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/backups/${bkp1.id}/restore-test`,
    { verifyOffsiteCopyIfAvailable: true },
    sysAdmin.headers
  );
  assert.equal(test1.status, 200);
  const test1Data = test1.body?.data as {
    verifiedForProductionDr: boolean;
    backup: { status: string; restoreVerified: boolean; restoreTestDurationMs: number };
    report: { passed: boolean; checkedSource: string; verifiedTablesCount: number; totalRowsVerified: number };
  };
  assert.equal(test1Data.verifiedForProductionDr, true);
  assert.equal(test1Data.backup.status, 'VERIFIED_SUCCESS');
  assert.equal(test1Data.backup.restoreVerified, true);
  assert.equal(test1Data.report.passed, true);
  assert.equal(test1Data.report.checkedSource, 'OFFSITE_MIRROR_FS');
  assert.ok(test1Data.report.verifiedTablesCount >= 20);
  assert.ok(test1Data.report.totalRowsVerified >= 5);

  // 10. Create staging-only backup & verify restore test refuses VERIFIED_SUCCESS without off-site copy
  const createStagingOnly = await reqJson(baseUrl, 'POST', '/api/v1/backups', { backupType: 'FULL' }, sysAdmin.headers);
  assert.equal(createStagingOnly.status, 201);
  const bkpStaging = (createStagingOnly.body?.data as { backup: { id: string; localStagingPath: string } }).backup;
  createdArtifactFiles.push(bkpStaging.localStagingPath);

  const stagingOnlyTest = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/backups/${bkpStaging.id}/restore-test`,
    { verifyOffsiteCopyIfAvailable: true },
    sysAdmin.headers
  );
  assert.equal(stagingOnlyTest.status, 200);
  const stagingData = stagingOnlyTest.body?.data as {
    verifiedForProductionDr: boolean;
    backup: { status: string; restoreVerified: boolean };
  };
  assert.equal(stagingData.verifiedForProductionDr, false);
  assert.equal(stagingData.backup.status, 'CREATED_UNVERIFIED');

  // 11. Tamper 1 byte of an off-site encrypted backup -> restore test MUST fail & mark RESTORE_TEST_FAILED!
  const createTampered = await reqJson(baseUrl, 'POST', '/api/v1/backups', { backupType: 'FULL' }, sysAdmin.headers);
  assert.equal(createTampered.status, 201);
  const bkpTampered = (createTampered.body?.data as { backup: { id: string; backupRef: string; localStagingPath: string } }).backup;
  createdArtifactFiles.push(bkpTampered.localStagingPath);

  const repTampered = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/backups/${bkpTampered.id}/replicate-offsite`,
    {},
    sysAdmin.headers
  );
  assert.equal(repTampered.status, 200);
  const tamperedOffsitePath = String(
    (repTampered.body?.data as { backup: { offsiteUri: string } }).backup.offsiteUri
  ).replace('file://', '');

  // Flip 1 byte in the off-site ciphertext
  const rawOffsite = await fs.readFile(tamperedOffsitePath);
  rawOffsite[rawOffsite.length - 5] ^= 0xff;
  await fs.writeFile(tamperedOffsitePath, rawOffsite);

  const tamperedTest = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/backups/${bkpTampered.id}/restore-test`,
    { verifyOffsiteCopyIfAvailable: true },
    sysAdmin.headers
  );
  assert.equal(tamperedTest.status, 409);
  assert.equal(tamperedTest.body?.code, 'BACKUP_RESTORE_VERIFICATION_FAILED');

  const tamperedRow = await prisma.encryptedBackup.findUnique({ where: { id: bkpTampered.id } });
  assert.equal(tamperedRow?.status, 'RESTORE_TEST_FAILED');
  assert.equal(tamperedRow?.restoreVerified, false);

  // Attempting incremental backup off tampered/unverified parent must be rejected!
  const badInc = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/backups',
    { backupType: 'INCREMENTAL', parentBackupId: bkpTampered.id },
    sysAdmin.headers
  );
  assert.equal(badInc.status, 409);
  assert.equal(badInc.body?.code, 'PARENT_BACKUP_NOT_VERIFIED');

  // 12. Valid INCREMENTAL backup chained to VERIFIED_SUCCESS parent bkp1
  const createInc = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/backups',
    { backupType: 'INCREMENTAL', parentBackupId: bkp1.id },
    sysAdmin.headers
  );
  assert.equal(createInc.status, 201);
  const bkpInc = (createInc.body?.data as { backup: { id: string; localStagingPath: string; parentBackupId: string } }).backup;
  createdArtifactFiles.push(bkpInc.localStagingPath);
  assert.equal(bkpInc.parentBackupId, bkp1.id);

  assert.equal(
    (await reqJson(baseUrl, 'POST', `/api/v1/backups/${bkpInc.id}/replicate-offsite`, {}, sysAdmin.headers)).status,
    200
  );
  const incTest = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/backups/${bkpInc.id}/restore-test`,
    { verifyOffsiteCopyIfAvailable: true },
    sysAdmin.headers
  );
  assert.equal(incTest.status, 200);
  assert.equal((incTest.body?.data as { backup: { status: string } }).backup.status, 'VERIFIED_SUCCESS');

  // 13. Dual-Approved Restore Execution (RESTORE_BACKUP)
  // Refuses unverified/failed backup first
  const restoreFailedBlocked = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/backups/${bkpTampered.id}/restore`,
    {
      approvalRequestId: crypto.randomUUID(),
      restoreMode: 'VERIFY_ONLY_STAGING',
      recoveryNotes: 'Attempting restore of tampered backup must fail'
    },
    owner1.headers
  );
  assert.equal(restoreFailedBlocked.status, 409);
  assert.equal(restoreFailedBlocked.body?.code, 'BACKUP_NOT_VERIFIED_FOR_RESTORE');

  // Request dual approval for verified bkp1
  const restoreAppReq = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/governance/approvals',
    {
      actionType: 'RESTORE_BACKUP',
      targetEntityType: 'ENCRYPTED_BACKUP',
      targetEntityId: bkp1.id,
      payload: { backupId: bkp1.id, backupRef: bkp1.backupRef, restoreMode: 'VERIFY_ONLY_STAGING' },
      justification: 'Scheduled quarterly disaster recovery restore drill'
    },
    sysAdmin.headers
  );
  assert.equal(restoreAppReq.status, 201);
  const restoreAppId = String((restoreAppReq.body?.data as { approval: { id: string } }).approval.id);

  // Self-approval blocked
  const selfApprove = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/governance/approvals/${restoreAppId}/decide`,
    { decision: 'APPROVED' },
    sysAdmin.headers
  );
  assert.equal(selfApprove.status, 403);

  // Owner2 approves
  const ownerApprove = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/governance/approvals/${restoreAppId}/decide`,
    { decision: 'APPROVED', decisionNotes: 'Authorized quarterly DR restore verification' },
    owner2.headers
  );
  assert.equal(ownerApprove.status, 200);

  // Execute verified restore
  const restoreExec = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/backups/${bkp1.id}/restore`,
    {
      approvalRequestId: restoreAppId,
      restoreMode: 'VERIFY_ONLY_STAGING',
      recoveryNotes: 'Verified DR drill executed against off-site artifact'
    },
    sysAdmin.headers
  );
  assert.equal(restoreExec.status, 200);
  const restoreData = restoreExec.body?.data as {
    rtoMet: boolean;
    sourceVerified: string;
    auditEntryId: string;
  };
  assert.equal(restoreData.rtoMet, true);
  assert.equal(restoreData.sourceVerified, 'OFFSITE_MIRROR_FS');
  assert.ok(restoreData.auditEntryId);

  // Replay of consumed approval must be rejected
  const replayRestore = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/backups/${bkp1.id}/restore`,
    {
      approvalRequestId: restoreAppId,
      restoreMode: 'VERIFY_ONLY_STAGING',
      recoveryNotes: 'Replay attempt must be blocked'
    },
    sysAdmin.headers
  );
  assert.equal(replayRestore.status, 403);

  // 14. RPO / RTO Posture reflects true state (2 verified, 1 failed -> DEGRADED, RPO+RTO compliant)
  const drPostureRes = await reqJson(baseUrl, 'GET', '/api/v1/backups/dr-posture', undefined, auditor.headers);
  assert.equal(drPostureRes.status, 200);
  const pFinal = drPostureRes.body?.data as {
    overallDrStatus: string;
    backupKeyConfigured: boolean;
    offsiteReplicationConfigured: boolean;
    rpoCompliant: boolean;
    rtoCompliant: boolean;
    counts: { verifiedBackupsCount: number; failedRestoreTestsCount: number; totalBackups: number };
  };
  assert.equal(pFinal.overallDrStatus, 'DEGRADED'); // Honest because 1 failed restore test exists
  assert.equal(pFinal.backupKeyConfigured, true);
  assert.equal(pFinal.offsiteReplicationConfigured, true);
  assert.equal(pFinal.rpoCompliant, true);
  assert.equal(pFinal.rtoCompliant, true);
  assert.equal(pFinal.counts.verifiedBackupsCount, 2);
  assert.equal(pFinal.counts.failedRestoreTestsCount, 1);

  // 15. Controlled Deployments & Rollback Registry
  // Production DEPLOYED without preDeployBackupRef -> 409
  const prodNoBackup = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/deployments',
    {
      releaseTag: 'central-v1.17.0-bad',
      systemCode: 'CENTRAL_CONTROL_PLANE',
      environment: 'PRODUCTION',
      gitCommitSha: 'abcdef123456',
      migrationCount: 15,
      status: 'DEPLOYED',
      releaseNotes: 'Must be rejected without verified pre-deploy backup'
    },
    sysAdmin.headers
  );
  assert.equal(prodNoBackup.status, 409);
  assert.equal(prodNoBackup.body?.code, 'PRODUCTION_DEPLOY_REQUIRES_VERIFIED_BACKUP');

  // Production DEPLOYED referencing tampered/failed backup -> 409
  const prodBadBackup = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/deployments',
    {
      releaseTag: 'central-v1.17.0-bad2',
      systemCode: 'CENTRAL_CONTROL_PLANE',
      environment: 'PRODUCTION',
      gitCommitSha: 'abcdef123456',
      migrationCount: 15,
      status: 'DEPLOYED',
      preDeployBackupRef: bkpTampered.backupRef,
      releaseNotes: 'Must be rejected with unverified backup'
    },
    sysAdmin.headers
  );
  assert.equal(prodBadBackup.status, 409);
  assert.equal(prodBadBackup.body?.code, 'PRODUCTION_DEPLOY_BACKUP_NOT_VERIFIED');

  // Create PLANNED production release, then promote to DEPLOYED using VERIFIED_SUCCESS backup
  const prodPlan = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/deployments',
    {
      releaseTag: 'central-v1.17.0',
      systemCode: 'CENTRAL_CONTROL_PLANE',
      environment: 'PRODUCTION',
      gitCommitSha: '17a2b3c4d5e6',
      migrationCount: 15,
      status: 'PLANNED',
      releaseNotes: 'Phase 17 Encrypted Backups, DR & Deployment Management release'
    },
    sysAdmin.headers
  );
  assert.equal(prodPlan.status, 201);
  const relId = String((prodPlan.body?.data as { release: { id: string } }).release.id);

  const prodPromote = await reqJson(
    baseUrl,
    'PATCH',
    `/api/v1/deployments/${relId}/status`,
    {
      status: 'DEPLOYED',
      preDeployBackupRef: bkp1.backupRef,
      verificationSummary: { testsPassed: 21, migrationsApplied: 15 }
    },
    sysAdmin.headers
  );
  assert.equal(prodPromote.status, 200);
  assert.equal((prodPromote.body?.data as { release: { status: string } }).release.status, 'DEPLOYED');

  // Controlled rollback records ROLLED_BACK on original and spawns active rollback release
  const rollbackRes = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/deployments/${relId}/rollback`,
    {
      rollbackReleaseTag: 'central-v1.16.0-rollback',
      targetGitCommitSha: '16a1b2c3d4e5',
      reason: 'Controlled rollback verification drill after smoke alert'
    },
    owner1.headers
  );
  assert.equal(rollbackRes.status, 200);
  const rbData = rollbackRes.body?.data as {
    rolledBackRelease: { status: string };
    activeRollbackRelease: { status: string; rolledBackFromId: string; releaseTag: string };
  };
  assert.equal(rbData.rolledBackRelease.status, 'ROLLED_BACK');
  assert.equal(rbData.activeRollbackRelease.status, 'DEPLOYED');
  assert.equal(rbData.activeRollbackRelease.rolledBackFromId, relId);

  // 16. Verify entire append-only SHA-256 audit chain remains 100% intact across all Phase 17 operations
  const chainVerify = await reqJson(baseUrl, 'GET', '/api/v1/audit/verify-chain', undefined, auditor.headers);
  assert.equal(chainVerify.status, 200);
  const chainData = chainVerify.body?.data as { valid: boolean; totalEntries: number };
  assert.equal(chainData.valid, true);
  assert.ok(chainData.totalEntries >= 10);
});

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { DeveloperRole } from '@prisma/client';
import { createCentralApp } from '../src/app';
import { getEnv } from '../src/config/env';
import { disconnectPrisma, getPrisma } from '../src/core/database/prisma';
import { hashPreAuthChallenge } from '../src/core/crypto/tokens';
import { resolveRuntimeSecretForInternalService } from '../src/modules/permissions/secretsVault.service';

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

test('1. 5-Role Least-Privilege RBAC, Dual-Approval Governance, DB Self-Approval Constraint & Managed Secrets Vault', async () => {
  const env = getEnv();
  const owner1Email = 'owner1@gbs-central.test';
  const owner1Pass = 'Q9#vB4!mR7$kL2@tW6';

  // Bootstrap Owner #1
  const boot = await reqJson(
    baseUrl, 'POST', '/api/v1/identity/bootstrap',
    { email: owner1Email, fullName: 'Primary Owner', password: owner1Pass },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner1 = await loginFullControl(owner1Email, owner1Pass);

  // Provision second DEVELOPER_OWNER + SECURITY_ADMIN + SYSTEM_ADMIN + BILLING_ADMIN + AUDITOR
  const provision = async (email: string, fullName: string, role: DeveloperRole, pass: string) => {
    const r = await reqJson(
      baseUrl, 'POST', '/api/v1/identity/developers',
      { email, fullName, role, password: pass },
      owner1.headers
    );
    assert.equal(r.status, 201, `Provisioning ${role} failed: ${JSON.stringify(r.body)}`);
    return loginFullControl(email, pass);
  };

  const owner2 = await provision('owner2@gbs-central.test', 'Co-Owner', 'DEVELOPER_OWNER', 'W8#nK3!pT6$zM9@vR4');
  const secAdmin = await provision('sec@gbs-central.test', 'Security Admin', 'SECURITY_ADMIN', 'X7#mP2!qV5$hL8@cD3');
  const sysAdmin = await provision('sys@gbs-central.test', 'System Admin', 'SYSTEM_ADMIN', 'Z6#tR9!wN4$bK7@fG2');
  const billAdmin = await provision('bill@gbs-central.test', 'Billing Admin', 'BILLING_ADMIN', 'H5#cL8!vM3$jP6@qS9');
  const auditor = await provision('aud@gbs-central.test', 'Lead Auditor', 'AUDITOR', 'N4#gW7!kR2$yT5@mB8');

  // 1a. RBAC Matrix endpoint works across all roles
  const matRes = await reqJson(baseUrl, 'GET', '/api/v1/governance/rbac-matrix', undefined, auditor.headers);
  assert.equal(matRes.status, 200);
  assert.equal(((matRes.body?.data as Record<string, unknown>).roles as string[]).length, 5);

  // 1b. AUDITOR is strictly read-only (403 on all writes)
  const audSecretWrite = await reqJson(
    baseUrl, 'POST', '/api/v1/governance/secrets',
    { secretKey: 'ILLEGAL_AUD_KEY', scope: 'PAYMENT', plaintextValue: 'SecretValue999!' },
    auditor.headers
  );
  assert.equal(audSecretWrite.status, 403);
  assert.equal(audSecretWrite.body?.code, 'PERMISSION_DENIED');

  const audApproveReq = await reqJson(
    baseUrl, 'POST', '/api/v1/governance/approvals',
    { actionType: 'DELETE_TENANT', targetEntityType: 'TENANT', targetEntityId: 't-1', payload: {}, justification: 'Auditor should not request approvals' },
    auditor.headers
  );
  assert.equal(audApproveReq.status, 403);

  // 1c. BILLING_ADMIN & SYSTEM_ADMIN cannot create secrets or promote roles (403)
  assert.equal(
    (await reqJson(
      baseUrl, 'POST', '/api/v1/governance/secrets',
      { secretKey: 'BILL_TRY', scope: 'PAYMENT', plaintextValue: 'SecretValue999!' },
      billAdmin.headers
    )).status,
    403
  );
  assert.equal(
    (await reqJson(
      baseUrl, 'PATCH', `/api/v1/governance/developers/${sysAdmin.id}/role`,
      { newRole: 'DEVELOPER_OWNER' },
      secAdmin.headers
    )).status,
    403
  );

  // 1d. Self-role change forbidden (403)
  const selfRole = await reqJson(
    baseUrl, 'PATCH', `/api/v1/governance/developers/${owner1.id}/role`,
    { newRole: 'AUDITOR' },
    owner1.headers
  );
  assert.equal(selfRole.status, 403);
  assert.equal(selfRole.body?.code, 'SELF_ROLE_CHANGE_FORBIDDEN');

  // 1e. SECURITY_ADMIN cannot suspend DEVELOPER_OWNER (403), CAN suspend SYSTEM_ADMIN (200 -> immediate 401 session kill!)
  const secSuspendOwner = await reqJson(
    baseUrl, 'PATCH', `/api/v1/governance/developers/${owner1.id}/status`,
    { newStatus: 'SUSPENDED', reason: 'Attempt over owner' },
    secAdmin.headers
  );
  assert.equal(secSuspendOwner.status, 403);
  assert.equal(secSuspendOwner.body?.code, 'INSUFFICIENT_PRIVILEGE_OVER_OWNER');

  const secSuspendSys = await reqJson(
    baseUrl, 'PATCH', `/api/v1/governance/developers/${sysAdmin.id}/status`,
    { newStatus: 'SUSPENDED', reason: 'Confirmed device loss incident' },
    secAdmin.headers
  );
  assert.equal(secSuspendSys.status, 200);
  // Suspended sysAdmin's live Bearer token is IMMEDIATELY dead!
  const sysMeAfterSuspend = await reqJson(baseUrl, 'GET', '/api/v1/identity/me', undefined, sysAdmin.headers);
  assert.equal(sysMeAfterSuspend.status, 401);

  // 1f. Dual-Approval Workflow: Promoting SECURITY_ADMIN -> DEVELOPER_OWNER
  // Without approval -> 403 DUAL_APPROVAL_REQUIRED
  const noApprovalPromote = await reqJson(
    baseUrl, 'PATCH', `/api/v1/governance/developers/${secAdmin.id}/role`,
    { newRole: 'DEVELOPER_OWNER' },
    owner1.headers
  );
  assert.equal(noApprovalPromote.status, 403);
  assert.equal(noApprovalPromote.body?.code, 'DUAL_APPROVAL_REQUIRED');

  // Owner #1 requests dual approval
  const appReq = await reqJson(
    baseUrl, 'POST', '/api/v1/governance/approvals',
    {
      actionType: 'PROMOTE_DEVELOPER_ROLE',
      targetEntityType: 'DEVELOPER_USER',
      targetEntityId: secAdmin.id,
      payload: { targetDeveloperId: secAdmin.id, newRole: 'DEVELOPER_OWNER' },
      justification: 'Board-approved promotion of Security Admin to Co-Owner.'
    },
    owner1.headers
  );
  assert.equal(appReq.status, 201);
  const approvalId = String(((appReq.body?.data as Record<string, unknown>).approval as Record<string, unknown>).id);

  // Owner #1 tries to self-approve -> 403 SELF_APPROVAL_FORBIDDEN
  const selfApprove = await reqJson(
    baseUrl, 'POST', `/api/v1/governance/approvals/${approvalId}/decide`,
    { decision: 'APPROVED', decisionNotes: 'Trying self approval' },
    owner1.headers
  );
  assert.equal(selfApprove.status, 403);
  assert.equal(selfApprove.body?.code, 'SELF_APPROVAL_FORBIDDEN');

  // Verify PostgreSQL CHECK constraint ALSO blocks self-approval directly at DB layer!
  await assert.rejects(
    () =>
      prisma.$executeRawUnsafe(
        `UPDATE approval_requests SET "approverId" = "requesterId" WHERE id = $1::uuid`,
        approvalId
      ),
    /approval_requests_no_self_approval_chk/i
  );

  // Owner #2 approves cleanly -> 200 OK
  const owner2Approve = await reqJson(
    baseUrl, 'POST', `/api/v1/governance/approvals/${approvalId}/decide`,
    { decision: 'APPROVED', decisionNotes: 'Verified board authorization.' },
    owner2.headers
  );
  assert.equal(owner2Approve.status, 200);

  // Execute promotion with tampered target -> 403 APPROVAL_SCOPE_MISMATCH
  const tamperedPromote = await reqJson(
    baseUrl, 'PATCH', `/api/v1/governance/developers/${billAdmin.id}/role`,
    { newRole: 'DEVELOPER_OWNER', approvalRequestId: approvalId },
    owner1.headers
  );
  assert.equal(tamperedPromote.status, 403);
  assert.equal(tamperedPromote.body?.code, 'APPROVAL_SCOPE_MISMATCH');

  // Execute exact approved promotion -> 200 OK
  const promoteOk = await reqJson(
    baseUrl, 'PATCH', `/api/v1/governance/developers/${secAdmin.id}/role`,
    { newRole: 'DEVELOPER_OWNER', approvalRequestId: approvalId },
    owner1.headers
  );
  assert.equal(promoteOk.status, 200);
  assert.equal((promoteOk.body?.data as Record<string, unknown>).newRole, 'DEVELOPER_OWNER');

  // Replaying consumed approval -> 403 APPROVAL_NOT_GRANTED
  const replayPromote = await reqJson(
    baseUrl, 'PATCH', `/api/v1/governance/developers/${secAdmin.id}/role`,
    { newRole: 'DEVELOPER_OWNER', approvalRequestId: approvalId },
    owner1.headers
  );
  assert.equal(replayPromote.status, 403);

  // 1g. Managed Secrets Vault: Zero Plaintext Leak + Rotation + Critical Dual-Approval + Revocation
  const paySecretRaw = 'sk_live_gbs_paystack_998877665544332211';
  const backupSecretRaw = 'bkp_master_aes_key_112233445566778899';

  const createPaySec = await reqJson(
    baseUrl, 'POST', '/api/v1/governance/secrets',
    { secretKey: 'PAYSTACK_LIVE_WEBHOOK_SECRET', scope: 'PAYMENT', plaintextValue: paySecretRaw, description: 'Paystack webhook HMAC' },
    owner1.headers
  );
  assert.equal(createPaySec.status, 201);
  assert.ok(!JSON.stringify(createPaySec.body).includes(paySecretRaw), 'API MUST NEVER echo plaintext secret!');

  const createBkpSec = await reqJson(
    baseUrl, 'POST', '/api/v1/governance/secrets',
    { secretKey: 'BACKUP_MASTER_KEY', scope: 'BACKUP', plaintextValue: backupSecretRaw, description: 'Off-site encrypted backup KEK' },
    owner1.headers
  );
  assert.equal(createBkpSec.status, 201);

  // Auditor lists metadata -> 200 OK, ZERO plaintext values leaked!
  const listSec = await reqJson(baseUrl, 'GET', '/api/v1/governance/secrets', undefined, auditor.headers);
  assert.equal(listSec.status, 200);
  const listJson = JSON.stringify(listSec.body);
  assert.ok(!listJson.includes(paySecretRaw) && !listJson.includes(backupSecretRaw), 'Secrets list MUST NEVER leak plaintext!');

  // DB ciphertext verification + internal RAM decryptor verification
  const rawDbSec = await prisma.managedSecret.findUnique({ where: { secretKey: 'PAYSTACK_LIVE_WEBHOOK_SECRET' } });
  assert.ok(rawDbSec && rawDbSec.encryptedValue !== paySecretRaw);
  const resolvedV1 = await resolveRuntimeSecretForInternalService('PAYSTACK_LIVE_WEBHOOK_SECRET');
  assert.equal(resolvedV1?.value, paySecretRaw);
  assert.equal(resolvedV1?.version, 1);

  // Rotating BACKUP (critical scope) without dual approval -> 403 DUAL_APPROVAL_REQUIRED
  const unapprovedRot = await reqJson(
    baseUrl, 'POST', '/api/v1/governance/secrets/BACKUP_MASTER_KEY/rotate',
    { newPlaintextValue: 'bkp_master_aes_key_v2_rotated_999999' },
    owner1.headers
  );
  assert.equal(unapprovedRot.status, 403);
  assert.equal(unapprovedRot.body?.code, 'DUAL_APPROVAL_REQUIRED');

  // Dual-approved rotation of critical BACKUP_MASTER_KEY succeeds (version 1 -> 2)
  const rotApp = await reqJson(
    baseUrl, 'POST', '/api/v1/governance/approvals',
    {
      actionType: 'ROTATE_CRITICAL_SECRET',
      targetEntityType: 'MANAGED_SECRET',
      targetEntityId: 'BACKUP_MASTER_KEY',
      payload: { secretKey: 'BACKUP_MASTER_KEY', scope: 'BACKUP' },
      justification: 'Quarterly scheduled backup encryption key rotation.'
    },
    owner1.headers
  );
  const rotAppId = String(((rotApp.body?.data as Record<string, unknown>).approval as Record<string, unknown>).id);
  await reqJson(baseUrl, 'POST', `/api/v1/governance/approvals/${rotAppId}/decide`, { decision: 'APPROVED' }, owner2.headers);

  const rotatedBkp = await reqJson(
    baseUrl, 'POST', '/api/v1/governance/secrets/BACKUP_MASTER_KEY/rotate',
    { newPlaintextValue: 'bkp_master_aes_key_v2_rotated_999999', approvalRequestId: rotAppId },
    owner1.headers
  );
  assert.equal(rotatedBkp.status, 200);
  const resolvedBkpV2 = await resolveRuntimeSecretForInternalService('BACKUP_MASTER_KEY');
  assert.equal(resolvedBkpV2?.value, 'bkp_master_aes_key_v2_rotated_999999');
  assert.equal(resolvedBkpV2?.version, 2);

  // Revoking PAYSTACK secret immediately invalidates internal resolver
  const revPay = await reqJson(baseUrl, 'DELETE', '/api/v1/governance/secrets/PAYSTACK_LIVE_WEBHOOK_SECRET', undefined, owner1.headers);
  assert.equal(revPay.status, 200);
  assert.equal(await resolveRuntimeSecretForInternalService('PAYSTACK_LIVE_WEBHOOK_SECRET'), null);
});

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createCentralApp } from '../src/app';
import { getEnv } from '../src/config/env';
import { disconnectPrisma, getPrisma } from '../src/core/database/prisma';
import {
  hashPasswordArgon2id,
  validateDeveloperPasswordStrength,
  verifyPasswordArgon2id
} from '../src/core/crypto/argon2';
import { hashPreAuthChallenge } from '../src/core/crypto/tokens';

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
    if (eq > 0) {
      out[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
    }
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

async function resetCentralTestDb() {
  await prisma.authSecurityEvent.deleteMany();
  await prisma.developerRecoveryCode.deleteMany();
  await prisma.developerSession.deleteMany();
  await prisma.preAuthChallenge.deleteMany();
  await prisma.developerUser.deleteMany();
}

before(async () => {
  await resetCentralTestDb();
  const app = createCentralApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (server) {
    await new Promise<void>((r) => server.close(() => r()));
  }
  await resetCentralTestDb();
  await disconnectPrisma();
});

test('1. Argon2id RFC 9106 hashing, constant-time verify & strong password policy', async () => {
  assert.equal(validateDeveloperPasswordStrength('Short1!').valid, false);
  assert.equal(validateDeveloperPasswordStrength('owner.name@gbs.test1!A', 'owner.name@gbs.test').valid, false);
  assert.equal(validateDeveloperPasswordStrength('MyWeakPassword2026!').valid, false);
  assert.equal(validateDeveloperPasswordStrength('K9#vQ2!mZ8$pL4@rT7').valid, true);

  const hash1 = await hashPasswordArgon2id('K9#vQ2!mZ8$pL4@rT7');
  const hash2 = await hashPasswordArgon2id('K9#vQ2!mZ8$pL4@rT7');
  assert.match(hash1, /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
  assert.notEqual(hash1, hash2, 'Salts must be unique per hash');
  assert.equal(await verifyPasswordArgon2id('K9#vQ2!mZ8$pL4@rT7', hash1), true);
  assert.equal(await verifyPasswordArgon2id('K9#vQ2!mZ8$pL4@rT8', hash1), false);
});

test('2. Health check verifies real PostgreSQL connectivity', async () => {
  const res = await reqJson(baseUrl, 'GET', '/api/v1/health');
  assert.equal(res.status, 200);
  const data = res.body?.data as Record<string, unknown>;
  assert.equal(data.database, 'CONNECTED');
  assert.ok(Number(data.phase) >= 3);
});

test('3. Zero-hardcoded one-time owner bootstrap, password-only block, full multi-stage session, CSRF & refresh rotation replay kill', async () => {
  const env = getEnv();
  const bootstrapTok = env.INITIAL_BOOTSTRAP_TOKEN || '';
  assert.ok(bootstrapTok.length >= 24);

  const ownerEmail = 'owner.alpha@gbs-central.test';
  const ownerPass = 'V7#xR9!qM2$nK5@wD8';

  // 3a. Wrong bootstrap token -> 403
  const badBoot = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: ownerEmail, fullName: 'Central Owner', password: ownerPass },
    { 'X-Bootstrap-Token': 'wrong-bootstrap-token-0000000000' }
  );
  assert.equal(badBoot.status, 403);
  assert.equal(badBoot.body?.code, 'INVALID_BOOTSTRAP_TOKEN');

  // 3b. Valid one-time bootstrap -> 201 + 10 single-use recovery codes + Argon2id hash in DB
  const bootRes = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: ownerEmail, fullName: 'Central Owner', password: ownerPass },
    { 'X-Bootstrap-Token': bootstrapTok }
  );
  assert.equal(bootRes.status, 201);
  const bootData = bootRes.body?.data as Record<string, unknown>;
  const recoveryCodes = bootData.emergencyRecoveryCodes as string[];
  assert.equal(recoveryCodes.length, 10);

  const dbOwner = await prisma.developerUser.findUnique({ where: { email: ownerEmail } });
  assert.ok(dbOwner);
  assert.match(dbOwner.passwordHash, /^\$argon2id\$v=19\$/);
  assert.notEqual(dbOwner.passwordHash, ownerPass);

  // 3c. Second bootstrap attempt -> permanently closed 409
  const dupBoot = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'attacker@gbs-central.test', fullName: 'Attacker', password: ownerPass },
    { 'X-Bootstrap-Token': bootstrapTok }
  );
  assert.equal(dupBoot.status, 409);
  assert.equal(dupBoot.body?.code, 'BOOTSTRAP_ALREADY_COMPLETED');

  // 3d. Step 1 identify returns PreAuthChallenge (NOT a session)
  const step1 = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', {
    email: ownerEmail,
    password: ownerPass
  });
  assert.equal(step1.status, 200);
  const s1Data = step1.body?.data as Record<string, unknown>;
  assert.equal(s1Data.passwordOnlyLoginPermitted, false);
  const challengeToken1 = String(s1Data.challengeToken);
  assert.ok(challengeToken1.length > 30);

  // 3e. Password-only FULL_CONTROL attempt MUST be blocked 403!
  const blockedFull = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/complete', {
    challengeToken: challengeToken1,
    allowEnrollmentRestrictedSession: false
  });
  assert.equal(blockedFull.status, 403);
  assert.equal(blockedFull.body?.code, 'ADDITIONAL_VERIFICATION_REQUIRED');

  // 3f. Enrollment-only restricted session cannot access privileged /developers route (403)
  const enrollSession = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/complete', {
    challengeToken: challengeToken1,
    allowEnrollmentRestrictedSession: true
  });
  assert.equal(enrollSession.status, 200);
  const enrollData = enrollSession.body?.data as Record<string, unknown>;
  assert.equal(enrollData.sessionScope, 'ENROLLMENT_ONLY');
  const blockedDevs = await reqJson(baseUrl, 'GET', '/api/v1/identity/developers', undefined, {
    Authorization: `Bearer ${String(enrollData.accessToken)}`
  });
  assert.equal(blockedDevs.status, 403);
  assert.equal(blockedDevs.body?.code, 'ENROLLMENT_COMPLETION_REQUIRED');

  // 3g. Complete all multi-stage verifications (simulating Phase 4 camera + passkey + TOTP stamps) -> FULL_CONTROL session
  const step1Full = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', {
    email: ownerEmail,
    password: ownerPass
  });
  const chTokFull = String((step1Full.body?.data as Record<string, unknown>).challengeToken);
  const now = new Date();
  await prisma.preAuthChallenge.update({
    where: { challengeTokenHash: hashPreAuthChallenge(chTokFull) },
    data: { cameraVerifiedAt: now, passkeyVerifiedAt: now, mfaVerifiedAt: now }
  });

  const fullLogin = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/complete', {
    challengeToken: chTokFull
  });
  assert.equal(fullLogin.status, 200);
  const fullData = fullLogin.body?.data as Record<string, unknown>;
  assert.equal(fullData.sessionScope, 'FULL_CONTROL');
  const setCookieRaw = String(fullLogin.headers['set-cookie']);
  assert.ok(setCookieRaw.includes('HttpOnly'), 'Refresh cookie must be HttpOnly');
  assert.ok(/SameSite=Strict/i.test(setCookieRaw), 'Refresh cookie must be SameSite=Strict');

  const refreshV1 = fullLogin.cookies.gbs_central_refresh;
  const csrfV1 = fullLogin.cookies.gbs_central_csrf;
  assert.ok(refreshV1 && csrfV1);

  // 3h. Refresh WITHOUT CSRF header -> strict 403
  const noCsrf = await reqJson(baseUrl, 'POST', '/api/v1/identity/session/refresh', undefined, {
    Cookie: `gbs_central_refresh=${refreshV1}; gbs_central_csrf=${csrfV1}`
  });
  assert.equal(noCsrf.status, 403);
  assert.equal(noCsrf.body?.code, 'CSRF_VALIDATION_FAILED');

  // 3i. Refresh WITH valid CSRF + cookie -> rotates token cleanly
  const rotated = await reqJson(baseUrl, 'POST', '/api/v1/identity/session/refresh', undefined, {
    Cookie: `gbs_central_refresh=${refreshV1}; gbs_central_csrf=${csrfV1}`,
    'X-CSRF-Token': csrfV1
  });
  assert.equal(rotated.status, 200);
  const rotData = rotated.body?.data as Record<string, unknown>;
  const accessV2 = String(rotData.accessToken);
  const refreshV2 = rotated.cookies.gbs_central_refresh;
  const csrfV2 = rotated.cookies.gbs_central_csrf;
  assert.notEqual(refreshV2, refreshV1);

  // Verify accessV2 works before replay attack
  const meOk = await reqJson(baseUrl, 'GET', '/api/v1/identity/me', undefined, {
    Authorization: `Bearer ${accessV2}`
  });
  assert.equal(meOk.status, 200);

  // 3j. REPLAY ATTACK: attacker reuses rotated refreshV1 -> 401 AND kills ENTIRE family (including accessV2!)
  const replay = await reqJson(baseUrl, 'POST', '/api/v1/identity/session/refresh', undefined, {
    Cookie: `gbs_central_refresh=${refreshV1}; gbs_central_csrf=${csrfV2}`,
    'X-CSRF-Token': csrfV2
  });
  assert.equal(replay.status, 401);
  assert.equal(replay.body?.code, 'SESSION_COMPROMISED_FAMILY_REVOKED');

  const meAfterKill = await reqJson(baseUrl, 'GET', '/api/v1/identity/me', undefined, {
    Authorization: `Bearer ${accessV2}`
  });
  assert.equal(meAfterKill.status, 401);
  assert.equal(meAfterKill.body?.code, 'SESSION_REVOKED_OR_EXPIRED');

  const reuseEvt = await prisma.authSecurityEvent.findFirst({
    where: { eventType: 'REFRESH_TOKEN_REUSE_DETECTED' }
  });
  assert.ok(reuseEvt, 'CRITICAL refresh-token reuse security event must be recorded');
  assert.equal(reuseEvt.severity, 'CRITICAL');
});

test('4. Multi-developer RBAC isolation, 2-attempt early security alert, 5-attempt lockout & single-use emergency recovery', async () => {
  const ownerEmail = 'owner.alpha@gbs-central.test';
  const ownerPass = 'V7#xR9!qM2$nK5@wD8';

  // Issue fresh FULL_CONTROL owner session
  const s1 = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', { email: ownerEmail, password: ownerPass });
  const tok = String((s1.body?.data as Record<string, unknown>).challengeToken);
  const now = new Date();
  await prisma.preAuthChallenge.update({
    where: { challengeTokenHash: hashPreAuthChallenge(tok) },
    data: { cameraVerifiedAt: now, passkeyVerifiedAt: now, mfaVerifiedAt: now }
  });
  const ownerLogin = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/complete', { challengeToken: tok });
  const ownerAccess = String((ownerLogin.body?.data as Record<string, unknown>).accessToken);
  const ownerCsrf = ownerLogin.cookies.gbs_central_csrf;
  const ownerCookie = `gbs_central_refresh=${ownerLogin.cookies.gbs_central_refresh}; gbs_central_csrf=${ownerCsrf}`;

  // Provision individual AUDITOR identity
  const auditorEmail = 'auditor.one@gbs-central.test';
  const auditorPass = 'P4$tN8!wQ3#zL6@mX2';
  const createdAud = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/developers',
    { email: auditorEmail, fullName: 'Compliance Auditor', role: 'AUDITOR', password: auditorPass },
    { Authorization: `Bearer ${ownerAccess}`, Cookie: ownerCookie, 'X-CSRF-Token': ownerCsrf }
  );
  assert.equal(createdAud.status, 201);
  const audRecoveryCodes = ((createdAud.body?.data as Record<string, unknown>).emergencyRecoveryCodes) as string[];
  assert.equal(audRecoveryCodes.length, 10);

  // Full login for Auditor -> can read /developers (200) but CANNOT create developers (403)
  const audS1 = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', { email: auditorEmail, password: auditorPass });
  const audTok = String((audS1.body?.data as Record<string, unknown>).challengeToken);
  await prisma.preAuthChallenge.update({
    where: { challengeTokenHash: hashPreAuthChallenge(audTok) },
    data: { cameraVerifiedAt: now, passkeyVerifiedAt: now, mfaVerifiedAt: now }
  });
  const audLogin = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/complete', { challengeToken: audTok });
  const audAccess = String((audLogin.body?.data as Record<string, unknown>).accessToken);
  const audCsrf = audLogin.cookies.gbs_central_csrf;
  const audCookie = `gbs_central_refresh=${audLogin.cookies.gbs_central_refresh}; gbs_central_csrf=${audCsrf}`;

  const audRead = await reqJson(baseUrl, 'GET', '/api/v1/identity/developers', undefined, {
    Authorization: `Bearer ${audAccess}`
  });
  assert.equal(audRead.status, 200);

  const audEscalate = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/developers',
    { email: 'rogue@gbs-central.test', fullName: 'Rogue', role: 'DEVELOPER_OWNER', password: 'Z9#kL4!mP7$qW2@rT6' },
    { Authorization: `Bearer ${audAccess}`, Cookie: audCookie, 'X-CSRF-Token': audCsrf }
  );
  assert.equal(audEscalate.status, 403);
  assert.equal(audEscalate.body?.code, 'INSUFFICIENT_DEVELOPER_PRIVILEGES');

  // 2-attempt early security monitoring alert -> 5-attempt lockout (423)
  const fail1 = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', { email: auditorEmail, password: 'WrongPassword1!A' });
  assert.equal(fail1.status, 401);
  const fail2 = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', { email: auditorEmail, password: 'WrongPassword2!A' });
  assert.equal(fail2.status, 401);

  const earlyAlert = await prisma.authSecurityEvent.findFirst({
    where: { attemptedEmail: auditorEmail, eventType: 'FAILED_LOGIN_2X_EARLY_ALERT' }
  });
  assert.ok(earlyAlert, '2 failed attempts MUST generate an early security monitoring event');
  assert.equal(earlyAlert.severity, 'HIGH');

  await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', { email: auditorEmail, password: 'WrongPassword3!A' });
  await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', { email: auditorEmail, password: 'WrongPassword4!A' });
  const fail5 = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', { email: auditorEmail, password: 'WrongPassword5!A' });
  assert.equal(fail5.status, 423);
  assert.equal(fail5.body?.code, 'DEVELOPER_ACCOUNT_LOCKED');

  // Single-use emergency recovery unlocks account, sets new password, revokes prior sessions!
  const newAudPass = 'R6#hT9!vB3$cN5@yK8';
  const recOk = await reqJson(baseUrl, 'POST', '/api/v1/identity/recovery/execute', {
    email: auditorEmail,
    recoveryCode: audRecoveryCodes[0],
    newPassword: newAudPass
  });
  assert.equal(recOk.status, 200);
  assert.equal((recOk.body?.data as Record<string, unknown>).remainingRecoveryCodes, 9);

  // Prior auditor access token must be immediately dead after emergency recovery
  const oldAudMe = await reqJson(baseUrl, 'GET', '/api/v1/identity/me', undefined, {
    Authorization: `Bearer ${audAccess}`
  });
  assert.equal(oldAudMe.status, 401);

  // Replaying same single-use recovery code -> strict 401
  const recReplay = await reqJson(baseUrl, 'POST', '/api/v1/identity/recovery/execute', {
    email: auditorEmail,
    recoveryCode: audRecoveryCodes[0],
    newPassword: 'X8#mQ2!pR5$tW9@nL3'
  });
  assert.equal(recReplay.status, 401);

  // New password works cleanly on Step 1 identify
  const recoveredStep1 = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', {
    email: auditorEmail,
    password: newAudPass
  });
  assert.equal(recoveredStep1.status, 200);

  // Logout immediately revokes owner session
  const logoutRes = await reqJson(baseUrl, 'POST', '/api/v1/identity/logout', undefined, {
    Authorization: `Bearer ${ownerAccess}`,
    Cookie: ownerCookie,
    'X-CSRF-Token': ownerCsrf
  });
  assert.equal(logoutRes.status, 200);
  const ownerAfterLogout = await reqJson(baseUrl, 'GET', '/api/v1/identity/me', undefined, {
    Authorization: `Bearer ${ownerAccess}`
  });
  assert.equal(ownerAfterLogout.status, 401);
});

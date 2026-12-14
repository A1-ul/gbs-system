import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { createCentralApp } from '../src/app';
import { getEnv, resetEnvCacheForTest } from '../src/config/env';
import { disconnectPrisma, getPrisma } from '../src/core/database/prisma';
import { decryptSecretAtRest, encryptSecretAtRest } from '../src/core/crypto/encryption';
import { generateTotpCodeForCounter } from '../src/modules/webauthn-mfa/totp.util';
import { completeGoogleOidcCallback, startGoogleOidcSignIn } from '../src/modules/webauthn-mfa/googleOidc.service';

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

// Generate synthetic real JPEG camera test frames via Sharp (zero real face images stored in repo!)
async function buildSharpTestFrame(kind: 'CRISP_CENTERED' | 'PITCH_DARK' | 'BLURRY' | 'TINY'): Promise<string> {
  const width = kind === 'TINY' ? 120 : 640;
  const height = kind === 'TINY' ? 90 : 480;
  const rgb = Buffer.alloc(width * height * 3);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 3;
      if (kind === 'PITCH_DARK') {
        rgb[idx] = 8; rgb[idx + 1] = 8; rgb[idx + 2] = 10;
      } else {
        // Soft background wall + high-frequency crisp centered subject features (eyes/glasses/collar contrast pattern)
        const nx = (x - width / 2) / (width * 0.22);
        const ny = (y - height * 0.48) / (height * 0.30);
        const inSubject = nx * nx + ny * ny <= 1.0;
        let v = 155 + Math.round(Math.sin(x * 0.02) * 8);
        if (inSubject) {
          // Sharp facial-like structural contrast bands in center ROI
          const detail = ((Math.floor(x / 6) + Math.floor(y / 6)) % 2 === 0 ? 42 : -38);
          const featureBand = Math.abs(ny + 0.15) < 0.16 && Math.abs(nx) < 0.65 ? -45 : 0;
          v = Math.max(25, Math.min(235, 138 + detail + featureBand));
        }
        rgb[idx] = v; rgb[idx + 1] = Math.max(20, v - 6); rgb[idx + 2] = Math.max(20, v - 12);
      }
    }
  }

  let pipeline = sharp(rgb, { raw: { width, height, channels: 3 } });
  if (kind === 'BLURRY') {
    pipeline = pipeline.blur(18);
  }
  const jpg = await pipeline.jpeg({ quality: 90 }).toBuffer();
  return `data:image/jpeg;base64,${jpg.toString('base64')}`;
}

// Minimal canonical CBOR encoder for constructing a genuine FIDO2 ES256 virtual authenticator in test
function cborUint(major: number, val: number): Buffer {
  const m = major << 5;
  if (val < 24) return Buffer.from([m | val]);
  if (val < 256) return Buffer.from([m | 24, val]);
  const b = Buffer.alloc(3);
  b[0] = m | 25;
  b.writeUInt16BE(val, 1);
  return b;
}
function cborInt(n: number): Buffer {
  return n >= 0 ? cborUint(0, n) : cborUint(1, -1 - n);
}
function cborBytes(buf: Buffer): Buffer {
  return Buffer.concat([cborUint(2, buf.length), buf]);
}
function cborText(str: string): Buffer {
  const b = Buffer.from(str, 'utf8');
  return Buffer.concat([cborUint(3, b.length), b]);
}
function cborMap(entries: Array<[Buffer, Buffer]>): Buffer {
  return Buffer.concat([cborUint(5, entries.length), ...entries.flat()]);
}

function createVirtualEs256Authenticator(rpId: string, origin: string) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const xBytes = Buffer.from(jwk.x, 'base64url');
  const yBytes = Buffer.from(jwk.y, 'base64url');
  const credentialIdBuf = crypto.randomBytes(32);
  const credentialIdB64Url = credentialIdBuf.toString('base64url');
  const rpIdHash = crypto.createHash('sha256').update(rpId).digest();

  // COSE EC2 P-256 key map: {1:2, 3:-7, -1:1, -2:x, -3:y}
  const cosePublicKey = cborMap([
    [cborInt(1), cborInt(2)],
    [cborInt(3), cborInt(-7)],
    [cborInt(-1), cborInt(1)],
    [cborInt(-2), cborBytes(xBytes)],
    [cborInt(-3), cborBytes(yBytes)]
  ]);

  let signCount = 0;

  return {
    credentialId: credentialIdB64Url,
    createRegistrationResponse(challenge: string) {
      const aaguid = Buffer.alloc(16, 0);
      const credIdLen = Buffer.alloc(2);
      credIdLen.writeUInt16BE(credentialIdBuf.length, 0);
      const flags = 0x01 | 0x04 | 0x40; // UP | UV | AT
      const counterBuf = Buffer.alloc(4);
      counterBuf.writeUInt32BE(0, 0);
      const authData = Buffer.concat([rpIdHash, Buffer.from([flags]), counterBuf, aaguid, credIdLen, credentialIdBuf, cosePublicKey]);
      const attestationObj = cborMap([
        [cborText('fmt'), cborText('none')],
        [cborText('attStmt'), cborMap([])],
        [cborText('authData'), cborBytes(authData)]
      ]);
      const clientDataJSON = Buffer.from(
        JSON.stringify({ type: 'webauthn.create', challenge, origin, crossOrigin: false }),
        'utf8'
      );
      return {
        id: credentialIdB64Url,
        rawId: credentialIdB64Url,
        type: 'public-key',
        response: {
          attestationObject: attestationObj.toString('base64url'),
          clientDataJSON: clientDataJSON.toString('base64url'),
          transports: ['internal']
        },
        clientExtensionResults: {}
      };
    },
    createAssertionResponse(challenge: string, overrideCounter?: number) {
      signCount = overrideCounter !== undefined ? overrideCounter : signCount + 1;
      const flags = 0x01 | 0x04; // UP | UV
      const counterBuf = Buffer.alloc(4);
      counterBuf.writeUInt32BE(signCount, 0);
      const authenticatorData = Buffer.concat([rpIdHash, Buffer.from([flags]), counterBuf]);
      const clientDataJSON = Buffer.from(
        JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false }),
        'utf8'
      );
      const clientDataHash = crypto.createHash('sha256').update(clientDataJSON).digest();
      const signature = crypto.sign('sha256', Buffer.concat([authenticatorData, clientDataHash]), privateKey);
      return {
        id: credentialIdB64Url,
        rawId: credentialIdB64Url,
        type: 'public-key',
        response: {
          authenticatorData: authenticatorData.toString('base64url'),
          clientDataJSON: clientDataJSON.toString('base64url'),
          signature: signature.toString('base64url')
        },
        clientExtensionResults: {}
      };
    }
  };
}

let server: http.Server;
let baseUrl = '';
const prisma = getPrisma();

async function resetCentralTestDb() {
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

before(async () => {
  await resetCentralTestDb();
  const app = createCentralApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (server) await new Promise<void>((r) => server.close(() => r()));
  await resetCentralTestDb();
  await disconnectPrisma();
});

test('1. AES-256-GCM at-rest encryption enforces AAD binding & detects ciphertext tampering', () => {
  const blob = encryptSecretAtRest('SUPER_SECRET_TOTP_SEED', 'totp:dev-1');
  assert.equal(decryptSecretAtRest(blob, 'totp:dev-1'), 'SUPER_SECRET_TOTP_SEED');
  assert.throws(() => decryptSecretAtRest(blob, 'totp:dev-2'), 'Wrong AAD must fail decryption');
  const tampered = { ...blob, ciphertext: Buffer.from('tampered').toString('base64') };
  assert.throws(() => decryptSecretAtRest(tampered, 'totp:dev-1'), 'Tampered ciphertext must fail GCM tag');
});

test('2. Full 6-Step Developer Authentication: Consented Camera Quality + Real FIDO2 ES256 Passkey + Replay-Proof TOTP MFA', async () => {
  const env = getEnv();
  const ownerEmail = 'owner.phase4@gbs-central.test';
  const ownerPass = 'M8#vK4!qR9$pL2@wT6';

  // Bootstrap initial owner
  const boot = await reqJson(
    baseUrl, 'POST', '/api/v1/identity/bootstrap',
    { email: ownerEmail, fullName: 'Phase 4 Owner', password: ownerPass, allowedGoogleEmail: ownerEmail },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);

  // Obtain ENROLLMENT_ONLY session to enroll Passkey + TOTP MFA
  const s1Enroll = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', { email: ownerEmail, password: ownerPass });
  assert.equal(s1Enroll.status, 200);
  const enrollLogin = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/complete', {
    challengeToken: String((s1Enroll.body?.data as Record<string, unknown>).challengeToken),
    allowEnrollmentRestrictedSession: true
  });
  assert.equal(enrollLogin.status, 200);
  const enrollAccess = String((enrollLogin.body?.data as Record<string, unknown>).accessToken);
  const enrollCsrf = enrollLogin.cookies.gbs_central_csrf;
  const enrollHeaders = {
    Authorization: `Bearer ${enrollAccess}`,
    Cookie: `gbs_central_refresh=${enrollLogin.cookies.gbs_central_refresh}; gbs_central_csrf=${enrollCsrf}`,
    'X-CSRF-Token': enrollCsrf
  };

  // 2a. Enroll genuine RFC 6238 TOTP MFA (encrypted at rest!)
  const totpStart = await reqJson(baseUrl, 'POST', '/api/v1/auth/mfa/totp/enroll/start', undefined, enrollHeaders);
  assert.equal(totpStart.status, 200);
  const totpStartData = totpStart.body?.data as Record<string, string>;
  const secretBase32 = totpStartData.secretBase32;
  assert.ok(totpStartData.otpauthUri.startsWith('otpauth://totp/'));

  // Verify DB does NOT store plaintext secret
  const dbMfaRow = await prisma.developerMfaMethod.findUnique({ where: { id: totpStartData.mfaMethodId } });
  assert.ok(dbMfaRow && dbMfaRow.encryptedSecret !== secretBase32);

  // Confirm with wrong code -> 401
  const badTotpConfirm = await reqJson(
    baseUrl, 'POST', '/api/v1/auth/mfa/totp/enroll/confirm',
    { mfaMethodId: totpStartData.mfaMethodId, code: '000000' },
    enrollHeaders
  );
  assert.equal(badTotpConfirm.status, 401);

  // Confirm with valid step - 1 code (so step 0 is fresh for login verification right after!)
  const baseCounter = Math.floor(Date.now() / 1000 / 30);
  const confirmCode = generateTotpCodeForCounter(secretBase32, baseCounter - 1);
  const totpConfirm = await reqJson(
    baseUrl, 'POST', '/api/v1/auth/mfa/totp/enroll/confirm',
    { mfaMethodId: totpStartData.mfaMethodId, code: confirmCode },
    enrollHeaders
  );
  assert.equal(totpConfirm.status, 200);

  // 2b. Register genuine FIDO2 ES256 WebAuthn Passkey
  const virtualAuth = createVirtualEs256Authenticator(env.WEBAUTHN_RP_ID, env.WEBAUTHN_ORIGIN);
  const regOptRes = await reqJson(baseUrl, 'POST', '/api/v1/auth/webauthn/register/options', undefined, enrollHeaders);
  assert.equal(regOptRes.status, 200);
  const regOptData = regOptRes.body?.data as { ceremonyId: string; options: { challenge: string } };
  const regResponse = virtualAuth.createRegistrationResponse(regOptData.options.challenge);

  const regVerifyRes = await reqJson(
    baseUrl, 'POST', '/api/v1/auth/webauthn/register/verify',
    { ceremonyId: regOptData.ceremonyId, deviceLabel: 'YubiKey 5C NFC', response: regResponse },
    enrollHeaders
  );
  assert.equal(regVerifyRes.status, 201);

  // Now run the FULL 6-STEP DEVELOPER AUTHENTICATION SEQUENCE!
  // STEP 1: Account Identification + Argon2id
  const step1 = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/identify', { email: ownerEmail, password: ownerPass });
  assert.equal(step1.status, 200);
  const chToken = String((step1.body?.data as Record<string, unknown>).challengeToken);

  // STEP 2 & 3: Consented Camera Quality Gate
  const crispFrame = await buildSharpTestFrame('CRISP_CENTERED');
  const darkFrame = await buildSharpTestFrame('PITCH_DARK');
  const blurryFrame = await buildSharpTestFrame('BLURRY');
  const tinyFrame = await buildSharpTestFrame('TINY');

  // Missing explicit consent -> 400
  const noConsent = await reqJson(baseUrl, 'POST', '/api/v1/auth/camera/verify', {
    challengeToken: chToken, imageDataUrl: crispFrame, explicitConsentGranted: false
  });
  assert.equal(noConsent.status, 400);
  assert.equal(noConsent.body?.code, 'EXPLICIT_CAMERA_CONSENT_REQUIRED');

  // Pitch dark / obstructed -> 422 IMAGE UNCLEAR - PLEASE RETAKE
  const darkRes = await reqJson(baseUrl, 'POST', '/api/v1/auth/camera/verify', {
    challengeToken: chToken, imageDataUrl: darkFrame, explicitConsentGranted: true
  });
  assert.equal(darkRes.status, 422);
  assert.equal(darkRes.body?.message, 'IMAGE UNCLEAR - PLEASE RETAKE');

  // Blurry -> 422 IMAGE UNCLEAR - PLEASE RETAKE
  const blurRes = await reqJson(baseUrl, 'POST', '/api/v1/auth/camera/verify', {
    challengeToken: chToken, imageDataUrl: blurryFrame, explicitConsentGranted: true
  });
  assert.equal(blurRes.status, 422);
  assert.equal(blurRes.body?.message, 'IMAGE UNCLEAR - PLEASE RETAKE');

  // Tiny low-res -> 422 IMAGE UNCLEAR - PLEASE RETAKE
  const tinyRes = await reqJson(baseUrl, 'POST', '/api/v1/auth/camera/verify', {
    challengeToken: chToken, imageDataUrl: tinyFrame, explicitConsentGranted: true
  });
  assert.equal(tinyRes.status, 422);
  assert.equal(tinyRes.body?.message, 'IMAGE UNCLEAR - PLEASE RETAKE');

  // Crisp centered well-lit frame -> 200 IMAGE QUALITY ACCEPTED (and zero raw image persisted!)
  const goodCam = await reqJson(baseUrl, 'POST', '/api/v1/auth/camera/verify', {
    challengeToken: chToken, imageDataUrl: crispFrame, explicitConsentGranted: true
  });
  assert.equal(goodCam.status, 200);
  assert.equal(goodCam.body?.message, 'IMAGE QUALITY ACCEPTED');
  assert.equal((goodCam.body?.data as Record<string, unknown>).rawImageRetained, false);

  // STEP 4: Real FIDO2 WebAuthn Passkey Assertion (+ tampered signature rejection!)
  const authOpt = await reqJson(baseUrl, 'POST', '/api/v1/auth/webauthn/authenticate/options', { challengeToken: chToken });
  assert.equal(authOpt.status, 200);
  const authOptData = authOpt.body?.data as { ceremonyId: string; options: { challenge: string } };

  // Tampered assertion must fail 401
  const badAssertion = virtualAuth.createAssertionResponse(authOptData.options.challenge, 1);
  badAssertion.response.signature = Buffer.from('forged-signature-bytes').toString('base64url');
  const badWaRes = await reqJson(baseUrl, 'POST', '/api/v1/auth/webauthn/authenticate/verify', {
    challengeToken: chToken, ceremonyId: authOptData.ceremonyId, response: badAssertion
  });
  assert.equal(badWaRes.status, 401);

  // Genuine ES256 assertion succeeds 200!
  const goodAssertion = virtualAuth.createAssertionResponse(authOptData.options.challenge, 1);
  const goodWaRes = await reqJson(baseUrl, 'POST', '/api/v1/auth/webauthn/authenticate/verify', {
    challengeToken: chToken, ceremonyId: authOptData.ceremonyId, response: goodAssertion
  });
  assert.equal(goodWaRes.status, 200);
  assert.equal((goodWaRes.body?.data as Record<string, unknown>).passkeyVerified, true);

  // STEP 5: Real RFC 6238 TOTP MFA Verification + Anti-Replay Check
  const liveTotpCode = generateTotpCodeForCounter(secretBase32, baseCounter);
  const mfaOk = await reqJson(baseUrl, 'POST', '/api/v1/auth/mfa/totp/verify', {
    challengeToken: chToken, code: liveTotpCode
  });
  assert.equal(mfaOk.status, 200);

  // Replaying exact same TOTP code MUST fail 401!
  const mfaReplay = await reqJson(baseUrl, 'POST', '/api/v1/auth/mfa/totp/verify', {
    challengeToken: chToken, code: liveTotpCode
  });
  assert.equal(mfaReplay.status, 401);
  assert.equal(mfaReplay.body?.code, 'INVALID_OR_REPLAYED_TOTP_CODE');

  // STEP 6: Complete verified 6-step sequence -> FULL_CONTROL session!
  const finalSession = await reqJson(baseUrl, 'POST', '/api/v1/identity/login/complete', {
    challengeToken: chToken
  });
  assert.equal(finalSession.status, 200);
  const sessData = finalSession.body?.data as Record<string, unknown>;
  assert.equal(sessData.sessionScope, 'FULL_CONTROL');

  // Verify privileged endpoint works with FULL_CONTROL token
  const devsRes = await reqJson(baseUrl, 'GET', '/api/v1/identity/developers', undefined, {
    Authorization: `Bearer ${String(sessData.accessToken)}`
  });
  assert.equal(devsRes.status, 200);
});

test('3. Official Google OAuth 2.0 / OIDC Sign-In: honest NOT_CONFIGURED gate + allowlisted PKCE verification + encrypted tokens', async () => {
  // 3a. Without env vars -> honest NOT_CONFIGURED (503, never simulated!)
  const statusUnconf = await reqJson(baseUrl, 'GET', '/api/v1/auth/google/status');
  assert.equal(statusUnconf.status, 200);
  assert.equal((statusUnconf.body?.data as Record<string, unknown>).configured, false);

  const startUnconf = await reqJson(baseUrl, 'POST', '/api/v1/auth/google/start');
  assert.equal(startUnconf.status, 503);
  assert.equal(startUnconf.body?.code, 'INTEGRATION_NOT_CONFIGURED');

  // 3b. With runtime OAuth credentials -> real Google auth URL + PKCE + allowlist enforcement
  process.env.GOOGLE_OAUTH_CLIENT_ID = 'gbs-test-client-id.apps.googleusercontent.com';
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'gbs-test-oauth-secret-runtime-only';
  process.env.GOOGLE_OAUTH_REDIRECT_URI = 'https://central.gbs-system.onrender.com/api/v1/auth/google/callback';
  resetEnvCacheForTest();

  try {
    const start1 = await startGoogleOidcSignIn();
    assert.ok(start1.authorizationUrl.startsWith('https://accounts.google.com/o/oauth2/v2/auth'));
    assert.ok(start1.authorizationUrl.includes('code_challenge_method=S256'));

    // Non-allowlisted Google account -> strict 403 GOOGLE_ACCOUNT_NOT_ALLOWLISTED
    await assert.rejects(
      () =>
        completeGoogleOidcCallback(
          { code: 'auth-code-1', state: start1.state, ipAddress: '127.0.0.1', userAgent: 'Test' },
          async () => ({
            claims: {
              sub: 'google-sub-stranger',
              email: 'random.stranger@gmail.com',
              emailVerified: true,
              aud: process.env.GOOGLE_OAUTH_CLIENT_ID!,
              iss: 'https://accounts.google.com'
            }
          })
        ),
      (err: { statusCode?: number; code?: string }) =>
        err.statusCode === 403 && err.code === 'GOOGLE_ACCOUNT_NOT_ALLOWLISTED'
    );

    // Allowlisted developer email -> succeeds, encrypts OAuth tokens at rest, issues PreAuthChallenge (still needs Camera+Passkey+MFA!)
    const start2 = await startGoogleOidcSignIn();
    const oidcOut = await completeGoogleOidcCallback(
      { code: 'auth-code-2', state: start2.state, ipAddress: '127.0.0.1', userAgent: 'Test' },
      async () => ({
        claims: {
          sub: 'google-sub-owner-123',
          email: 'owner.phase4@gbs-central.test',
          emailVerified: true,
          aud: process.env.GOOGLE_OAUTH_CLIENT_ID!,
          iss: 'https://accounts.google.com'
        },
        accessToken: 'ya29.test-raw-access-token',
        refreshToken: '1//test-raw-refresh-token',
        expiresInSeconds: 3600
      })
    );
    assert.equal(oidcOut.authMethod, 'GOOGLE_OIDC');
    assert.deepEqual(oidcOut.requiredNextStages, ['CAMERA_QUALITY_VERIFICATION', 'WEBAUTHN_PASSKEY', 'TOTP_MFA']);

    // Verify stored OAuth tokens are encrypted at rest (zero plaintext!)
    const conn = await prisma.developerOAuthConnection.findFirst({ where: { provider: 'GOOGLE_OIDC' } });
    assert.ok(conn);
    assert.notEqual(conn.encryptedAccessToken, 'ya29.test-raw-access-token');
    assert.notEqual(conn.encryptedRefreshToken, '1//test-raw-refresh-token');
  } finally {
    delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    delete process.env.GOOGLE_OAUTH_REDIRECT_URI;
    resetEnvCacheForTest();
  }
});

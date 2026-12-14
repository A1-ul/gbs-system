import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createCentralApp } from '../src/app';
import { getEnv, resetEnvCacheForTest } from '../src/config/env';
import { disconnectPrisma, getPrisma } from '../src/core/database/prisma';
import { hashPreAuthChallenge } from '../src/core/crypto/tokens';
import { resetSocRuleSeedFlagForTest } from '../src/modules/soc/soc.service';
import { resetBillingSeedFlagForTest } from '../src/modules/billing/billing.service';
import { resetCurrencyI18nSeedFlagForTest } from '../src/modules/currency-i18n/currencyI18n.service';
import {
  completeGmailOAuthCallback,
  startGmailOAuthLink
} from '../src/modules/policies/gmailOAuth.service';
import { publishAndDispatchPolicy } from '../src/modules/policies/policies.service';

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
  resetBillingSeedFlagForTest();
  resetCurrencyI18nSeedFlagForTest();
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

test('Phase 15: Versioned Multi-Target Policy Centre, Tenant Acknowledgement & Official Least-Privilege Gmail OAuth 2.0', async () => {
  const env = getEnv();
  const boot = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'owner.p15@gbs.example', fullName: 'Phase15 Owner', password: 'Owner#Phase15Strong2026!' },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner = await loginFullControl('owner.p15@gbs.example', 'Owner#Phase15Strong2026!');

  // 1. Register GBS_SCHOOL & GBS_HOSPITAL + onboard 2 authorized + 1 unapproved tenant
  const regSys = async (code: string, name: string, cat: string) => {
    const slug = code.toLowerCase().replace(/_/g, '-');
    const r = await reqJson(baseUrl, 'POST', '/api/v1/systems', {
      systemCode: code,
      displayName: name,
      productCategory: cat,
      serviceIdentity: `${slug}-pol-svc`,
      apiBaseUrl: `https://${slug}.gbs-system.example`,
      apiVersion: 'v1',
      healthEndpoint: `https://${slug}.gbs-system.example/health`,
      commandEndpoint: `https://${slug}.gbs-system.example/commands`,
      tenantMappingSchema: { id: 'id' },
      supportedCommands: ['LOCK', 'UNLOCK'],
      capabilities: { healthChecks: true, securityReporting: true, auditIntegration: true, licenseIntegration: true, pricingIntegration: true }
    }, owner.headers);
    const id = String((r.body?.data as { system: { id: string } }).system.id);
    await reqJson(baseUrl, 'POST', `/api/v1/systems/${id}/verify`, { securityReviewNotes: 'Verified policy delivery product.' }, owner.headers);
    await reqJson(baseUrl, 'POST', `/api/v1/systems/${id}/approve`, {}, owner.headers);
  };
  await regSys('GBS_SCHOOL', 'GBS School System', 'EDUCATION');
  await regSys('GBS_HOSPITAL', 'GBS Hospital System', 'HEALTHCARE');

  const onboard = async (systemCode: string, code: string, name: string, email: string, approve: boolean) => {
    const r = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
      systemCode,
      tenantCode: code,
      officialName: name,
      organizationType: systemCode === 'GBS_SCHOOL' ? 'SHS' : 'HOSPITAL',
      countryCode: 'GH',
      region: 'Greater Accra',
      city: 'Accra',
      registeredAddress: '5 Policy Street',
      locationConsentGranted: false,
      currencyCode: 'GHS',
      languageCode: 'en',
      adminName: 'Admin Head',
      adminEmail: email,
      adminPhone: '+233244666777',
      documentRefs: [{ documentType: 'CERT', fileName: 'cert.pdf', mimeType: 'application/pdf', sizeBytes: 12000, sha256Checksum: '4'.repeat(64), storageRef: 'vault://cert.pdf' }]
    });
    const d = r.body?.data as { applicationId: string; tenantId: string };
    if (approve) {
      await reqJson(baseUrl, 'POST', `/api/v1/tenants/onboarding/applications/${d.applicationId}/review`, { decision: 'APPROVE', reviewNotes: 'Approved.' }, owner.headers);
    }
    return d.tenantId;
  };

  await onboard('GBS_SCHOOL', 'POL-SCH-1', 'Accra Model SHS', 'head@accramodel.gh', true);
  await onboard('GBS_HOSPITAL', 'POL-HOSP-1', 'Tema General Hospital', 'md@temageneral.gh', true);
  await onboard('GBS_SCHOOL', 'POL-PEND-1', 'Unapproved School', 'head@unapproved-pol.gh', false);

  // 2. Gmail OAuth Password Rejection + Honest 503 Unconfigured Gate
  const pwdAttempt = await reqJson(baseUrl, 'POST', '/api/v1/policies/gmail/connect/start', { gmailPassword: 'never-store-passwords' }, owner.headers);
  assert.equal(pwdAttempt.status, 400);
  assert.equal(pwdAttempt.body?.code, 'GMAIL_PASSWORD_AUTH_PROHIBITED');

  const unconfStart = await reqJson(baseUrl, 'POST', '/api/v1/policies/gmail/connect/start', {}, owner.headers);
  assert.equal(unconfStart.status, 503);
  assert.equal(unconfStart.body?.code, 'GMAIL_OAUTH_NOT_CONFIGURED');

  // 3. Create & Publish Policy v1 (ALL_AUTHORIZED_TENANTS, IN_APP + GMAIL_OAUTH without linked Gmail)
  const effectiveIso = new Date().toISOString();
  const reviewIso = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();
  const polV1 = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/policies',
    {
      policyCode: 'POL-SUB-2026',
      category: 'SUBSCRIPTION_POLICY',
      title: '2026 Institutional Subscription Terms',
      summary: 'Updated subscription billing grace periods and renewal timelines.',
      bodyMarkdown: '# Subscription Terms\nAll authorized GBS tenants receive a 7-day grace window.',
      targetScope: 'ALL_AUTHORIZED_TENANTS',
      deliveryChannels: ['IN_APP', 'GMAIL_OAUTH'],
      requiresAcknowledgement: true,
      effectiveDate: effectiveIso,
      reviewDate: reviewIso
    },
    owner.headers
  );
  assert.equal(polV1.status, 201);
  const polV1Id = String((polV1.body?.data as { policy: { id: string; versionNumber: number } }).policy.id);
  assert.equal((polV1.body?.data as { policy: { versionNumber: number } }).policy.versionNumber, 1);

  const pubV1 = await reqJson(baseUrl, 'POST', `/api/v1/policies/${polV1Id}/publish`, {}, owner.headers);
  assert.equal(pubV1.status, 200);
  const pubV1Data = pubV1.body?.data as {
    targetedAuthorizedTenants: number;
    deliveries: Array<{ deliveryRef: string; channel: string; deliveryStatus: string; ackToken: string }>;
  };
  // Strictly 2 authorized tenants (excludes Unapproved School!)
  assert.equal(pubV1Data.targetedAuthorizedTenants, 2);
  const inAppV1 = pubV1Data.deliveries.filter((d) => d.channel === 'IN_APP');
  const gmailV1 = pubV1Data.deliveries.filter((d) => d.channel === 'GMAIL_OAUTH');
  assert.equal(inAppV1.every((d) => d.deliveryStatus === 'DELIVERED'), true);
  assert.equal(gmailV1.every((d) => d.deliveryStatus === 'SKIPPED_NOT_CONFIGURED'), true, 'Unlinked Gmail MUST honestly record SKIPPED_NOT_CONFIGURED.');

  // 4. Tenant Acknowledgement Verification (401 on wrong token, 200 on valid token, 409 on duplicate)
  const badAck = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/policies/deliveries/${inAppV1[0].deliveryRef}/acknowledge`,
    { acknowledgedByName: 'Admin Head', acknowledgedByEmail: 'head@accramodel.gh' },
    { 'X-Policy-Ack-Token': 'forged-ack-token-00000000000' }
  );
  assert.equal(badAck.status, 401);

  const okAck = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/policies/deliveries/${inAppV1[0].deliveryRef}/acknowledge`,
    { acknowledgedByName: 'Admin Head', acknowledgedByEmail: 'head@accramodel.gh' },
    { 'X-Policy-Ack-Token': inAppV1[0].ackToken }
  );
  assert.equal(okAck.status, 200);

  const dupAck = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/policies/deliveries/${inAppV1[0].deliveryRef}/acknowledge`,
    { acknowledgedByName: 'Admin Head', acknowledgedByEmail: 'head@accramodel.gh' },
    { 'X-Policy-Ack-Token': inAppV1[0].ackToken }
  );
  assert.equal(dupAck.status, 409);

  // 5. Official Gmail OAuth 2.0 Linking (AES-256-GCM Encrypted Tokens, Least-Privilege Scope Enforcement & One-Click Revoke!)
  const prevCid = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const prevCsec = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const prevUri = process.env.GOOGLE_OAUTH_REDIRECT_URI;
  process.env.GOOGLE_OAUTH_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'test-client-secret-phase15';
  process.env.GOOGLE_OAUTH_REDIRECT_URI = 'http://localhost:5201/oauth/gmail/callback';
  resetEnvCacheForTest();

  try {
    // 5a. Overly broad full-mailbox scope rejected (403)
    const start1 = await startGmailOAuthLink(owner.id);
    assert.ok(start1.authorizationUrl.includes('gmail.send'));
    await assert.rejects(
      () =>
        completeGmailOAuthCallback(
          { developerId: owner.id, code: 'code-broad', state: start1.state },
          async () => ({
            sub: 'google-sub-15',
            email: 'owner.p15@gbs.example',
            emailVerified: true,
            scopes: ['openid', 'email', 'https://mail.google.com/'],
            accessToken: 'ya29.broad_rejected',
            expiresInSeconds: 3600
          })
        ),
      (err: { code?: string }) => err.code === 'EXCESSIVE_GMAIL_SCOPES_REJECTED'
    );

    // 5b. Legitimate least-privilege gmail.send linking stores AES-256-GCM encrypted tokens!
    const start2 = await startGmailOAuthLink(owner.id);
    const rawAccessTok = 'ya29.phase15_super_secret_access_token_value';
    const rawRefreshTok = '1//phase15_super_secret_refresh_token_value';
    const linked = await completeGmailOAuthCallback(
      { developerId: owner.id, code: 'code-good', state: start2.state },
      async () => ({
        sub: 'google-sub-15',
        email: 'owner.p15@gbs.example',
        emailVerified: true,
        scopes: ['openid', 'email', 'https://www.googleapis.com/auth/gmail.send'],
        accessToken: rawAccessTok,
        refreshToken: rawRefreshTok,
        expiresInSeconds: 3600
      })
    );
    assert.equal(linked.linked, true);
    assert.equal(JSON.stringify(linked).includes(rawAccessTok), false);

    // Confirm raw tokens are NOT plaintext in DB!
    const dbConn = await prisma.developerOAuthConnection.findUnique({
      where: { developerId_provider: { developerId: owner.id, provider: 'GMAIL_API' } }
    });
    assert.ok(dbConn?.encryptedAccessToken);
    assert.notEqual(dbConn?.encryptedAccessToken, rawAccessTok);
    assert.notEqual(dbConn?.encryptedRefreshToken, rawRefreshTok);

    // 5c. Publish Policy v2 targeting SINGLE_SYSTEM GBS_SCHOOL with verified Gmail OAuth dispatch -> supersedes v1!
    const polV2 = await reqJson(
      baseUrl,
      'POST',
      '/api/v1/policies',
      {
        policyCode: 'POL-SUB-2026',
        category: 'SECURITY_ANNOUNCEMENT',
        title: 'GBS School Mandatory 2FA Update',
        summary: 'All GBS School administrators must enable MFA.',
        bodyMarkdown: '# Security Policy v2\nEffective immediately for all GBS_SCHOOL tenants.',
        targetScope: 'SINGLE_SYSTEM',
        targetSystemCodes: ['GBS_SCHOOL'],
        deliveryChannels: ['IN_APP', 'GMAIL_OAUTH'],
        requiresAcknowledgement: true
      },
      owner.headers
    );
    assert.equal(polV2.status, 201);
    const polV2Id = String((polV2.body?.data as { policy: { id: string; versionNumber: number } }).policy.id);
    assert.equal((polV2.body?.data as { policy: { versionNumber: number } }).policy.versionNumber, 2);

    const dispatchedEmails: string[] = [];
    const pubV2 = await publishAndDispatchPolicy(polV2Id, owner.id, async ({ accessToken, rawBase64Url }) => {
      assert.equal(accessToken, rawAccessTok);
      dispatchedEmails.push(Buffer.from(rawBase64Url, 'base64url').toString('utf8'));
      return { messageId: 'gmail-msg-2026-001' };
    });
    assert.equal(pubV2.targetedAuthorizedTenants, 1);
    assert.equal(dispatchedEmails.length, 1);
    assert.ok(dispatchedEmails[0].includes('head@accramodel.gh'));
    const gmailDeliv = pubV2.deliveries.find((d) => d.channel === 'GMAIL_OAUTH')!;
    assert.equal(gmailDeliv.deliveryStatus, 'DELIVERED');
    assert.equal(gmailDeliv.externalMessageId, 'gmail-msg-2026-001');

    // Confirm v1 is now SUPERSEDED in DB
    const v1After = await prisma.policyDocument.findUnique({ where: { id: polV1Id } });
    assert.equal(v1After?.status, 'SUPERSEDED');

    // 5d. One-Click Gmail OAuth Revocation purges encrypted tokens cleanly!
    const revokeRes = await reqJson(baseUrl, 'POST', '/api/v1/policies/gmail/revoke', {}, owner.headers);
    assert.equal(revokeRes.status, 200);
    const statusAfterRevoke = await reqJson(baseUrl, 'GET', '/api/v1/policies/gmail/status', undefined, owner.headers);
    assert.equal((statusAfterRevoke.body?.data as { linked: boolean }).linked, false);
    const dbConnRevoked = await prisma.developerOAuthConnection.findUnique({
      where: { developerId_provider: { developerId: owner.id, provider: 'GMAIL_API' } }
    });
    assert.equal(dbConnRevoked?.encryptedAccessToken, null);
    assert.equal(dbConnRevoked?.encryptedRefreshToken, null);
  } finally {
    if (prevCid === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    else process.env.GOOGLE_OAUTH_CLIENT_ID = prevCid;
    if (prevCsec === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    else process.env.GOOGLE_OAUTH_CLIENT_SECRET = prevCsec;
    if (prevUri === undefined) delete process.env.GOOGLE_OAUTH_REDIRECT_URI;
    else process.env.GOOGLE_OAUTH_REDIRECT_URI = prevUri;
    resetEnvCacheForTest();
  }

  // 6. Communication History & Acknowledgement Metrics
  const hist = await reqJson(baseUrl, 'GET', '/api/v1/policies?policyCode=POL-SUB-2026', undefined, owner.headers);
  assert.equal(hist.status, 200);
  const policiesList = (hist.body?.data as { policies: Array<{ versionNumber: number; stats: { acknowledgedCount: number } }> }).policies;
  assert.equal(policiesList.length, 2);
  const v1Stats = policiesList.find((p) => p.versionNumber === 1)!.stats;
  assert.equal(v1Stats.acknowledgedCount, 1);
});

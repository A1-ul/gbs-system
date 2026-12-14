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
import {
  computeProviderWebhookSignature,
  resetBillingSeedFlagForTest
} from '../src/modules/billing/billing.service';
import {
  GbsCentralServiceClient,
  verifySignedGbsLicense,
  type SignedGbsLicenseEnvelope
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
  resetSocRuleSeedFlagForTest();
  resetBillingSeedFlagForTest();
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
});

after(async () => {
  if (server) await new Promise<void>((r) => server.close(() => r()));
  await resetDb();
  await disconnectPrisma();
});

test('Phase 11: Ed25519 License Issuance, Offline/Online Verification, LICENSE_TAMPERING SOC, Anti-Impersonation Branding & CRL Revocation', async () => {
  const env = getEnv();
  const boot = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'owner.p11@gbs.example', fullName: 'Phase11 Owner', password: 'Owner#Phase11Strong2026!' },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner = await loginFullControl('owner.p11@gbs.example', 'Owner#Phase11Strong2026!');
  const billAdmin = await provisionDev(owner.headers, 'bill.p11@gbs.example', 'Phase11 Billing', 'BILLING_ADMIN', 'Bill#Phase11Strong2026!');

  // Register & verify GBS_SCHOOL & GBS_HOSPITAL
  const registerProduct = async (code: string, name: string, cat: string) => {
    const slug = code.toLowerCase().replace(/_/g, '-');
    const r = await reqJson(
      baseUrl,
      'POST',
      '/api/v1/systems',
      {
        systemCode: code,
        displayName: name,
        productCategory: cat,
        serviceIdentity: `${slug}-lic-svc`,
        apiBaseUrl: `https://${slug}.gbs-system.example`,
        apiVersion: 'v1',
        healthEndpoint: `https://${slug}.gbs-system.example/health`,
        commandEndpoint: `https://${slug}.gbs-system.example/commands`,
        tenantMappingSchema: { id: 'id' },
        supportedCommands: ['LOCK', 'UNLOCK', 'SUSPEND', 'REACTIVATE', 'CHANGE_LICENSE', 'REVOKE_LICENSE'],
        capabilities: { healthChecks: true, securityReporting: true, auditIntegration: true, licenseIntegration: true, pricingIntegration: true }
      },
      owner.headers
    );
    const id = String((r.body?.data as { system: { id: string } }).system.id);
    await reqJson(baseUrl, 'POST', `/api/v1/systems/${id}/verify`, { securityReviewNotes: 'Verified licensing integration.' }, owner.headers);
    const app = await reqJson(baseUrl, 'POST', `/api/v1/systems/${id}/approve`, {}, owner.headers);
    return {
      systemId: id,
      cred: (app.body?.data as { initialCredential: { keyId: string; rawSecret: string } }).initialCredential
    };
  };

  const schoolSys = await registerProduct('GBS_SCHOOL', 'GBS School System', 'EDUCATION');
  const hospitalSys = await registerProduct('GBS_HOSPITAL', 'GBS Hospital System', 'HEALTHCARE');

  const schoolSdk = new GbsCentralServiceClient({
    controlPlaneBaseUrl: baseUrl,
    systemCode: 'GBS_SCHOOL',
    keyId: schoolSys.cred.keyId,
    signingSecret: schoolSys.cred.rawSecret
  });
  const hospitalSdk = new GbsCentralServiceClient({
    controlPlaneBaseUrl: baseUrl,
    systemCode: 'GBS_HOSPITAL',
    keyId: hospitalSys.cred.keyId,
    signingSecret: hospitalSys.cred.rawSecret
  });

  // Onboard & approve 2 schools
  const onboard = async (code: string, name: string, email: string) => {
    const r = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
      systemCode: 'GBS_SCHOOL',
      tenantCode: code,
      officialName: name,
      organizationType: 'SHS',
      countryCode: 'GH',
      region: 'Central',
      city: 'Cape Coast',
      registeredAddress: '10 Victoria Road',
      locationConsentGranted: false,
      currencyCode: 'GHS',
      languageCode: 'en',
      adminName: 'Principal',
      adminEmail: email,
      adminPhone: '+233244100200',
      documentRefs: [{ documentType: 'CERT', fileName: 'cert.pdf', mimeType: 'application/pdf', sizeBytes: 12000, sha256Checksum: 'f'.repeat(64), storageRef: 'vault://cert.pdf' }]
    });
    const d = r.body?.data as { applicationId: string; tenantId: string };
    await reqJson(
      baseUrl,
      'POST',
      `/api/v1/tenants/onboarding/applications/${d.applicationId}/review`,
      { decision: 'APPROVE', reviewNotes: 'Approved onboarding.' },
      owner.headers
    );
    return d.tenantId;
  };

  const school1Id = await onboard('CC-ROYAL-01', 'Cape Coast Royal SHS', 'head1@ccroyal.edu.gh');
  const school2Id = await onboard('ELMINA-STD-02', 'Elmina Heritage College', 'head2@elmina.edu.gh');

  // Create subscription for School #1 (unpaid initially)
  const sub1Resp = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/subscriptions',
    { tenantId: school1Id, planCode: 'SCHOOL_SHS_STD', unitCount: 500 },
    billAdmin.headers
  );
  const sub1 = sub1Resp.body?.data as {
    subscription: { id: string };
    invoice: { id: string; invoiceNumber: string; totalAmount: number };
  };

  // 1. Issuing license BEFORE payment verification & activation MUST fail (403)
  const unpaidLicAttempt = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/licensing/licenses/issue',
    {
      tenantId: school1Id,
      subscriptionId: sub1.subscription.id,
      licenseType: 'PREMIUM',
      tierCode: 'SHS_PREMIUM',
      permittedFeatures: ['ACADEMICS', 'EXAMS', 'FINANCE', 'CLINIC'],
      maxStudents: 500
    },
    billAdmin.headers
  );
  assert.equal(unpaidLicAttempt.status, 403);
  assert.equal(unpaidLicAttempt.body?.code, 'TENANT_NOT_ACTIVE_FOR_LICENSING');

  // Settle School #1 invoice cleanly via Vault-verified Paystack webhook -> activates subscription & tenant
  const merchantId = 'GBS-PAYSTACK-MERCHANT-01';
  const whSecret = 'whsec_paystack_phase11_secret_0011223344';
  await reqJson(baseUrl, 'POST', '/api/v1/governance/secrets', { secretKey: 'PAYMENT_MERCHANT_ACCOUNT_PAYSTACK', scope: 'PAYMENT', plaintextValue: merchantId }, owner.headers);
  await reqJson(baseUrl, 'POST', '/api/v1/governance/secrets', { secretKey: 'PAYMENT_WEBHOOK_SECRET_PAYSTACK', scope: 'PAYMENT', plaintextValue: whSecret }, owner.headers);

  const payInit = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/payments/initiate',
    { tenantId: school1Id, invoiceId: sub1.invoice.id, providerCode: 'PAYSTACK', idempotencyKey: 'p11-pay-001' },
    billAdmin.headers
  );
  const payRef = String((payInit.body?.data as { payment: { paymentRef: string } }).payment.paymentRef);
  const whPayload = {
    paymentRef: payRef,
    providerTransactionRef: 'PSK-2026-P11-0001',
    merchantAccountId: merchantId,
    tenantId: school1Id,
    invoiceNumber: sub1.invoice.invoiceNumber,
    amount: sub1.invoice.totalAmount,
    currency: 'GHS',
    providerStatus: 'SUCCESS' as const
  };
  assert.equal(
    (await reqJson(baseUrl, 'POST', '/api/v1/billing/webhooks/PAYSTACK', whPayload, {
      'X-Paystack-Signature': computeProviderWebhookSignature(whPayload, whSecret)
    })).status,
    200
  );

  // 2. Tenant Branding Security: Mandatory GBS Attribution Lock, SSRF Guard & Anti-Impersonation!
  const baseBrand = {
    tenantId: school1Id,
    proposedInstitutionName: 'Cape Coast Royal SHS',
    proposedLogoUrl: 'https://cdn.capecoastroyal.edu.gh/official-crest.png',
    logoSha256: 'a'.repeat(64),
    brandColors: { primaryHex: '#6B0F1A', secondaryHex: '#D4AF37', accentHex: '#1E293B' },
    documentBranding: { headerTitle: 'Cape Coast Royal SHS — Official Transcript' },
    loginPageBranding: { headline: 'Welcome to Cape Coast Royal Portal' },
    officialReportBranding: { watermarkText: 'OFFICIAL RECORD' },
    gbsAttributionText: 'Powered by GBS Company of Management System',
    gbsAttributionLocked: true,
    submittedBy: 'head1@ccroyal.edu.gh'
  };

  // 2a. Removing GBS attribution blocked at API (400) AND DB CHECK constraint (23514)!
  const stripAttr = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/licensing/branding/submissions',
    { ...baseBrand, gbsAttributionText: 'Independent Platform Inc.', gbsAttributionLocked: false },
    billAdmin.headers
  );
  assert.equal(stripAttr.status, 400);
  assert.equal(stripAttr.body?.code, 'GBS_ATTRIBUTION_REQUIRED');

  let dbAttrBlocked = false;
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "tenant_branding_submissions" ("id","submissionRef","tenantId","systemId","proposedInstitutionName","normalizedOrgName","gbsAttributionText","gbsAttributionLocked","submittedBy","updatedAt")
       VALUES ($1::uuid,'BRD-RAW-1',$2::uuid,$3::uuid,'Test','test','No Attribution',false,'raw',NOW())`,
      crypto.randomUUID(),
      school1Id,
      schoolSys.systemId
    );
  } catch (err) {
    if (String(err).includes('23514') || String(err).includes('tenant_branding_gbs_attribution_chk')) {
      dbAttrBlocked = true;
    }
  }
  assert.equal(dbAttrBlocked, true, 'PostgreSQL CHECK constraint must enforce locked GBS attribution.');

  // 2b. SSRF logo URL blocked (400)
  const ssrfLogo = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/licensing/branding/submissions',
    { ...baseBrand, proposedLogoUrl: 'http://169.254.169.254/latest/meta-data' },
    billAdmin.headers
  );
  assert.equal(ssrfLogo.status, 400);

  // 2c. Reserved corporate impersonation blocked (403)
  const reservedBrand = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/licensing/branding/submissions',
    { ...baseBrand, proposedInstitutionName: 'GBS Company Official Portal' },
    billAdmin.headers
  );
  assert.equal(reservedBrand.status, 403);
  assert.equal(reservedBrand.body?.code, 'RESERVED_BRAND_IMPERSONATION_BLOCKED');

  // 2d. Cross-tenant impersonation blocked (School #2 trying to impersonate School #1's name!)
  const impersonateSchool1 = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/licensing/branding/submissions',
    { ...baseBrand, tenantId: school2Id, proposedInstitutionName: 'Cape-Coast Royal S.H.S.!' },
    billAdmin.headers
  );
  assert.equal(impersonateSchool1.status, 409);
  assert.equal(impersonateSchool1.body?.code, 'BRANDING_IMPERSONATION_BLOCKED');

  // 2e. Legitimate branding submission for School #1 -> Developer APPROVES
  const submitBrand = await reqJson(baseUrl, 'POST', '/api/v1/licensing/branding/submissions', baseBrand, billAdmin.headers);
  assert.equal(submitBrand.status, 201);
  const subBrandId = String((submitBrand.body?.data as { submission: { id: string } }).submission.id);
  const approveBrand = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/licensing/branding/submissions/${subBrandId}/review`,
    { decision: 'APPROVE', reviewNotes: 'Official crest and GBS attribution verified.' },
    owner.headers
  );
  assert.equal(approveBrand.status, 200);

  // 3. Issue Cryptographic Ed25519 License (automatically embeds approved logo & GBS attribution!)
  const issueResp = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/licensing/licenses/issue',
    {
      tenantId: school1Id,
      subscriptionId: sub1.subscription.id,
      licenseType: 'PREMIUM',
      tierCode: 'SHS_PREMIUM',
      permittedFeatures: ['ACADEMICS', 'EXAMS', 'FINANCE', 'CLINIC'],
      maxStudents: 500,
      graceDays: 7
    },
    billAdmin.headers
  );
  assert.equal(issueResp.status, 201);
  const licData = issueResp.body?.data as {
    license: { id: string; licenseUid: string; approvedLogoUrl: string };
    signedEnvelope: SignedGbsLicenseEnvelope;
    publicKeyPem: string;
  };
  assert.equal(licData.license.approvedLogoUrl, 'https://cdn.capecoastroyal.edu.gh/official-crest.png');
  assert.equal(licData.signedEnvelope.payload.approvedLogoUrl, 'https://cdn.capecoastroyal.edu.gh/official-crest.png');
  assert.equal(licData.signedEnvelope.payload.gbsAttribution, 'Powered by GBS Company of Management System');

  // 4. Offline Ed25519 Verification via @gbs/central-control-sdk (Layer A unreachable resilience!)
  const offlineCheck = verifySignedGbsLicense(licData.signedEnvelope, {
    controlPlanePublicKeyPem: licData.publicKeyPem,
    expectedSystemCode: 'GBS_SCHOOL',
    expectedTenantId: school1Id
  });
  assert.equal(offlineCheck.valid, true);

  // 5. Signed Layer B Online Verification + LICENSE_TAMPERING SOC Alerts!
  const onlineValid = await schoolSdk.verifyLicenseOnline(licData.signedEnvelope as unknown as Record<string, unknown>);
  assert.equal(onlineValid.httpStatus, 200);
  assert.equal((onlineValid.body as { data: { valid: boolean } }).data.valid, true);

  // Tamper maxStudents -> 403 LICENSE_TAMPERING_DETECTED + SOC alert!
  const tamperedEnvelope = {
    ...licData.signedEnvelope,
    payload: { ...licData.signedEnvelope.payload, maxStudents: 99999 }
  };
  const onlineTampered = await schoolSdk.verifyLicenseOnline(tamperedEnvelope as unknown as Record<string, unknown>);
  assert.equal(onlineTampered.httpStatus, 403);
  assert.equal((onlineTampered.body as { code: string }).code, 'LICENSE_TAMPERING_DETECTED');

  // Cross-product theft (GBS_HOSPITAL presenting GBS_SCHOOL's signed license) -> 403 LICENSE_TAMPERING_DETECTED!
  const crossProductLic = await hospitalSdk.verifyLicenseOnline(licData.signedEnvelope as unknown as Record<string, unknown>);
  assert.equal(crossProductLic.httpStatus, 403);
  assert.equal((crossProductLic.body as { code: string }).code, 'LICENSE_TAMPERING_DETECTED');

  const licTamperIncidents = await prisma.securityIncident.count({ where: { eventType: 'LICENSE_TAMPERING' } });
  assert.ok(licTamperIncidents >= 2, `Expected >=2 LICENSE_TAMPERING SOC incidents, got ${licTamperIncidents}`);

  // 6. Dual-Approved License Revocation & Online + Offline CRL Verification
  const revReason = 'Verified breach of institutional licensing compliance.';
  const revAprReq = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/governance/approvals',
    {
      actionType: 'REVOKE_LICENSE',
      targetEntityType: 'TENANT_LICENSE',
      targetEntityId: licData.license.id,
      targetSystemId: schoolSys.systemId,
      targetTenantId: school1Id,
      payload: {
        licenseId: licData.license.id,
        licenseUid: licData.license.licenseUid,
        tenantId: school1Id,
        revocationReason: revReason
      },
      justification: 'Billing admin requesting dual-approved license revocation.'
    },
    billAdmin.headers
  );
  assert.equal(revAprReq.status, 201);
  const revAprId = String((revAprReq.body?.data as { approval: { id: string } }).approval.id);
  assert.equal(
    (await reqJson(baseUrl, 'POST', `/api/v1/governance/approvals/${revAprId}/decide`, { decision: 'APPROVED', decisionNotes: 'Owner concurs with revocation.' }, owner.headers)).status,
    200
  );

  const revokeResp = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/licensing/licenses/${licData.license.id}/revoke`,
    { revocationReason: revReason, approvalRequestId: revAprId },
    billAdmin.headers
  );
  assert.equal(revokeResp.status, 200);
  assert.equal((revokeResp.body?.data as { tenantLifecycleStatus: string }).tenantLifecycleStatus, 'SUSPENDED');

  // Online verification now returns LICENSE_REVOKED
  const onlineAfterRevoke = await schoolSdk.verifyLicenseOnline(licData.signedEnvelope as unknown as Record<string, unknown>);
  assert.equal(onlineAfterRevoke.httpStatus, 200);
  assert.equal((onlineAfterRevoke.body as { data: { valid: boolean; code: string } }).data.valid, false);
  assert.equal((onlineAfterRevoke.body as { data: { code: string } }).data.code, 'LICENSE_REVOKED');

  // CRL sync + Offline SDK verification blocks cached certificate immediately!
  const crlResp = await schoolSdk.fetchLicenseRevocationList();
  assert.equal(crlResp.httpStatus, 200);
  const revokedIds = (crlResp.body as { data: { revokedLicenseIds: string[] } }).data.revokedLicenseIds;
  assert.ok(revokedIds.includes(licData.license.licenseUid));

  const offlineAfterCrl = verifySignedGbsLicense(licData.signedEnvelope, {
    controlPlanePublicKeyPem: licData.publicKeyPem,
    expectedSystemCode: 'GBS_SCHOOL',
    expectedTenantId: school1Id,
    revokedLicenseIds: revokedIds
  });
  assert.equal(offlineAfterCrl.valid, false);
  if (!offlineAfterCrl.valid) assert.equal(offlineAfterCrl.code, 'LICENSE_REVOKED_LOCALLY');
});

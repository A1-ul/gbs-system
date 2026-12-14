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
import {
  computeProviderWebhookSignature,
  resetBillingSeedFlagForTest
} from '../src/modules/billing/billing.service';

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
  assert.equal(s1.status, 200, `Login step1 failed for ${email}`);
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

test('Phase 10: Multi-Product Pricing Engine (JHS 5/SHS 10/Uni 20), Immutable Contracts, 9-Check Payment Verification & Lifecycle', async () => {
  const env = getEnv();
  const boot = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'owner1.p10@gbs.example', fullName: 'Phase10 Owner 1', password: 'Owner1#Phase10Strong2026!' },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner1 = await loginFullControl('owner1.p10@gbs.example', 'Owner1#Phase10Strong2026!');
  const owner2 = await provisionDev(owner1.headers, 'owner2.p10@gbs.example', 'Phase10 Owner 2', 'DEVELOPER_OWNER', 'Owner2#Phase10Strong2026!');
  const billAdmin = await provisionDev(owner1.headers, 'bill.p10@gbs.example', 'Phase10 Billing Admin', 'BILLING_ADMIN', 'Bill#Phase10Strong2026!');
  const auditor = await provisionDev(owner1.headers, 'aud.p10@gbs.example', 'Phase10 Auditor', 'AUDITOR', 'Aud#Phase10Strong2026!');
  const sysAdmin = await provisionDev(owner1.headers, 'sys.p10@gbs.example', 'Phase10 SysAdmin', 'SYSTEM_ADMIN', 'Sys#Phase10Strong2026!');

  // 1. RBAC Verification
  assert.equal((await reqJson(baseUrl, 'GET', '/api/v1/billing/plans', undefined, sysAdmin.headers)).status, 403);
  assert.equal((await reqJson(baseUrl, 'GET', '/api/v1/billing/plans', undefined, auditor.headers)).status, 200);

  // 2. Verify Preserved School Pricing Baselines (JHS GH₵5, SHS GH₵10, University GH₵20) & Multi-Product Models
  const plansResp = await reqJson(baseUrl, 'GET', '/api/v1/billing/plans', undefined, billAdmin.headers);
  assert.equal(plansResp.status, 200);
  const plans = (plansResp.body?.data as { plans: Array<{ id: string; planCode: string; versions: Array<{ unitPrice: number; currencyCode: string }> }> }).plans;
  const jhsPlan = plans.find((p) => p.planCode === 'SCHOOL_JHS_STD');
  const shsPlan = plans.find((p) => p.planCode === 'SCHOOL_SHS_STD');
  const uniPlan = plans.find((p) => p.planCode === 'SCHOOL_UNI_STD');
  assert.equal(jhsPlan?.versions[0].unitPrice, 5);
  assert.equal(shsPlan?.versions[0].unitPrice, 10);
  assert.equal(uniPlan?.versions[0].unitPrice, 20);
  assert.ok(plans.find((p) => p.planCode === 'HOSPITAL_FACILITY_HYBRID'));
  assert.ok(plans.find((p) => p.planCode === 'EXAM_TRANSACTION_STD'));
  assert.ok(plans.find((p) => p.planCode === 'LOAN_MEMBER_STD'));
  assert.ok(plans.find((p) => p.planCode === 'REAL_ESTATE_INSTITUTION_STD'));
  assert.ok(plans.find((p) => p.planCode === 'POLICE_ENTERPRISE_CUSTOM'));

  // Quote accuracy checks
  const qJhs = await reqJson(baseUrl, 'POST', '/api/v1/billing/quote', { planCode: 'SCHOOL_JHS_STD', unitCount: 400 }, billAdmin.headers);
  assert.equal((qJhs.body?.data as { totalAmount: number }).totalAmount, 2000);

  const qShs = await reqJson(baseUrl, 'POST', '/api/v1/billing/quote', { planCode: 'SCHOOL_SHS_STD', unitCount: 600 }, billAdmin.headers);
  assert.equal((qShs.body?.data as { totalAmount: number }).totalAmount, 6000);

  const qUniAnnual = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/quote',
    { planCode: 'SCHOOL_UNI_STD', unitCount: 1000, billingCycleOverride: 'ANNUAL' },
    billAdmin.headers
  );
  // 1000 * 20 * 12 = 240,000 - 10% annual discount = 216,000
  assert.equal((qUniAnnual.body?.data as { totalAmount: number }).totalAmount, 216000);

  const qHosp = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/quote',
    { planCode: 'HOSPITAL_FACILITY_HYBRID', unitCount: 1200 },
    billAdmin.headers
  );
  // (1500 + 1200*3.5 = 5700) - 8% volume = 5244 + 15% tax = 6030.60
  assert.equal((qHosp.body?.data as { totalAmount: number }).totalAmount, 6030.6);

  // 3. Register GBS_SCHOOL + onboard 2 schools (approve School #1 & #2; keep School #3 unapproved)
  const regSchool = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/systems',
    {
      systemCode: 'GBS_SCHOOL',
      displayName: 'GBS School System',
      productCategory: 'EDUCATION',
      serviceIdentity: 'gbs-school-billing-svc',
      apiBaseUrl: 'https://school.gbs-system.example',
      apiVersion: 'v1',
      healthEndpoint: 'https://school.gbs-system.example/health',
      commandEndpoint: 'https://school.gbs-system.example/commands',
      tenantMappingSchema: { id: 'id' },
      supportedCommands: ['LOCK', 'UNLOCK', 'SUSPEND', 'REACTIVATE', 'RENEW'],
      capabilities: { healthChecks: true, securityReporting: true, auditIntegration: true, licenseIntegration: true, pricingIntegration: true }
    },
    owner1.headers
  );
  const schoolSysId = String((regSchool.body?.data as { system: { id: string } }).system.id);
  await reqJson(baseUrl, 'POST', `/api/v1/systems/${schoolSysId}/verify`, { securityReviewNotes: 'Billing integration verified.' }, owner1.headers);
  await reqJson(baseUrl, 'POST', `/api/v1/systems/${schoolSysId}/approve`, {}, owner1.headers);

  const onboardSchool = async (code: string, name: string, email: string, approve: boolean) => {
    const r = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
      systemCode: 'GBS_SCHOOL',
      tenantCode: code,
      officialName: name,
      organizationType: 'SHS',
      countryCode: 'GH',
      region: 'Greater Accra',
      city: 'Accra',
      registeredAddress: '10 School Way',
      locationConsentGranted: false,
      currencyCode: 'GHS',
      languageCode: 'en',
      adminName: 'Headmaster',
      adminEmail: email,
      adminPhone: '+233244000111',
      documentRefs: [{ documentType: 'CERT', fileName: 'cert.pdf', mimeType: 'application/pdf', sizeBytes: 10000, sha256Checksum: 'e'.repeat(64), storageRef: 'vault://cert.pdf' }]
    });
    assert.equal(r.status, 201);
    const d = r.body?.data as { applicationId: string; tenantId: string };
    if (approve) {
      const rev = await reqJson(
        baseUrl,
        'POST',
        `/api/v1/tenants/onboarding/applications/${d.applicationId}/review`,
        { decision: 'APPROVE', reviewNotes: 'Approved for official subscription.' },
        owner1.headers
      );
      assert.equal(rev.status, 200);
    }
    return d.tenantId;
  };

  const school1Id = await onboardSchool('SCH-BILL-01', 'Cape Coast Royal SHS', 'head1@capecoast.edu.gh', true);
  const school2Id = await onboardSchool('SCH-BILL-02', 'Takoradi Science SHS', 'head2@takoradi.edu.gh', true);
  const unapprovedSchoolId = await onboardSchool('SCH-BILL-03', 'Unapproved Academy', 'head3@unapproved.edu.gh', false);

  // Unapproved tenant CANNOT subscribe (403)
  const unapprovedSub = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/subscriptions',
    { tenantId: unapprovedSchoolId, planCode: 'SCHOOL_SHS_STD', unitCount: 300 },
    billAdmin.headers
  );
  assert.equal(unapprovedSub.status, 403);
  assert.equal(unapprovedSub.body?.code, 'TENANT_NOT_APPROVED_FOR_BILLING');

  // Product mismatch plan blocked (400)
  const wrongPlan = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/subscriptions',
    { tenantId: school1Id, planCode: 'HOSPITAL_FACILITY_HYBRID', unitCount: 300 },
    billAdmin.headers
  );
  assert.equal(wrongPlan.status, 400);
  assert.equal(wrongPlan.body?.code, 'PRICING_PLAN_PRODUCT_MISMATCH');

  // Create legitimate subscriptions & initial invoices for School #1 (600 * 10 = GH₵6,000) & School #2 (300 * 10 = GH₵3,000)
  const sub1Resp = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/subscriptions',
    { tenantId: school1Id, planCode: 'SCHOOL_SHS_STD', unitCount: 600 },
    billAdmin.headers
  );
  assert.equal(sub1Resp.status, 201);
  const sub1 = (sub1Resp.body?.data as {
    subscription: { id: string; status: string; agreedUnitPrice: number };
    invoice: { id: string; invoiceNumber: string; totalAmount: number; outstandingBalance: number; receiptNumber: string | null };
  });
  assert.equal(sub1.subscription.status, 'PENDING_PAYMENT');
  assert.equal(sub1.invoice.totalAmount, 6000);
  assert.equal(sub1.invoice.receiptNumber, null);

  const sub2Resp = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/subscriptions',
    { tenantId: school2Id, planCode: 'SCHOOL_SHS_STD', unitCount: 300 },
    billAdmin.headers
  );
  assert.equal(sub2Resp.status, 201);
  const sub2 = (sub2Resp.body?.data as { invoice: { id: string; invoiceNumber: string; totalAmount: number } });

  // 4. Unconfigured payment provider honestly returns 503 PAYMENT_PROVIDER_NOT_CONFIGURED
  const unconfiguredPay = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/payments/initiate',
    { tenantId: school1Id, invoiceId: sub1.invoice.id, providerCode: 'MTN_MOMO_GH', idempotencyKey: 'pay-init-001' },
    billAdmin.headers
  );
  assert.equal(unconfiguredPay.status, 503);
  assert.equal(unconfiguredPay.body?.code, 'PAYMENT_PROVIDER_NOT_CONFIGURED');

  // Store merchant account & webhook secret in Phase 5 Managed Secrets Vault
  const merchantId = 'GBS-MOMO-MERCHANT-0554594193';
  const webhookSecret = 'whsec_test_mtn_momo_gh_secret_998877665544';
  assert.equal(
    (await reqJson(baseUrl, 'POST', '/api/v1/governance/secrets', {
      secretKey: 'PAYMENT_MERCHANT_ACCOUNT_MTN_MOMO_GH',
      scope: 'PAYMENT',
      plaintextValue: merchantId,
      description: 'Official GBS Ghana MoMo merchant account'
    }, owner1.headers)).status,
    201
  );
  assert.equal(
    (await reqJson(baseUrl, 'POST', '/api/v1/governance/secrets', {
      secretKey: 'PAYMENT_WEBHOOK_SECRET_MTN_MOMO_GH',
      scope: 'PAYMENT',
      plaintextValue: webhookSecret,
      description: 'MTN MoMo GH webhook HMAC signing secret'
    }, owner1.headers)).status,
    201
  );

  // Stage 1: Initiate payment cleanly + verify idempotency deduplication & conflict
  const init1 = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/payments/initiate',
    { tenantId: school1Id, invoiceId: sub1.invoice.id, providerCode: 'MTN_MOMO_GH', idempotencyKey: 'pay-init-001' },
    billAdmin.headers
  );
  assert.equal(init1.status, 201);
  const pay1Ref = String((init1.body?.data as { payment: { paymentRef: string; settlementStage: string } }).payment.paymentRef);
  assert.equal((init1.body?.data as { payment: { settlementStage: string } }).payment.settlementStage, 'INITIATED');

  const init1Replay = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/payments/initiate',
    { tenantId: school1Id, invoiceId: sub1.invoice.id, providerCode: 'MTN_MOMO_GH', idempotencyKey: 'pay-init-001' },
    billAdmin.headers
  );
  assert.equal(init1Replay.status, 200);
  assert.equal((init1Replay.body?.data as { idempotentReplay: boolean }).idempotentReplay, true);

  const initConflict = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/payments/initiate',
    { tenantId: school2Id, invoiceId: sub2.invoice.id, providerCode: 'MTN_MOMO_GH', idempotencyKey: 'pay-init-001' },
    billAdmin.headers
  );
  assert.equal(initConflict.status, 409);

  // 5. Anti-Tampering Webhook Verification Suite (All 5 attacks MUST fail & emit PAYMENT_TAMPERING SOC alerts!)
  const baseWebhookPayload = {
    paymentRef: pay1Ref,
    providerTransactionRef: 'MOMO-GH-TX-2026-881122',
    merchantAccountId: merchantId,
    tenantId: school1Id,
    invoiceNumber: sub1.invoice.invoiceNumber,
    amount: 6000,
    currency: 'GHS',
    providerStatus: 'SUCCESS' as const
  };

  // Attack A: Forged signature -> 401
  const badSig = await reqJson(baseUrl, 'POST', '/api/v1/billing/webhooks/MTN_MOMO_GH', baseWebhookPayload, {
    'X-GBS-Payment-Signature': '0'.repeat(64)
  });
  assert.equal(badSig.status, 401);
  assert.equal(badSig.body?.code, 'PAYMENT_WEBHOOK_SIGNATURE_INVALID');

  // Attack B: Wrong merchant account -> 403
  const badMerchantPayload = { ...baseWebhookPayload, merchantAccountId: 'ROGUE-MERCHANT-999' };
  const badMerchant = await reqJson(baseUrl, 'POST', '/api/v1/billing/webhooks/MTN_MOMO_GH', badMerchantPayload, {
    'X-GBS-Payment-Signature': computeProviderWebhookSignature(badMerchantPayload, webhookSecret)
  });
  assert.equal(badMerchant.status, 403);
  assert.equal(badMerchant.body?.code, 'PAYMENT_MERCHANT_MISMATCH');

  // Attack C: Currency spoofing (NGN instead of GHS) -> 409
  const badCurrPayload = { ...baseWebhookPayload, currency: 'NGN' };
  const badCurr = await reqJson(baseUrl, 'POST', '/api/v1/billing/webhooks/MTN_MOMO_GH', badCurrPayload, {
    'X-GBS-Payment-Signature': computeProviderWebhookSignature(badCurrPayload, webhookSecret)
  });
  assert.equal(badCurr.status, 409);
  assert.equal(badCurr.body?.code, 'PAYMENT_CURRENCY_MISMATCH');

  // Attack D: Underpayment / forged amount (50 GHS instead of 6000 GHS) -> 409
  const badAmtPayload = { ...baseWebhookPayload, amount: 50 };
  const badAmt = await reqJson(baseUrl, 'POST', '/api/v1/billing/webhooks/MTN_MOMO_GH', badAmtPayload, {
    'X-GBS-Payment-Signature': computeProviderWebhookSignature(badAmtPayload, webhookSecret)
  });
  assert.equal(badAmt.status, 409);
  assert.equal(badAmt.body?.code, 'PAYMENT_AMOUNT_MISMATCH');

  // Confirm School #1 is STILL unactivated after all tampering attempts, and SOC logged PAYMENT_TAMPERING incidents!
  const tenantBeforeValidPay = await prisma.globalTenant.findUnique({ where: { id: school1Id } });
  assert.equal(tenantBeforeValidPay?.lifecycleStatus, 'APPROVED_AWAITING_PAYMENT');
  const tamperAlerts = await prisma.securityIncident.count({ where: { eventType: 'PAYMENT_TAMPERING' } });
  assert.ok(tamperAlerts >= 4, `Expected >=4 PAYMENT_TAMPERING SOC incidents, got ${tamperAlerts}`);

  // 6. Genuine Verified Webhook Settlement -> Stages 2 -> 3 -> 4 (Activates Subscription & Tenant!)
  const validSig = computeProviderWebhookSignature(baseWebhookPayload, webhookSecret);
  const settled = await reqJson(baseUrl, 'POST', '/api/v1/billing/webhooks/MTN_MOMO_GH', baseWebhookPayload, {
    'X-GBS-Payment-Signature': validSig
  });
  assert.equal(settled.status, 200);
  const settledData = settled.body?.data as {
    stagesCompleted: string[];
    receiptNumber: string;
    subscriptionStatus: string;
    tenantLifecycleStatus: string;
  };
  assert.deepEqual(settledData.stagesCompleted, ['INITIATED', 'PROVIDER_CONFIRMED', 'INVOICE_SETTLED', 'SUBSCRIPTION_ACTIVATED']);
  assert.ok(settledData.receiptNumber.startsWith('RCPT-'));
  assert.equal(settledData.subscriptionStatus, 'ACTIVE');
  assert.equal(settledData.tenantLifecycleStatus, 'ACTIVE');

  // Duplicate idempotent delivery of the exact same webhook succeeds safely without double-crediting!
  const dupWebhook = await reqJson(baseUrl, 'POST', '/api/v1/billing/webhooks/MTN_MOMO_GH', baseWebhookPayload, {
    'X-GBS-Payment-Signature': validSig
  });
  assert.equal(dupWebhook.status, 200);
  assert.equal((dupWebhook.body?.data as { idempotentReplay: boolean }).idempotentReplay, true);

  // Attack E: Replaying School #1's providerTransactionRef to settle School #2's invoice MUST fail (409)!
  const init2 = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/payments/initiate',
    { tenantId: school2Id, invoiceId: sub2.invoice.id, providerCode: 'MTN_MOMO_GH', idempotencyKey: 'pay-init-002' },
    billAdmin.headers
  );
  const pay2Ref = String((init2.body?.data as { payment: { paymentRef: string } }).payment.paymentRef);
  const replayTxPayload = {
    paymentRef: pay2Ref,
    providerTransactionRef: 'MOMO-GH-TX-2026-881122', // ALREADY USED BY SCHOOL #1!
    merchantAccountId: merchantId,
    tenantId: school2Id,
    invoiceNumber: sub2.invoice.invoiceNumber,
    amount: 3000,
    currency: 'GHS',
    providerStatus: 'SUCCESS' as const
  };
  const replayTxResp = await reqJson(baseUrl, 'POST', '/api/v1/billing/webhooks/MTN_MOMO_GH', replayTxPayload, {
    'X-GBS-Payment-Signature': computeProviderWebhookSignature(replayTxPayload, webhookSecret)
  });
  assert.equal(replayTxResp.status, 409);
  assert.equal(replayTxResp.body?.code, 'PROVIDER_TRANSACTION_ALREADY_USED');

  // 7. Dual-Approved Pricing Version v2 (SHS GH₵10 -> GH₵15) MUST NOT silently change School #1's existing contract!
  const v2ApprovalPayload = {
    planCode: 'SCHOOL_SHS_STD',
    currencyCode: 'GHS',
    unitPrice: 15,
    baseFixedFee: 0,
    billingCycle: 'MONTHLY',
    taxRatePct: 0
  };
  const priceApr = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/governance/approvals',
    {
      actionType: 'APPROVE_PRICING_VERSION',
      targetEntityType: 'PRICING_PLAN',
      targetEntityId: shsPlan!.id,
      payload: v2ApprovalPayload,
      justification: '2027 SHS pricing revision approved by GBS board.'
    },
    owner1.headers
  );
  assert.equal(priceApr.status, 201);
  const priceAprId = String((priceApr.body?.data as { approval: { id: string } }).approval.id);
  assert.equal(
    (await reqJson(baseUrl, 'POST', `/api/v1/governance/approvals/${priceAprId}/decide`, { decision: 'APPROVED', decisionNotes: 'Second owner confirms v2.' }, owner2.headers)).status,
    200
  );

  const pubV2 = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/plans/SCHOOL_SHS_STD/versions',
    {
      currencyCode: 'GHS',
      unitPrice: 15,
      baseFixedFee: 0,
      billingCycle: 'MONTHLY',
      taxRatePct: 0,
      gracePeriodDays: 7,
      discountRules: {},
      approvalRequestId: priceAprId
    },
    owner1.headers
  );
  assert.equal(pubV2.status, 201);
  assert.equal((pubV2.body?.data as { version: { versionNumber: number; unitPrice: number } }).version.versionNumber, 2);

  // New SHS quotes use v2 (600 * 15 = 9,000), while School #1 renewal STILL honors contracted v1 (600 * 10 = 6,000)!
  const qShsV2 = await reqJson(baseUrl, 'POST', '/api/v1/billing/quote', { planCode: 'SCHOOL_SHS_STD', unitCount: 600 }, billAdmin.headers);
  assert.equal((qShsV2.body?.data as { totalAmount: number }).totalAmount, 9000);

  const renewal = await reqJson(baseUrl, 'POST', `/api/v1/billing/subscriptions/${sub1.subscription.id}/renew`, {}, billAdmin.headers);
  assert.equal(renewal.status, 201);
  assert.equal((renewal.body?.data as { contractedPricingVersion: number }).contractedPricingVersion, 1);
  assert.equal((renewal.body?.data as { invoice: { totalAmount: number } }).invoice.totalAmount, 6000);

  // 8. Grace Period -> Suspension Lifecycle Evaluation & Financial Reconciliation
  const in32Days = new Date(Date.now() + 32 * 24 * 60 * 60 * 1000).toISOString();
  const evalGrace = await reqJson(baseUrl, 'POST', '/api/v1/billing/subscriptions/evaluate-lifecycle', { asOfIso: in32Days }, billAdmin.headers);
  assert.equal(evalGrace.status, 200);
  assert.equal((evalGrace.body?.data as { movedToGracePeriod: number }).movedToGracePeriod, 1);

  const in45Days = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000).toISOString();
  const evalSusp = await reqJson(baseUrl, 'POST', '/api/v1/billing/subscriptions/evaluate-lifecycle', { asOfIso: in45Days }, billAdmin.headers);
  assert.equal(evalSusp.status, 200);
  assert.equal((evalSusp.body?.data as { suspendedAfterGrace: number }).suspendedAfterGrace, 1);

  const suspendedTenant = await prisma.globalTenant.findUnique({ where: { id: school1Id } });
  assert.equal(suspendedTenant?.lifecycleStatus, 'SUSPENDED');

  // Reconciliation summary verifies exact billed/collected/outstanding totals
  const recon = await reqJson(baseUrl, 'GET', '/api/v1/billing/reconciliation', undefined, auditor.headers);
  assert.equal(recon.status, 200);
  const ghsSummary = (recon.body?.data as { byCurrency: { GHS: { billed: number; collected: number; outstanding: number } } }).byCurrency.GHS;
  // Invoices: 6000 (paid) + 3000 (unpaid) + 6000 (renewal unpaid) = 15,000 billed, 6,000 collected, 9,000 outstanding
  assert.equal(ghsSummary.billed, 15000);
  assert.equal(ghsSummary.collected, 6000);
  assert.equal(ghsSummary.outstanding, 9000);
});

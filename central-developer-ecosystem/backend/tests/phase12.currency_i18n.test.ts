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
});

after(async () => {
  if (server) await new Promise<void>((r) => server.close(() => r()));
  await resetDb();
  await disconnectPrisma();
});

test('Phase 12: Multi-Currency FX Provenance, Immutable Invoice Obligations, Language Fallback & Legal/Financial Auto-Translation Lock', async () => {
  const env = getEnv();
  const boot = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'owner.p12@gbs.example', fullName: 'Phase12 Owner', password: 'Owner#Phase12Strong2026!' },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner = await loginFullControl('owner.p12@gbs.example', 'Owner#Phase12Strong2026!');
  const billAdmin = await provisionDev(owner.headers, 'bill.p12@gbs.example', 'Phase12 Billing', 'BILLING_ADMIN', 'Bill#Phase12Strong2026!');

  // 1. Honest unconfigured external FX sync returns 503
  const unconfiguredFx = await reqJson(baseUrl, 'POST', '/api/v1/i18n/currency/sync-provider', {}, billAdmin.headers);
  assert.equal(unconfiguredFx.status, 503);
  assert.equal(unconfiguredFx.body?.code, 'FX_PROVIDER_NOT_CONFIGURED');

  // 2. Record historical & current FX snapshots across GHS, NGN, USD, GBP, EUR, CAD
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const oneHourAgo = new Date(Date.now() - 1 * 60 * 60 * 1000).toISOString();

  // Expired rate for GBP -> GHS (retrieved 2h ago, valid 1h -> expired 1h ago!)
  assert.equal(
    (await reqJson(baseUrl, 'POST', '/api/v1/i18n/currency/rates', {
      baseCurrency: 'GBP',
      quoteCurrency: 'GHS',
      rate: 19.25,
      providerSource: 'BANK_OF_GHANA',
      retrievedAt: twoHoursAgo,
      validUntil: oneHourAgo
    }, billAdmin.headers)).status,
    201
  );

  // Stale live query against expired GBP/GHS MUST reject 409 FX_RATE_EXPIRED!
  const staleConv = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/i18n/currency/convert',
    { amount: 100, baseCurrency: 'GBP', quoteCurrency: 'GHS' },
    billAdmin.headers
  );
  assert.equal(staleConv.status, 409);
  assert.equal(staleConv.body?.code, 'FX_RATE_EXPIRED');

  // Historical asOfIso lookup on the same snapshot succeeds cleanly!
  const histConv = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/i18n/currency/convert',
    { amount: 100, baseCurrency: 'GBP', quoteCurrency: 'GHS', asOfIso: oneHourAgo },
    billAdmin.headers
  );
  assert.equal(histConv.status, 200);
  assert.equal((histConv.body?.data as { convertedAmount: number }).convertedAmount, 1925);

  // Record historical USD -> GHS (15.00) and newer USD -> GHS (16.00) plus GHS -> NGN (105.0)
  const t1 = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const t2 = new Date().toISOString();
  assert.equal(
    (await reqJson(baseUrl, 'POST', '/api/v1/i18n/currency/rates', {
      baseCurrency: 'USD',
      quoteCurrency: 'GHS',
      rate: 15.0,
      providerSource: 'BANK_OF_GHANA',
      retrievedAt: t1,
      validHours: 24
    }, billAdmin.headers)).status,
    201
  );
  assert.equal(
    (await reqJson(baseUrl, 'POST', '/api/v1/i18n/currency/rates', {
      baseCurrency: 'USD',
      quoteCurrency: 'GHS',
      rate: 16.0,
      providerSource: 'BANK_OF_GHANA',
      retrievedAt: t2,
      validHours: 24
    }, billAdmin.headers)).status,
    201
  );
  assert.equal(
    (await reqJson(baseUrl, 'POST', '/api/v1/i18n/currency/rates', {
      baseCurrency: 'GHS',
      quoteCurrency: 'NGN',
      rate: 105.0,
      providerSource: 'CBN_REFERENCE',
      validHours: 24
    }, billAdmin.headers)).status,
    201
  );

  // Direct conversion (USD -> GHS = 16.00) & Automatic Inverse conversion (GHS -> USD = 1/16)
  const dirUsd = await reqJson(baseUrl, 'POST', '/api/v1/i18n/currency/convert', { amount: 100, baseCurrency: 'USD', quoteCurrency: 'GHS' }, billAdmin.headers);
  assert.equal((dirUsd.body?.data as { convertedAmount: number }).convertedAmount, 1600);

  const invGhs = await reqJson(baseUrl, 'POST', '/api/v1/i18n/currency/convert', { amount: 1600, baseCurrency: 'GHS', quoteCurrency: 'USD' }, billAdmin.headers);
  assert.equal((invGhs.body?.data as { convertedAmount: number; inverted: boolean }).convertedAmount, 100);
  assert.equal((invGhs.body?.data as { inverted: boolean }).inverted, true);

  // 3. Register school + create real GHS invoice (GH₵5,000) -> verify FX display separation & obligation immutability!
  const regSchool = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/systems',
    {
      systemCode: 'GBS_SCHOOL',
      displayName: 'GBS School System',
      productCategory: 'EDUCATION',
      serviceIdentity: 'gbs-school-i18n-svc',
      apiBaseUrl: 'https://school.gbs-system.example',
      apiVersion: 'v1',
      healthEndpoint: 'https://school.gbs-system.example/health',
      commandEndpoint: 'https://school.gbs-system.example/commands',
      tenantMappingSchema: { id: 'id' },
      supportedCommands: ['LOCK', 'UNLOCK'],
      capabilities: { healthChecks: true, securityReporting: true, auditIntegration: true, licenseIntegration: true, pricingIntegration: true }
    },
    owner.headers
  );
  const sysId = String((regSchool.body?.data as { system: { id: string } }).system.id);
  await reqJson(baseUrl, 'POST', `/api/v1/systems/${sysId}/verify`, { securityReviewNotes: 'Verified i18n test product.' }, owner.headers);
  await reqJson(baseUrl, 'POST', `/api/v1/systems/${sysId}/approve`, {}, owner.headers);

  const apply = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
    systemCode: 'GBS_SCHOOL',
    tenantCode: 'LOME-BILINGUAL-01',
    officialName: 'Lome Bilingual Academy',
    organizationType: 'SHS',
    countryCode: 'GH',
    region: 'Volta',
    city: 'Ho',
    registeredAddress: '7 Border Highway',
    locationConsentGranted: false,
    currencyCode: 'GHS',
    languageCode: 'en',
    adminName: 'Mme. Ama Koffi',
    adminEmail: 'directrice@lomebilingual.edu.gh',
    adminPhone: '+233244888999',
    documentRefs: [{ documentType: 'CERT', fileName: 'cert.pdf', mimeType: 'application/pdf', sizeBytes: 12000, sha256Checksum: '1'.repeat(64), storageRef: 'vault://cert.pdf' }]
  });
  const appData = apply.body?.data as { applicationId: string; tenantId: string };
  await reqJson(baseUrl, 'POST', `/api/v1/tenants/onboarding/applications/${appData.applicationId}/review`, { decision: 'APPROVE', reviewNotes: 'Approved.' }, owner.headers);

  const subResp = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/billing/subscriptions',
    { tenantId: appData.tenantId, planCode: 'SCHOOL_SHS_STD', unitCount: 500 },
    billAdmin.headers
  );
  const invoiceId = String((subResp.body?.data as { invoice: { id: string } }).invoice.id);

  // Render GH₵5,000 invoice in USD (current rate 16 -> $312.50) while originalObligation stays strictly GHS 5,000.00!
  const invDisplay = await reqJson(baseUrl, 'GET', `/api/v1/i18n/currency/invoices/${invoiceId}/display?targetCurrency=USD`, undefined, billAdmin.headers);
  assert.equal(invDisplay.status, 200);
  const dispData = invDisplay.body?.data as {
    originalObligation: { currencyCode: string; totalAmount: number; settlementObligationUnchanged: boolean };
    displayConversion: { displayCurrencyCode: string; estimatedTotalAmount: number; displayEstimateOnly: boolean };
  };
  assert.equal(dispData.originalObligation.currencyCode, 'GHS');
  assert.equal(dispData.originalObligation.totalAmount, 5000);
  assert.equal(dispData.originalObligation.settlementObligationUnchanged, true);
  assert.equal(dispData.displayConversion.displayCurrencyCode, 'USD');
  assert.equal(dispData.displayConversion.estimatedTotalAmount, 312.5);
  assert.equal(dispData.displayConversion.displayEstimateOnly, true);

  // 4. Multilingual Packs, Approval Gate & Protected Legal/Financial Wording Guard!
  const packsResp = await reqJson(baseUrl, 'GET', '/api/v1/i18n/languages?approvedOnly=true', undefined, owner.headers);
  assert.equal(packsResp.status, 200);
  assert.ok((packsResp.body?.data as { languagePacks: unknown[] }).languagePacks.length >= 6);

  // Unapproved pack cannot be assigned to a tenant (403)
  assert.equal(
    (await reqJson(baseUrl, 'POST', '/api/v1/i18n/languages', {
      languageCode: 'sw',
      displayName: 'Swahili',
      nativeName: 'Kiswahili',
      fallbackLanguageCode: 'en',
      localeTag: 'sw-KE',
      direction: 'LTR',
      dateFormat: 'DD/MM/YYYY',
      approved: false
    }, owner.headers)).status,
    201
  );
  const assignUnapproved = await reqJson(baseUrl, 'PATCH', `/api/v1/i18n/tenants/${appData.tenantId}/language`, { languageCode: 'sw' }, owner.headers);
  assert.equal(assignUnapproved.status, 403);
  assert.equal(assignUnapproved.body?.code, 'LANGUAGE_PACK_NOT_APPROVED');

  // Assign approved French pack cleanly
  assert.equal(
    (await reqJson(baseUrl, 'PATCH', `/api/v1/i18n/tenants/${appData.tenantId}/language`, { languageCode: 'fr' }, owner.headers)).status,
    200
  );

  // Add HUMAN_VERIFIED English legal wording + non-protected French UI wording + French notification template
  assert.equal(
    (await reqJson(baseUrl, 'PUT', '/api/v1/i18n/languages/en/translations', {
      translationKey: 'legal.license_clause',
      category: 'LEGAL',
      translatedText: 'Licensed exclusively by GBS Company of Management System.',
      source: 'HUMAN_VERIFIED',
      isProtectedLegalOrFinancial: true
    }, owner.headers)).status,
    200
  );

  // Attempting unverified AUTOMATIC_MACHINE translation on legal/financial wording (even trying category downgrade!) MUST fail 403!
  const autoLegalBlocked = await reqJson(
    baseUrl,
    'PUT',
    '/api/v1/i18n/languages/fr/translations',
    {
      translationKey: 'legal.license_clause',
      category: 'UI', // Downgrade attempt!
      translatedText: 'Machine guessed legal text',
      source: 'AUTOMATIC_MACHINE',
      isProtectedLegalOrFinancial: false
    },
    owner.headers
  );
  assert.equal(autoLegalBlocked.status, 403);
  assert.equal(autoLegalBlocked.body?.code, 'PROTECTED_TEXT_REQUIRES_VERIFIED_TRANSLATION');

  // Verify PostgreSQL CHECK constraint blocks raw SQL unverified FINANCIAL translation too!
  const frPack = await prisma.languagePack.findUnique({ where: { languageCode: 'fr' } });
  let dbLegalBlocked = false;
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "translation_entries" ("id","languagePackId","translationKey","category","translatedText","source","isProtectedLegalOrFinancial","updatedAt")
       VALUES ($1::uuid,$2::uuid,'fin.raw_test','FINANCIAL','Unverified auto financial text','AUTOMATIC_MACHINE',true,NOW())`,
      crypto.randomUUID(),
      frPack!.id
    );
  } catch (err) {
    if (String(err).includes('23514') || String(err).includes('translation_entries_legal_financial_verified_chk')) {
      dbLegalBlocked = true;
    }
  }
  assert.equal(dbLegalBlocked, true, 'PostgreSQL CHECK constraint must block unverified automatic financial/legal translations.');

  // Non-protected UI & notification translations succeed cleanly
  assert.equal(
    (await reqJson(baseUrl, 'PUT', '/api/v1/i18n/languages/fr/translations', {
      translationKey: 'ui.welcome',
      category: 'UI',
      translatedText: 'Bienvenue sur GBS',
      source: 'AUTOMATIC_MACHINE',
      isProtectedLegalOrFinancial: false
    }, owner.headers)).status,
    200
  );
  assert.equal(
    (await reqJson(baseUrl, 'PUT', '/api/v1/i18n/languages/fr/translations', {
      translationKey: 'notify.renewal',
      category: 'NOTIFICATION',
      translatedText: 'Bonjour {{schoolName}}, votre abonnement expire dans {{days}} jours.',
      source: 'HUMAN_VERIFIED',
      isProtectedLegalOrFinancial: false
    }, owner.headers)).status,
    200
  );

  // 5. Fallback Chain Resolution (French UI + English Fallback for Protected Legal Clause!)
  const bundleResp = await reqJson(baseUrl, 'GET', `/api/v1/i18n/tenants/${appData.tenantId}/bundle`, undefined, owner.headers);
  assert.equal(bundleResp.status, 200);
  const bundle = bundleResp.body?.data as {
    requestedLanguage: string;
    entries: Record<string, { text: string; resolvedFromLanguage: string; fallbackUsed: boolean }>;
  };
  assert.equal(bundle.requestedLanguage, 'fr');
  assert.equal(bundle.entries['ui.welcome'].text, 'Bienvenue sur GBS');
  assert.equal(bundle.entries['ui.welcome'].fallbackUsed, false);
  assert.equal(bundle.entries['legal.license_clause'].resolvedFromLanguage, 'en');
  assert.equal(bundle.entries['legal.license_clause'].fallbackUsed, true);

  // Translated Notification Rendering
  const notifRender = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/i18n/notifications/render',
    { tenantId: appData.tenantId, templateKey: 'notify.renewal', variables: { schoolName: 'Lome Bilingual Academy', days: 7 } },
    owner.headers
  );
  assert.equal(notifRender.status, 200);
  assert.equal(
    (notifRender.body?.data as { renderedText: string }).renderedText,
    'Bonjour Lome Bilingual Academy, votre abonnement expire dans 7 jours.'
  );

  // Regional Formatting (dates, numbers, currency)
  const fmtFr = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/i18n/format/regional',
    { localeTag: 'fr-FR', currencyCode: 'EUR', amount: 12345.67, isoDate: '2026-12-14T00:00:00.000Z' },
    owner.headers
  );
  assert.equal(fmtFr.status, 200);
  assert.ok((fmtFr.body?.data as { formattedCurrency: string }).formattedCurrency.includes('€'));
  assert.ok((fmtFr.body?.data as { formattedDate: string }).formattedDate.includes('2026'));
});

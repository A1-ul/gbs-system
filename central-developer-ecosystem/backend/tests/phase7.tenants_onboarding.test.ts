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
const prisma = getPrisma();

async function resetDb() {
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

async function provisionDev(
  ownerHeaders: Record<string, string>,
  email: string,
  fullName: string,
  role: DeveloperRole,
  password: string
) {
  const res = await reqJson(baseUrl, 'POST', '/api/v1/identity/developers', { email, fullName, role, password }, ownerHeaders);
  assert.equal(res.status, 201, `Provisioning ${email} failed: ${JSON.stringify(res.body)}`);
  return loginFullControl(email, password);
}

async function registerAndVerifyProduct(
  ownerHeaders: Record<string, string>,
  systemCode: string,
  displayName: string,
  productCategory: string,
  approve: boolean
) {
  const slug = systemCode.toLowerCase().replace(/_/g, '-');
  const reg = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/systems',
    {
      systemCode,
      displayName,
      productCategory,
      serviceIdentity: `${slug}-prod-svc`,
      apiBaseUrl: `https://${slug}.gbs-system.example`,
      apiVersion: 'v1',
      healthEndpoint: `https://${slug}.gbs-system.example/api/v1/health`,
      commandEndpoint: `https://${slug}.gbs-system.example/api/v1/central-adapter/commands`,
      tenantMappingSchema: { tenantIdField: 'id', codeField: 'code' },
      supportedCommands: ['LOCK', 'UNLOCK', 'SUSPEND', 'REACTIVATE', 'APPROVE', 'REJECT'],
      capabilities: {
        healthChecks: true,
        securityReporting: true,
        auditIntegration: true,
        licenseIntegration: true,
        pricingIntegration: true
      }
    },
    ownerHeaders
  );
  assert.equal(reg.status, 201, `Failed registering ${systemCode}: ${JSON.stringify(reg.body)}`);
  const sysId = String((reg.body?.data as { system: { id: string } }).system.id);
  if (!approve) return { systemId: sysId, credential: null };

  const ver = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/systems/${sysId}/verify`,
    { securityReviewNotes: `Verified security controls for ${systemCode}` },
    ownerHeaders
  );
  assert.equal(ver.status, 200);

  const appResp = await reqJson(baseUrl, 'POST', `/api/v1/systems/${sysId}/approve`, {}, ownerHeaders);
  assert.equal(appResp.status, 200);
  const credential = (appResp.body?.data as { initialCredential: { keyId: string; rawSecret: string } }).initialCredential;
  return { systemId: sysId, credential };
}

const SAMPLE_DOC = {
  documentType: 'REGISTRATION_CERTIFICATE',
  fileName: 'certificate_2026.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 245760,
  sha256Checksum: 'a'.repeat(64),
  storageRef: 'vault://onboarding/docs/certificate_2026.pdf'
};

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

test('Phase 7: Universal Multi-Product Tenant Onboarding, PENDING_APPROVAL Gate, Location Consent, Review Cycle & Cross-Product Isolation', async () => {
  const env = getEnv();
  const ownerPass = 'Owner#Phase7Strong2026!';

  const boot = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'owner.p7@gbs.example', fullName: 'Phase7 Owner', password: ownerPass },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner = await loginFullControl('owner.p7@gbs.example', ownerPass);
  const sysAdmin = await provisionDev(owner.headers, 'sys.p7@gbs.example', 'Phase7 SysAdmin', 'SYSTEM_ADMIN', 'Sys#Phase7Strong2026!');
  const auditor = await provisionDev(owner.headers, 'aud.p7@gbs.example', 'Phase7 Auditor', 'AUDITOR', 'Aud#Phase7Strong2026!');

  // 1. Register & verify 6 GBS products + 1 unverified beta product
  const school = await registerAndVerifyProduct(owner.headers, 'GBS_SCHOOL', 'GBS School Management System', 'EDUCATION', true);
  const hospital = await registerAndVerifyProduct(owner.headers, 'GBS_HOSPITAL', 'GBS Hospital Management System', 'HEALTHCARE', true);
  await registerAndVerifyProduct(owner.headers, 'GBS_EXAM', 'GBS Examination System', 'ASSESSMENT', true);
  await registerAndVerifyProduct(owner.headers, 'GBS_LOAN', 'GBS Loan & Microfinance System', 'FINANCE', true);
  await registerAndVerifyProduct(owner.headers, 'GBS_POLICE', 'GBS Police Operations System', 'PUBLIC_SAFETY', true);
  await registerAndVerifyProduct(owner.headers, 'GBS_REAL_ESTATE', 'GBS Real Estate System', 'PROPERTY', true);
  await registerAndVerifyProduct(owner.headers, 'GBS_UNVERIFIED_BETA', 'Unverified Beta Product', 'EXPERIMENTAL', false);

  // Public onboarding catalog MUST expose ONLY the 6 VERIFIED products
  const cat = await reqJson(baseUrl, 'GET', '/api/v1/tenants/onboarding/catalog');
  assert.equal(cat.status, 200);
  const catalogCodes = ((cat.body?.data as { products: { systemCode: string }[] }).products).map((p) => p.systemCode);
  assert.equal(catalogCodes.length, 6);
  assert.equal(catalogCodes.includes('GBS_UNVERIFIED_BETA'), false);

  // Applying to unverified or nonexistent product is rejected
  const unverifiedApply = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
    systemCode: 'GBS_UNVERIFIED_BETA',
    tenantCode: 'BETA-01',
    officialName: 'Beta Organization',
    organizationType: 'ENTERPRISE',
    countryCode: 'GH',
    region: 'Greater Accra',
    city: 'Accra',
    registeredAddress: '10 Liberation Road, Accra',
    locationConsentGranted: false,
    currencyCode: 'GHS',
    languageCode: 'en',
    adminName: 'Beta Admin',
    adminEmail: 'beta@org.example',
    adminPhone: '+233240000001',
    documentRefs: [SAMPLE_DOC]
  });
  assert.equal(unverifiedApply.status, 403);
  assert.equal(unverifiedApply.body?.code, 'SYSTEM_NOT_ACCEPTING_ONBOARDING');

  const missingProdApply = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
    systemCode: 'GBS_NONEXISTENT',
    tenantCode: 'NOPE-01',
    officialName: 'Nope Org',
    organizationType: 'ENTERPRISE',
    countryCode: 'GH',
    region: 'Greater Accra',
    city: 'Accra',
    registeredAddress: '10 Liberation Road, Accra',
    locationConsentGranted: false,
    currencyCode: 'GHS',
    languageCode: 'en',
    adminName: 'Nope Admin',
    adminEmail: 'nope@org.example',
    adminPhone: '+233240000002',
    documentRefs: [SAMPLE_DOC]
  });
  assert.equal(missingProdApply.status, 404);
  assert.equal(missingProdApply.body?.code, 'SYSTEM_NOT_FOUND');

  // 2. Mass-assignment status escalation MUST be rejected (Zod strict)
  const escalateAttempt = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
    systemCode: 'GBS_SCHOOL',
    tenantCode: 'HACK-01',
    officialName: 'Sneaky Academy',
    organizationType: 'SHS',
    countryCode: 'GH',
    region: 'Greater Accra',
    city: 'Accra',
    registeredAddress: '1 Hack Street',
    locationConsentGranted: false,
    lifecycleStatus: 'ACTIVE', // Forbidden escalation field!
    currencyCode: 'GHS',
    languageCode: 'en',
    adminName: 'Sneaky Admin',
    adminEmail: 'sneaky@school.example',
    adminPhone: '+233240000003',
    documentRefs: [SAMPLE_DOC]
  });
  assert.equal(escalateAttempt.status, 422);

  // 3. Covert coordinates without explicit locationConsentGranted MUST fail (API + PostgreSQL CHECK)
  const covertGeo = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
    systemCode: 'GBS_SCHOOL',
    tenantCode: 'COVERT-01',
    officialName: 'Covert GPS School',
    organizationType: 'SHS',
    countryCode: 'GH',
    region: 'Greater Accra',
    city: 'Accra',
    registeredAddress: '12 Independence Ave',
    locationConsentGranted: false,
    latitude: 5.6037,
    longitude: -0.1870,
    currencyCode: 'GHS',
    languageCode: 'en',
    adminName: 'GPS Admin',
    adminEmail: 'gps@school.example',
    adminPhone: '+233240000004',
    documentRefs: [SAMPLE_DOC]
  });
  assert.equal(covertGeo.status, 400);
  assert.equal(covertGeo.body?.code, 'LOCATION_CONSENT_REQUIRED');

  // Verify PostgreSQL CHECK constraint blocks unconsented coordinates even on raw SQL!
  let dbConsentViolation = false;
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "global_tenants" ("id","tenantUid","systemId","tenantCode","officialName","organizationType","countryCode","region","city","registeredAddress","latitude","longitude","locationConsentGranted","adminName","adminEmail","adminPhone","updatedAt")
       VALUES ($1::uuid,'TEN-RAW-CHECK',$2::uuid,'RAW-01','Raw SQL School','SHS','GH','Accra','Accra','1 St',5.6037,-0.1870,false,'Raw','raw@test.local','+233200000000',NOW())`,
      crypto.randomUUID(),
      school.systemId
    );
  } catch (err) {
    const msg = String(err);
    if (msg.includes('23514') || msg.includes('global_tenants_explicit_location_consent_chk')) {
      dbConsentViolation = true;
    }
  }
  assert.equal(dbConsentViolation, true, 'PostgreSQL CHECK constraint must block unconsented geolocation rows.');

  // 4. Universal onboarding across all 6 verified institutional sectors
  const schoolApply = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
    systemCode: 'GBS_SCHOOL',
    tenantCode: 'ACCRA-ROYAL-01',
    officialName: 'Accra Royal International Academy',
    organizationType: 'SHS',
    registrationNumber: 'GES-2026-0912',
    countryCode: 'GH',
    region: 'Greater Accra',
    city: 'Accra',
    registeredAddress: '45 Ring Road Central, Accra',
    locationConsentGranted: true,
    latitude: 5.6037,
    longitude: -0.1870,
    currencyCode: 'GHS',
    languageCode: 'en',
    adminName: 'Dr. Kwame Mensah',
    adminEmail: 'headmaster@accraroyal.edu.gh',
    adminPhone: '+233244111222',
    adminTitle: 'Headmaster',
    estimatedUserCount: 1200,
    documentRefs: [SAMPLE_DOC],
    productMetadata: { schoolTier: 'SHS', boardingAvailable: true }
  });
  assert.equal(schoolApply.status, 201);
  const schoolAppData = schoolApply.body?.data as {
    applicationId: string;
    applicationRef: string;
    tenantId: string;
    tenantUid: string;
    status: string;
    lifecycleStatus: string;
    operationalAccessAllowed: boolean;
    locationSource: string;
    applicantStatusToken: string;
  };
  assert.equal(schoolAppData.status, 'PENDING_APPROVAL');
  assert.equal(schoolAppData.lifecycleStatus, 'PENDING_APPROVAL');
  assert.equal(schoolAppData.operationalAccessAllowed, false);
  assert.equal(schoolAppData.locationSource, 'EXPLICIT_GEOLOCATION');

  // Same tenantCode in GBS_HOSPITAL is allowed (product-scoped uniqueness), using manual address fallback!
  const hospitalApply = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
    systemCode: 'GBS_HOSPITAL',
    tenantCode: 'ACCRA-ROYAL-01',
    officialName: 'Korle Bu Specialist Annex',
    organizationType: 'HOSPITAL',
    countryCode: 'GH',
    region: 'Greater Accra',
    city: 'Accra',
    registeredAddress: '18 Guggisberg Avenue, Accra',
    locationConsentGranted: false,
    currencyCode: 'GHS',
    languageCode: 'en',
    adminName: 'Dr. Abena Osei',
    adminEmail: 'director@korlebuannex.health.gh',
    adminPhone: '+233244333444',
    documentRefs: [SAMPLE_DOC]
  });
  assert.equal(hospitalApply.status, 201);
  assert.equal((hospitalApply.body?.data as { locationSource: string }).locationSource, 'MANUAL_ADDRESS');

  // Onboard remaining 4 GBS product sectors (Exam, Loan, Police, Real Estate)
  const extraTenants = [
    { systemCode: 'GBS_EXAM', tenantCode: 'WAEC-HUB-01', officialName: 'West African Exam Centre', organizationType: 'EXAM_BOARD', adminEmail: 'director@examhub.org' },
    { systemCode: 'GBS_LOAN', tenantCode: 'ASHANTI-MFI-01', officialName: 'Ashanti Microfinance Ltd', organizationType: 'MICROFINANCE', adminEmail: 'ceo@ashantimfi.gh' },
    { systemCode: 'GBS_POLICE', tenantCode: 'GAR-CMD-01', officialName: 'Greater Accra Regional Command', organizationType: 'POLICE_COMMAND', adminEmail: 'commander@gar.police.gh' },
    { systemCode: 'GBS_REAL_ESTATE', tenantCode: 'GOLD-EST-01', officialName: 'Gold Coast Estates Group', organizationType: 'REAL_ESTATE', adminEmail: 'md@goldestates.gh' }
  ];
  let loanApplicationId = '';
  for (const item of extraTenants) {
    const r = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
      ...item,
      countryCode: 'GH',
      region: 'Ashanti',
      city: 'Kumasi',
      registeredAddress: '100 Commercial Street, Kumasi',
      locationConsentGranted: false,
      currencyCode: 'GHS',
      languageCode: 'en',
      adminName: 'Institutional Head',
      adminPhone: '+233201112233',
      documentRefs: [SAMPLE_DOC]
    });
    assert.equal(r.status, 201, `Failed onboarding ${item.systemCode}: ${JSON.stringify(r.body)}`);
    if (item.systemCode === 'GBS_LOAN') {
      loanApplicationId = String((r.body?.data as { applicationId: string }).applicationId);
    }
  }

  // 5. Duplicate & conflict enforcement
  const dupCode = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
    systemCode: 'GBS_SCHOOL',
    tenantCode: 'ACCRA-ROYAL-01',
    officialName: 'Different Name School',
    organizationType: 'SHS',
    countryCode: 'GH',
    region: 'Greater Accra',
    city: 'Accra',
    registeredAddress: '99 Street',
    locationConsentGranted: false,
    currencyCode: 'GHS',
    languageCode: 'en',
    adminName: 'Other Admin',
    adminEmail: 'other@school.gh',
    adminPhone: '+233209999999',
    documentRefs: [SAMPLE_DOC]
  });
  assert.equal(dupCode.status, 409);
  assert.equal(dupCode.body?.code, 'TENANT_CODE_ALREADY_EXISTS');

  const dupOrgName = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
    systemCode: 'GBS_SCHOOL',
    tenantCode: 'ACCRA-ROYAL-02',
    officialName: 'accra royal international academy', // case-insensitive duplicate!
    organizationType: 'SHS',
    countryCode: 'GH',
    region: 'Greater Accra',
    city: 'Accra',
    registeredAddress: '99 Street',
    locationConsentGranted: false,
    currencyCode: 'GHS',
    languageCode: 'en',
    adminName: 'Other Admin',
    adminEmail: 'other2@school.gh',
    adminPhone: '+233209999998',
    documentRefs: [SAMPLE_DOC]
  });
  assert.equal(dupOrgName.status, 409);
  assert.equal(dupOrgName.body?.code, 'DUPLICATE_ORGANIZATION_APPLICATION');

  const dupAdminEmail = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
    systemCode: 'GBS_SCHOOL',
    tenantCode: 'ACCRA-ROYAL-03',
    officialName: 'Totally Unique School',
    organizationType: 'SHS',
    countryCode: 'GH',
    region: 'Greater Accra',
    city: 'Accra',
    registeredAddress: '99 Street',
    locationConsentGranted: false,
    currencyCode: 'GHS',
    languageCode: 'en',
    adminName: 'Same Email Admin',
    adminEmail: 'HEADMASTER@ACCRAROYAL.EDU.GH',
    adminPhone: '+233209999997',
    documentRefs: [SAMPLE_DOC]
  });
  assert.equal(dupAdminEmail.status, 409);
  assert.equal(dupAdminEmail.body?.code, 'ADMIN_EMAIL_ALREADY_ASSOCIATED');

  // 6. Applicant status endpoint security & Developer queue redaction
  const badTokStatus = await reqJson(
    baseUrl,
    'GET',
    `/api/v1/tenants/onboarding/applications/${schoolAppData.applicationRef}/status`,
    undefined,
    { 'X-Applicant-Token': 'wrong-token-value-1234567890' }
  );
  assert.equal(badTokStatus.status, 401);

  const okTokStatus = await reqJson(
    baseUrl,
    'GET',
    `/api/v1/tenants/onboarding/applications/${schoolAppData.applicationRef}/status`,
    undefined,
    { 'X-Applicant-Token': schoolAppData.applicantStatusToken }
  );
  assert.equal(okTokStatus.status, 200);
  assert.equal((okTokStatus.body?.data as { operationalAccessAllowed: boolean; nextStep: string }).operationalAccessAllowed, false);
  assert.equal((okTokStatus.body?.data as { nextStep: string }).nextStep, 'AWAITING_DEVELOPER_REVIEW');

  // AUDITOR can read queue (redacted), CANNOT review/approve (403)
  const queueResp = await reqJson(baseUrl, 'GET', '/api/v1/tenants/onboarding/applications?status=PENDING_APPROVAL', undefined, auditor.headers);
  assert.equal(queueResp.status, 200);
  assert.equal((queueResp.body?.data as { total: number }).total, 6);
  assert.equal(JSON.stringify(queueResp.body).includes('applicantTokenHash'), false);

  const audReviewBlocked = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/tenants/onboarding/applications/${schoolAppData.applicationId}/review`,
    { decision: 'APPROVE', reviewNotes: 'Auditor cannot approve tenants.' },
    auditor.headers
  );
  assert.equal(audReviewBlocked.status, 403);

  // 7. REQUEST_CORRECTIONS -> Blocked direct APPROVE -> Applicant Resubmit -> APPROVE -> APPROVED_AWAITING_PAYMENT
  const reqCorr = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/tenants/onboarding/applications/${schoolAppData.applicationId}/review`,
    {
      decision: 'REQUEST_CORRECTIONS',
      reviewNotes: 'Please provide updated GES accreditation certificate.',
      correctionFields: ['registrationNumber', 'documentRefs']
    },
    sysAdmin.headers
  );
  assert.equal(reqCorr.status, 200);
  assert.equal((reqCorr.body?.data as { newApplicationState: string; newTenantState: string }).newApplicationState, 'CORRECTIONS_REQUESTED');
  assert.equal((reqCorr.body?.data as { newTenantState: string }).newTenantState, 'PENDING_APPROVAL');

  const approveBeforeResubmit = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/tenants/onboarding/applications/${schoolAppData.applicationId}/review`,
    { decision: 'APPROVE', reviewNotes: 'Cannot approve while corrections pending.' },
    owner.headers
  );
  assert.equal(approveBeforeResubmit.status, 409);
  assert.equal(approveBeforeResubmit.body?.code, 'CORRECTIONS_STILL_OUTSTANDING');

  // Applicant resubmits corrections
  const resub = await reqJson(
    baseUrl,
    'PATCH',
    `/api/v1/tenants/onboarding/applications/${schoolAppData.applicationRef}/resubmit`,
    {
      registrationNumber: 'GES-2026-0912-VERIFIED',
      documentRefs: [{ ...SAMPLE_DOC, fileName: 'ges_accredited_2026.pdf', sha256Checksum: 'b'.repeat(64) }],
      applicantNote: 'Uploaded certified GES accreditation certificate.'
    },
    { 'X-Applicant-Token': schoolAppData.applicantStatusToken }
  );
  assert.equal(resub.status, 200);
  assert.equal((resub.body?.data as { submissionVersion: number; newState: string }).submissionVersion, 2);
  assert.equal((resub.body?.data as { newState: string }).newState, 'PENDING_APPROVAL');

  // Signed Layer B check BEFORE approval MUST block operational access AND block external mapping sync
  const schoolSdk = new GbsCentralServiceClient({
    controlPlaneBaseUrl: baseUrl,
    systemCode: 'GBS_SCHOOL',
    keyId: school.credential!.keyId,
    signingSecret: school.credential!.rawSecret
  });
  const hospitalSdk = new GbsCentralServiceClient({
    controlPlaneBaseUrl: baseUrl,
    systemCode: 'GBS_HOSPITAL',
    keyId: hospital.credential!.keyId,
    signingSecret: hospital.credential!.rawSecret
  });

  const preCheck = await schoolSdk.checkTenantEntitlement({ tenantCode: 'ACCRA-ROYAL-01' });
  assert.equal(preCheck.httpStatus, 200);
  assert.equal((preCheck.body as { data: { canOperate: boolean; lifecycleStatus: string } }).data.canOperate, false);
  assert.equal((preCheck.body as { data: { lifecycleStatus: string } }).data.lifecycleStatus, 'PENDING_APPROVAL');

  const preSyncBlocked = await schoolSdk.syncTenantMapping({
    tenantUid: schoolAppData.tenantUid,
    externalTenantId: 'local-school-001',
    activeUserCount: 25
  });
  assert.equal(preSyncBlocked.httpStatus, 403);
  assert.equal((preSyncBlocked.body as { code: string }).code, 'TENANT_NOT_APPROVED');

  // Developer APPROVES school application -> transitions strictly to APPROVED_AWAITING_PAYMENT (still not ACTIVE until payment+license!)
  const approveSchool = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/tenants/onboarding/applications/${schoolAppData.applicationId}/review`,
    { decision: 'APPROVE', reviewNotes: 'All GES documents and location consent verified.' },
    owner.headers
  );
  assert.equal(approveSchool.status, 200);
  const approveOut = approveSchool.body?.data as {
    previousTenantState: string;
    newTenantState: string;
    operationalAccessAllowed: boolean;
  };
  assert.equal(approveOut.previousTenantState, 'PENDING_APPROVAL');
  assert.equal(approveOut.newTenantState, 'APPROVED_AWAITING_PAYMENT');
  assert.equal(approveOut.operationalAccessAllowed, false);

  // Double-reviewing finalized application rejected (409)
  const doubleReview = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/tenants/onboarding/applications/${schoolAppData.applicationId}/review`,
    { decision: 'REJECT', reviewNotes: 'Trying to override already approved app.' },
    owner.headers
  );
  assert.equal(doubleReview.status, 409);
  assert.equal(doubleReview.body?.code, 'APPLICATION_ALREADY_DECIDED');

  // Developer REJECTS Loan application
  const rejectLoan = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/tenants/onboarding/applications/${loanApplicationId}/review`,
    { decision: 'REJECT', reviewNotes: 'Missing Bank of Ghana operating license.' },
    owner.headers
  );
  assert.equal(rejectLoan.status, 200);
  assert.equal((rejectLoan.body?.data as { newTenantState: string }).newTenantState, 'REJECTED');

  // 8. SDK signed sync allowed for APPROVED_AWAITING_PAYMENT; operational access still false until ACTIVE
  const syncOk = await schoolSdk.syncTenantMapping({
    tenantUid: schoolAppData.tenantUid,
    externalTenantId: 'local-school-001',
    activeUserCount: 420
  });
  assert.equal(syncOk.httpStatus, 200);

  const postApproveCheck = await schoolSdk.checkTenantEntitlement({ externalTenantId: 'local-school-001' });
  assert.equal(postApproveCheck.httpStatus, 200);
  assert.equal((postApproveCheck.body as { data: { canOperate: boolean; lifecycleStatus: string } }).data.canOperate, false);
  assert.equal((postApproveCheck.body as { data: { lifecycleStatus: string } }).data.lifecycleStatus, 'APPROVED_AWAITING_PAYMENT');

  // 9. Strict Cross-Product Tenant Isolation: GBS_HOSPITAL querying GBS_SCHOOL's tenantUid returns UNREGISTERED
  const crossProductProbe = await hospitalSdk.checkTenantEntitlement({ tenantUid: schoolAppData.tenantUid });
  assert.equal(crossProductProbe.httpStatus, 200);
  assert.equal((crossProductProbe.body as { data: { registered: boolean; canOperate: boolean } }).data.registered, false);
  assert.equal((crossProductProbe.body as { data: { canOperate: boolean } }).data.canOperate, false);

  // 10. Global Tenant Directory Search, Filter, Counters & Detail View
  const dirAll = await reqJson(baseUrl, 'GET', '/api/v1/tenants?page=1&limit=20', undefined, owner.headers);
  assert.equal(dirAll.status, 200);
  const dirData = dirAll.body?.data as {
    pagination: { total: number };
    summaryByStatus: Record<string, number>;
  };
  assert.equal(dirData.pagination.total, 6);
  assert.equal(dirData.summaryByStatus.APPROVED_AWAITING_PAYMENT, 1);
  assert.equal(dirData.summaryByStatus.REJECTED, 1);
  assert.equal(dirData.summaryByStatus.PENDING_APPROVAL, 4);

  const dirFiltered = await reqJson(
    baseUrl,
    'GET',
    '/api/v1/tenants?systemCode=GBS_SCHOOL&q=Accra',
    undefined,
    auditor.headers
  );
  assert.equal(dirFiltered.status, 200);
  assert.equal((dirFiltered.body?.data as { tenants: unknown[] }).tenants.length, 1);

  const detail = await reqJson(baseUrl, 'GET', `/api/v1/tenants/${schoolAppData.tenantId}`, undefined, owner.headers);
  assert.equal(detail.status, 200);
  assert.equal((detail.body?.data as { tenant: { externalTenantId: string; activeUserCount: number } }).tenant.externalTenantId, 'local-school-001');
  assert.equal((detail.body?.data as { tenant: { activeUserCount: number } }).tenant.activeUserCount, 420);
  assert.equal(JSON.stringify(detail.body).includes('applicantTokenHash'), false);
});

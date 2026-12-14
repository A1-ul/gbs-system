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
});

after(async () => {
  if (server) await new Promise<void>((r) => server.close(() => r()));
  await resetDb();
  await disconnectPrisma();
});

test('Phase 13: Google Maps Proxy, Explicit Consent vs Manual Address, Anti-Tracking Guards, Verification & Geographic Clustering', async () => {
  const env = getEnv();
  const boot = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'owner.p13@gbs.example', fullName: 'Phase13 Owner', password: 'Owner#Phase13Strong2026!' },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner = await loginFullControl('owner.p13@gbs.example', 'Owner#Phase13Strong2026!');
  const auditor = await provisionDev(owner.headers, 'aud.p13@gbs.example', 'Phase13 Auditor', 'AUDITOR', 'Aud#Phase13Strong2026!');

  // 1. Maps Config & Honest 503 when GOOGLE_MAPS_SERVER_API_KEY is unconfigured in Vault
  const mapsCfg = await reqJson(baseUrl, 'GET', '/api/v1/locations/maps/config', undefined, owner.headers);
  assert.equal(mapsCfg.status, 200);
  assert.equal((mapsCfg.body?.data as { configured: boolean; credentialsStoredServerSideOnly: boolean }).configured, false);
  assert.equal((mapsCfg.body?.data as { credentialsStoredServerSideOnly: boolean }).credentialsStoredServerSideOnly, true);

  const geocodeUnconf = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/locations/maps/geocode',
    { address: 'Liberation Road, Accra', countryCode: 'GH' },
    owner.headers
  );
  assert.equal(geocodeUnconf.status, 503);
  assert.equal(geocodeUnconf.body?.code, 'MAPS_PROVIDER_NOT_CONFIGURED');

  // 2. Register GBS_SCHOOL & GBS_HOSPITAL and onboard 4 tenants (2 Accra, 1 Kumasi, 1 Manual-only Tamale)
  const regSys = async (code: string, name: string, cat: string) => {
    const slug = code.toLowerCase().replace(/_/g, '-');
    const r = await reqJson(baseUrl, 'POST', '/api/v1/systems', {
      systemCode: code,
      displayName: name,
      productCategory: cat,
      serviceIdentity: `${slug}-loc-svc`,
      apiBaseUrl: `https://${slug}.gbs-system.example`,
      apiVersion: 'v1',
      healthEndpoint: `https://${slug}.gbs-system.example/health`,
      commandEndpoint: `https://${slug}.gbs-system.example/commands`,
      tenantMappingSchema: { id: 'id' },
      supportedCommands: ['LOCK', 'UNLOCK'],
      capabilities: { healthChecks: true, securityReporting: true, auditIntegration: true, licenseIntegration: true, pricingIntegration: true }
    }, owner.headers);
    const id = String((r.body?.data as { system: { id: string } }).system.id);
    await reqJson(baseUrl, 'POST', `/api/v1/systems/${id}/verify`, { securityReviewNotes: 'Verified locations test product.' }, owner.headers);
    await reqJson(baseUrl, 'POST', `/api/v1/systems/${id}/approve`, {}, owner.headers);
  };
  await regSys('GBS_SCHOOL', 'GBS School System', 'EDUCATION');
  await regSys('GBS_HOSPITAL', 'GBS Hospital System', 'HEALTHCARE');

  const createTenant = async (systemCode: string, code: string, name: string, city: string, region: string, email: string) => {
    const r = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
      systemCode,
      tenantCode: code,
      officialName: name,
      organizationType: systemCode === 'GBS_SCHOOL' ? 'SHS' : 'HOSPITAL',
      countryCode: 'GH',
      region,
      city,
      registeredAddress: `1 Main Road, ${city}`,
      locationConsentGranted: false,
      currencyCode: 'GHS',
      languageCode: 'en',
      adminName: 'Org Admin',
      adminEmail: email,
      adminPhone: '+233244123456',
      documentRefs: [{ documentType: 'CERT', fileName: 'cert.pdf', mimeType: 'application/pdf', sizeBytes: 12000, sha256Checksum: '2'.repeat(64), storageRef: 'vault://cert.pdf' }]
    });
    assert.equal(r.status, 201);
    return String((r.body?.data as { tenantId: string }).tenantId);
  };

  const accraSchoolId = await createTenant('GBS_SCHOOL', 'ACC-SCH-01', 'Accra Grammar SHS', 'Accra', 'Greater Accra', 'head@accragrammar.gh');
  const accraHospId = await createTenant('GBS_HOSPITAL', 'ACC-HOSP-01', 'Accra Ridge Medical Centre', 'Accra', 'Greater Accra', 'md@accraridge.gh');
  const kumasiSchoolId = await createTenant('GBS_SCHOOL', 'KUM-SCH-01', 'Kumasi Prempeh Academy', 'Kumasi', 'Ashanti', 'head@kumasiprempeh.gh');
  const tamaleManualId = await createTenant('GBS_SCHOOL', 'TAM-SCH-01', 'Tamale Northern College', 'Tamale', 'Northern', 'head@tamalecollege.gh');

  // 3. Privacy & Anti-Tracking Guards (API + PostgreSQL CHECK Constraints)
  // 3a. EXPLICIT_GEOLOCATION without consentGranted=true -> 400
  const unconsentedGeo = await reqJson(
    baseUrl,
    'PUT',
    `/api/v1/locations/tenants/${accraSchoolId}`,
    {
      registeredAddress: '10 Oxford Street, Osu, Accra',
      city: 'Accra',
      region: 'Greater Accra',
      countryCode: 'GH',
      source: 'EXPLICIT_GEOLOCATION',
      consentGranted: false,
      latitude: 5.56,
      longitude: -0.18,
      updateReason: 'Attempt without explicit consent.'
    },
    owner.headers
  );
  assert.equal(unconsentedGeo.status, 400);
  assert.equal(unconsentedGeo.body?.code, 'EXPLICIT_LOCATION_CONSENT_REQUIRED');

  // 3b. Covert worker GPS tracking payload blocked -> 400 COVERT_TRACKING_PROHIBITED
  const covertWorker = await reqJson(
    baseUrl,
    'PUT',
    `/api/v1/locations/tenants/${accraSchoolId}`,
    {
      registeredAddress: '10 Oxford Street, Accra',
      city: 'Accra',
      region: 'Greater Accra',
      countryCode: 'GH',
      source: 'MANUAL_ADDRESS',
      consentGranted: false,
      workerId: 'teacher-007',
      updateReason: 'Should be blocked'
    },
    owner.headers
  );
  assert.equal(covertWorker.status, 400);
  assert.equal(covertWorker.body?.code, 'COVERT_TRACKING_PROHIBITED');

  // 3c. Direct DB CHECK constraints enforce explicit consent & zero worker tracking!
  let dbConsentBlocked = false;
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "tenant_locations" ("id","tenantId","registeredAddress","city","region","countryCode","latitude","longitude","source","consentGranted","updatedAt")
       VALUES ($1::uuid,$2::uuid,'1 Raw St','Accra','Accra','GH',5.60,-0.18,'EXPLICIT_GEOLOCATION',false,NOW())`,
      crypto.randomUUID(),
      accraSchoolId
    );
  } catch (err) {
    if (String(err).includes('23514') || String(err).includes('tenant_locations_explicit_consent_chk')) dbConsentBlocked = true;
  }
  assert.equal(dbConsentBlocked, true, 'PostgreSQL CHECK constraint must block unconsented EXPLICIT_GEOLOCATION.');

  let dbWorkerTrackBlocked = false;
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "tenant_locations" ("id","tenantId","registeredAddress","city","region","countryCode","source","consentGranted","locationHistoryJson","updatedAt")
       VALUES ($1::uuid,$2::uuid,'1 Raw St','Accra','Accra','GH','MANUAL_ADDRESS',false,'[{"employeeGpsTrack":true}]'::jsonb,NOW())`,
      crypto.randomUUID(),
      accraSchoolId
    );
  } catch (err) {
    if (String(err).includes('23514') || String(err).includes('tenant_locations_no_worker_tracking_chk')) dbWorkerTrackBlocked = true;
  }
  assert.equal(dbWorkerTrackBlocked, true, 'PostgreSQL CHECK constraint must block worker GPS tracking records.');

  // 4. Register explicit consented coordinates for Accra (2 orgs) & Kumasi (1 org), plus manual fallback for Tamale
  assert.equal(
    (await reqJson(baseUrl, 'PUT', `/api/v1/locations/tenants/${accraSchoolId}`, {
      registeredAddress: '10 Independence Ave, Accra',
      city: 'Accra',
      region: 'Greater Accra',
      countryCode: 'GH',
      source: 'EXPLICIT_GEOLOCATION',
      consentGranted: true,
      consentNoticeText: 'Institutional head explicitly consented to register campus headquarters coordinates.',
      latitude: 5.6037,
      longitude: -0.1870,
      updateReason: 'Initial campus registration'
    }, owner.headers)).status,
    200
  );
  assert.equal(
    (await reqJson(baseUrl, 'PUT', `/api/v1/locations/tenants/${accraHospId}`, {
      registeredAddress: '22 Castle Road, Ridge, Accra',
      city: 'Accra',
      region: 'Greater Accra',
      countryCode: 'GH',
      source: 'EXPLICIT_GEOLOCATION',
      consentGranted: true,
      consentNoticeText: 'Hospital director explicitly consented to register facility premises.',
      latitude: 5.5560,
      longitude: -0.2057,
      updateReason: 'Initial hospital registration'
    }, owner.headers)).status,
    200
  );
  assert.equal(
    (await reqJson(baseUrl, 'PUT', `/api/v1/locations/tenants/${kumasiSchoolId}`, {
      registeredAddress: '45 Harper Road, Adum, Kumasi',
      city: 'Kumasi',
      region: 'Ashanti',
      countryCode: 'GH',
      source: 'EXPLICIT_GEOLOCATION',
      consentGranted: true,
      consentNoticeText: 'Campus administrator consented to premises coordinates.',
      latitude: 6.6885,
      longitude: -1.6244,
      updateReason: 'Initial Kumasi campus registration'
    }, owner.headers)).status,
    200
  );
  assert.equal(
    (await reqJson(baseUrl, 'PUT', `/api/v1/locations/tenants/${tamaleManualId}`, {
      registeredAddress: 'Plot 14 Bolga Road, Tamale',
      city: 'Tamale',
      region: 'Northern',
      countryCode: 'GH',
      source: 'MANUAL_ADDRESS',
      consentGranted: false,
      updateReason: 'Applicant declined GPS permission; registered manual street address.'
    }, owner.headers)).status,
    200
  );

  // 5. Developer Location Verification
  const verifyAccra = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/locations/tenants/${accraSchoolId}/verify`,
    { decision: 'VERIFIED', verificationNotes: 'Verified campus coordinates against official GES register.' },
    owner.headers
  );
  assert.equal(verifyAccra.status, 200);
  assert.equal((verifyAccra.body?.data as { location: { verificationStatus: string } }).location.verificationStatus, 'VERIFIED');

  // 6. Global Multi-Product Map Directory, Grid Clustering, Bounding Box & Contact Redaction!
  const mapAll = await reqJson(baseUrl, 'GET', '/api/v1/locations/map?clusterPrecision=0.5', undefined, owner.headers);
  assert.equal(mapAll.status, 200);
  const mapData = mapAll.body?.data as {
    totalTenants: number;
    pinnedCount: number;
    unpinnedManualCount: number;
    clusters: Array<{ tenantCount: number; systemBreakdown: Record<string, number> }>;
    pins: Array<{ tenantName: string; contacts: { adminEmail: string } | null; verificationStatus: string; licenseStatus: string; subscriptionStatus: string }>;
  };
  assert.equal(mapData.totalTenants, 4);
  assert.equal(mapData.pinnedCount, 3);
  assert.equal(mapData.unpinnedManualCount, 1);
  assert.equal(mapData.clusters.length, 2, 'Accra (2 orgs) + Kumasi (1 org) should produce 2 geographic clusters.');
  const accraCluster = mapData.clusters.find((c) => c.tenantCount === 2);
  assert.ok(accraCluster);
  assert.equal(accraCluster.systemBreakdown.GBS_SCHOOL, 1);
  assert.equal(accraCluster.systemBreakdown.GBS_HOSPITAL, 1);
  assert.ok(mapData.pins[0].contacts?.adminEmail, 'DEVELOPER_OWNER must see permitted contact details.');

  // AUDITOR receives contact details redacted cleanly (null)
  const mapAuditor = await reqJson(baseUrl, 'GET', '/api/v1/locations/map', undefined, auditor.headers);
  assert.equal(mapAuditor.status, 200);
  const audPins = (mapAuditor.body?.data as { pins: Array<{ contacts: unknown }> }).pins;
  assert.equal(audPins.every((p) => p.contacts === null), true, 'AUDITOR should not receive personal admin contacts on map view.');

  // Bounding-box filter isolating Accra only
  const bboxAccra = await reqJson(
    baseUrl,
    'GET',
    '/api/v1/locations/map?minLat=5.0&maxLat=6.0&minLng=-1.0&maxLng=0.5',
    undefined,
    owner.headers
  );
  assert.equal(bboxAccra.status, 200);
  assert.equal((bboxAccra.body?.data as { totalTenants: number }).totalTenants, 2);
});

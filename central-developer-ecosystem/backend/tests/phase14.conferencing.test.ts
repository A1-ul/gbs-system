import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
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

test('Phase 14: Authenticated WebRTC/SFU Conferencing, Ephemeral TURN, Host Controls, Recording Consent Lock & Token Revocation', async () => {
  const env = getEnv();
  const boot = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/identity/bootstrap',
    { email: 'owner.p14@gbs.example', fullName: 'Phase14 Host Owner', password: 'Owner#Phase14Strong2026!' },
    { 'X-Bootstrap-Token': env.INITIAL_BOOTSTRAP_TOKEN || '' }
  );
  assert.equal(boot.status, 201);
  const owner = await loginFullControl('owner.p14@gbs.example', 'Owner#Phase14Strong2026!');

  // 1. Register GBS_SCHOOL & GBS_HOSPITAL and onboard 2 approved + 1 unapproved tenant
  const regSys = async (code: string, name: string, cat: string) => {
    const slug = code.toLowerCase().replace(/_/g, '-');
    const r = await reqJson(baseUrl, 'POST', '/api/v1/systems', {
      systemCode: code,
      displayName: name,
      productCategory: cat,
      serviceIdentity: `${slug}-conf-svc`,
      apiBaseUrl: `https://${slug}.gbs-system.example`,
      apiVersion: 'v1',
      healthEndpoint: `https://${slug}.gbs-system.example/health`,
      commandEndpoint: `https://${slug}.gbs-system.example/commands`,
      tenantMappingSchema: { id: 'id' },
      supportedCommands: ['LOCK', 'UNLOCK'],
      capabilities: { healthChecks: true, securityReporting: true, auditIntegration: true, licenseIntegration: true, pricingIntegration: true }
    }, owner.headers);
    const id = String((r.body?.data as { system: { id: string } }).system.id);
    await reqJson(baseUrl, 'POST', `/api/v1/systems/${id}/verify`, { securityReviewNotes: 'Verified comms test product.' }, owner.headers);
    await reqJson(baseUrl, 'POST', `/api/v1/systems/${id}/approve`, {}, owner.headers);
  };
  await regSys('GBS_SCHOOL', 'GBS School System', 'EDUCATION');
  await regSys('GBS_HOSPITAL', 'GBS Hospital System', 'HEALTHCARE');

  const createTenant = async (systemCode: string, code: string, name: string, email: string, approve: boolean) => {
    const r = await reqJson(baseUrl, 'POST', '/api/v1/tenants/onboarding/apply', {
      systemCode,
      tenantCode: code,
      officialName: name,
      organizationType: systemCode === 'GBS_SCHOOL' ? 'SHS' : 'HOSPITAL',
      countryCode: 'GH',
      region: 'Greater Accra',
      city: 'Accra',
      registeredAddress: '10 Central Way',
      locationConsentGranted: false,
      currencyCode: 'GHS',
      languageCode: 'en',
      adminName: 'Director',
      adminEmail: email,
      adminPhone: '+233244555000',
      documentRefs: [{ documentType: 'CERT', fileName: 'cert.pdf', mimeType: 'application/pdf', sizeBytes: 12000, sha256Checksum: '3'.repeat(64), storageRef: 'vault://cert.pdf' }]
    });
    const d = r.body?.data as { applicationId: string; tenantId: string };
    if (approve) {
      await reqJson(baseUrl, 'POST', `/api/v1/tenants/onboarding/applications/${d.applicationId}/review`, { decision: 'APPROVE', reviewNotes: 'Approved.' }, owner.headers);
    }
    return d.tenantId;
  };

  const schoolTenantId = await createTenant('GBS_SCHOOL', 'CONF-SCH-1', 'Accra Royal SHS', 'head@conf-sch.gh', true);
  const hospTenantId = await createTenant('GBS_HOSPITAL', 'CONF-HOSP-1', 'Ridge Clinic', 'md@conf-hosp.gh', true);
  const unapprovedId = await createTenant('GBS_SCHOOL', 'CONF-UNAPP-1', 'Pending Academy', 'head@pending.gh', false);

  // 2. Honest Media Config Before Vault Configuration
  const cfgBefore = await reqJson(baseUrl, 'GET', '/api/v1/conferencing/media-config', undefined, owner.headers);
  assert.equal(cfgBefore.status, 200);
  assert.equal((cfgBefore.body?.data as { sfuConfigured: boolean; liveCallsSimulated: boolean }).sfuConfigured, false);
  assert.equal((cfgBefore.body?.data as { liveCallsSimulated: boolean }).liveCallsSimulated, false);

  // Inviting unapproved tenant blocked (403)
  const badInvite = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/conferencing/rooms',
    { title: 'Should Fail', callType: 'VIDEO_CALL', invitedTenantIds: [unapprovedId] },
    owner.headers
  );
  assert.equal(badInvite.status, 403);
  assert.equal(badInvite.body?.code, 'UNAPPROVED_TENANT_CONFERENCE_BLOCKED');

  // 3. Schedule Multi-Tenant Conference (recording MUST default to false!)
  const createRoom = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/conferencing/rooms',
    {
      title: 'Q4 Multi-Tenant GBS Governance Briefing',
      callType: 'MULTI_TENANT_CONFERENCE',
      sfuProvider: 'LIVEKIT',
      waitingRoomEnabled: true,
      invitedTenantIds: [schoolTenantId, hospTenantId]
    },
    owner.headers
  );
  assert.equal(createRoom.status, 201);
  const roomData = createRoom.body?.data as {
    room: { id: string; roomCode: string; recordingEnabled: boolean; status: string };
    hostInvitation: { participantId: string; inviteSecret: string };
    tenantInvitations: Array<{ participantId: string; tenantId: string; admissionStatus: string; inviteSecret: string }>;
  };
  assert.equal(roomData.room.recordingEnabled, false);
  assert.equal(roomData.tenantInvitations.length, 2);
  assert.equal(roomData.tenantInvitations[0].admissionStatus, 'WAITING_ADMISSION');

  const schoolInvite = roomData.tenantInvitations.find((t) => t.tenantId === schoolTenantId)!;

  // 4. Attempting to join BEFORE SFU is configured in Vault honestly returns 503 SFU_MEDIA_NOT_CONFIGURED!
  const unconfJoin = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/conferencing/rooms/${roomData.room.roomCode}/join-token`,
    { inviteSecret: roomData.hostInvitation.inviteSecret }
  );
  assert.equal(unconfJoin.status, 503);
  assert.equal(unconfJoin.body?.code, 'SFU_MEDIA_NOT_CONFIGURED');

  // Provision SFU & TURN secrets cleanly inside Phase 5 Managed Secrets Vault
  const turnSecretVal = 'turn_shared_secret_phase14_99887766';
  await reqJson(baseUrl, 'POST', '/api/v1/governance/secrets', { secretKey: 'SFU_SERVER_URL', scope: 'COMMS', plaintextValue: 'wss://sfu.gbs-comms.example' }, owner.headers);
  await reqJson(baseUrl, 'POST', '/api/v1/governance/secrets', { secretKey: 'SFU_API_SECRET', scope: 'COMMS', plaintextValue: 'sfu_signing_secret_phase14_super_strong_key' }, owner.headers);
  await reqJson(baseUrl, 'POST', '/api/v1/governance/secrets', { secretKey: 'TURN_SERVER_URL', scope: 'COMMS', plaintextValue: 'turns:turn.gbs-comms.example:5349' }, owner.headers);
  await reqJson(baseUrl, 'POST', '/api/v1/governance/secrets', { secretKey: 'TURN_SHARED_SECRET', scope: 'COMMS', plaintextValue: turnSecretVal }, owner.headers);

  // Confirm /media-config NEVER leaks raw secret values!
  const cfgAfter = await reqJson(baseUrl, 'GET', '/api/v1/conferencing/media-config', undefined, owner.headers);
  assert.equal((cfgAfter.body?.data as { sfuConfigured: boolean; turnConfigured: boolean }).sfuConfigured, true);
  assert.equal((cfgAfter.body?.data as { turnConfigured: boolean }).turnConfigured, true);
  assert.equal(JSON.stringify(cfgAfter.body).includes(turnSecretVal), false);

  // 5. Unauthorized Participant & Waiting Room Protection
  const intruderJoin = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/conferencing/rooms/${roomData.room.roomCode}/join-token`,
    { inviteSecret: 'forged_random_secret_1234567890' }
  );
  assert.equal(intruderJoin.status, 401);

  const waitingJoin = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/conferencing/rooms/${roomData.room.roomCode}/join-token`,
    { inviteSecret: schoolInvite.inviteSecret }
  );
  assert.equal(waitingJoin.status, 403);
  assert.equal(waitingJoin.body?.code, 'ADMISSION_REQUIRED_BY_HOST');

  // Host joins & transitions room to LIVE; Host admits School tenant
  const hostJoin = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/conferencing/rooms/${roomData.room.roomCode}/join-token`,
    { inviteSecret: roomData.hostInvitation.inviteSecret }
  );
  assert.equal(hostJoin.status, 200);
  const hostToken = String((hostJoin.body?.data as { token: string }).token);
  // Ephemeral TURN credential generated without leaking long-term TURN_SHARED_SECRET
  assert.equal(JSON.stringify(hostJoin.body).includes(turnSecretVal), false);

  assert.equal(
    (await reqJson(baseUrl, 'POST', `/api/v1/conferencing/rooms/${roomData.room.id}/participants/${schoolInvite.participantId}/admit`, {}, owner.headers)).status,
    200
  );

  const schoolJoin = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/conferencing/rooms/${roomData.room.roomCode}/join-token`,
    { inviteSecret: schoolInvite.inviteSecret }
  );
  assert.equal(schoolJoin.status, 200);
  const schoolToken = String((schoolJoin.body?.data as { token: string }).token);

  // Independent SFU token verification passes
  const verifyOk = await reqJson(baseUrl, 'POST', '/api/v1/conferencing/tokens/verify', { token: schoolToken });
  assert.equal(verifyOk.status, 200);
  assert.equal((verifyOk.body?.data as { valid: boolean }).valid, true);

  // 6. Host Media Controls + Voice-Call Camera Lock + Participant Removal Instant Token Revocation
  const ctrlRes = await reqJson(
    baseUrl,
    'PATCH',
    `/api/v1/conferencing/rooms/${roomData.room.id}/participants/${schoolInvite.participantId}/controls`,
    { micEnabled: false, cameraEnabled: true, screenShareAllowed: true, screenSharingActive: true },
    owner.headers
  );
  assert.equal(ctrlRes.status, 200);

  // Voice-only room blocks enabling camera
  const voiceRoom = await reqJson(
    baseUrl,
    'POST',
    '/api/v1/conferencing/rooms',
    { title: 'Voice Support Call', callType: 'VOICE_CALL', waitingRoomEnabled: false, invitedTenantIds: [schoolTenantId] },
    owner.headers
  );
  const voiceData = voiceRoom.body?.data as { room: { id: string }; tenantInvitations: Array<{ participantId: string }> };
  const voiceCamAttempt = await reqJson(
    baseUrl,
    'PATCH',
    `/api/v1/conferencing/rooms/${voiceData.room.id}/participants/${voiceData.tenantInvitations[0].participantId}/controls`,
    { cameraEnabled: true },
    owner.headers
  );
  assert.equal(voiceCamAttempt.status, 400);
  assert.equal(voiceCamAttempt.body?.code, 'CAMERA_DISABLED_IN_VOICE_CALL');

  // Remove School participant -> immediately revokes their live token!
  assert.equal(
    (await reqJson(
      baseUrl,
      'POST',
      `/api/v1/conferencing/rooms/${roomData.room.id}/participants/${schoolInvite.participantId}/remove`,
      { removalReason: 'Disruptive screen sharing removed by host.' },
      owner.headers
    )).status,
    200
  );
  const verifyRemoved = await reqJson(baseUrl, 'POST', '/api/v1/conferencing/tokens/verify', { token: schoolToken });
  assert.equal(verifyRemoved.status, 401);
  assert.equal(verifyRemoved.body?.code, 'PARTICIPANT_NOT_ADMITTED');

  const rejoinBlocked = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/conferencing/rooms/${roomData.room.roomCode}/join-token`,
    { inviteSecret: schoolInvite.inviteSecret }
  );
  assert.equal(rejoinBlocked.status, 403);
  assert.equal(rejoinBlocked.body?.code, 'PARTICIPANT_REMOVED');

  // 7. Recording Legal Consent Enforcement (API + PostgreSQL CHECK Constraint)
  const illegalRec = await reqJson(
    baseUrl,
    'PATCH',
    `/api/v1/conferencing/rooms/${roomData.room.id}/recording`,
    { recordingEnabled: true, recordingLegalConsentDisclosed: false },
    owner.headers
  );
  assert.equal(illegalRec.status, 400);
  assert.equal(illegalRec.body?.code, 'RECORDING_LEGAL_CONSENT_REQUIRED');

  let dbRecBlocked = false;
  try {
    await prisma.$executeRawUnsafe(
      `UPDATE "conference_rooms" SET "recordingEnabled" = true WHERE "id" = $1::uuid`,
      roomData.room.id
    );
  } catch (err) {
    if (String(err).includes('23514') || String(err).includes('conference_rooms_recording_consent_chk')) dbRecBlocked = true;
  }
  assert.equal(dbRecBlocked, true, 'PostgreSQL CHECK constraint must block unauthorized covert recording.');

  const legalRecOk = await reqJson(
    baseUrl,
    'PATCH',
    `/api/v1/conferencing/rooms/${roomData.room.id}/recording`,
    {
      recordingEnabled: true,
      recordingLegalConsentDisclosed: true,
      recordingLegalBasis: 'All participating institutional heads provided recorded consent for governance minutes.'
    },
    owner.headers
  );
  assert.equal(legalRecOk.status, 200);

  // 8. Connection Quality Telemetry, Termination & History
  const qualRes = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/conferencing/rooms/${roomData.room.id}/quality`,
    {
      participantId: roomData.hostInvitation.participantId,
      rttMs: 42,
      jitterMs: 5.1,
      packetLossPct: 0.2,
      bitrateKbps: 1850,
      iceState: 'connected'
    },
    owner.headers
  );
  assert.equal(qualRes.status, 201);
  assert.equal((qualRes.body?.data as { metric: { grade: string } }).metric.grade, 'EXCELLENT');

  // Terminate conference -> invalidates host token too!
  const termRes = await reqJson(
    baseUrl,
    'POST',
    `/api/v1/conferencing/rooms/${roomData.room.id}/terminate`,
    { reason: 'Governance briefing concluded.' },
    owner.headers
  );
  assert.equal(termRes.status, 200);
  assert.equal((termRes.body?.data as { room: { status: string } }).room.status, 'ENDED');

  const verifyAfterTerm = await reqJson(baseUrl, 'POST', '/api/v1/conferencing/tokens/verify', { token: hostToken });
  assert.equal(verifyAfterTerm.status, 401);
  assert.equal(verifyAfterTerm.body?.code, 'CONFERENCE_ENDED');

  const history = await reqJson(baseUrl, 'GET', '/api/v1/conferencing/rooms', undefined, owner.headers);
  assert.equal(history.status, 200);
  assert.equal((history.body?.data as { rooms: unknown[] }).rooms.length, 2);
});

import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { Prisma } from '@prisma/client';
import { getPrisma } from '../../core/database/prisma';
import { generateOpaqueToken } from '../../core/crypto/tokens';
import { AppError } from '../../core/errors/AppError';
import { resolveRuntimeSecretForInternalService } from '../permissions/secretsVault.service';

const PUBLIC_STUN_FALLBACKS = ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];

function generateRoomCode(): string {
  const yr = new Date().getUTCFullYear();
  return `CNF-${yr}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function hashInviteSecret(rawSecret: string): string {
  return crypto.createHash('sha256').update(`gbs_conf_invite:${rawSecret.trim()}`, 'utf8').digest('hex');
}

/**
 * Computes RFC 5766 time-limited ephemeral TURN credentials without ever exposing the long-term TURN shared secret.
 */
function buildEphemeralTurnIceServer(turnUrl: string, sharedSecret: string, userId: string, ttlSeconds: number) {
  const expiryUnix = Math.floor(Date.now() / 1000) + ttlSeconds;
  const username = `${expiryUnix}:${userId}`;
  const credential = crypto.createHmac('sha1', sharedSecret).update(username).digest('base64');
  return {
    urls: [turnUrl],
    username,
    credential,
    expiresAt: new Date(expiryUnix * 1000).toISOString()
  };
}

/**
 * Honest WebRTC SFU & STUN/TURN infrastructure readiness check.
 * Never returns raw API keys, secrets, or long-term TURN credentials!
 */
export async function getConferencingMediaConfig() {
  const [sfuUrl, sfuSecret, turnUrl, turnSecret] = await Promise.all([
    resolveRuntimeSecretForInternalService('SFU_SERVER_URL'),
    resolveRuntimeSecretForInternalService('SFU_API_SECRET'),
    resolveRuntimeSecretForInternalService('TURN_SERVER_URL'),
    resolveRuntimeSecretForInternalService('TURN_SHARED_SECRET')
  ]);

  return {
    sfuConfigured: Boolean(sfuUrl && sfuSecret),
    sfuEndpointHost: sfuUrl ? new URL(sfuUrl.value).hostname : null,
    turnConfigured: Boolean(turnUrl && turnSecret),
    stunServers: PUBLIC_STUN_FALLBACKS,
    liveCallsSimulated: false,
    recordingDefaultPolicy: 'DISABLED_UNLESS_AUTHORIZED_AND_DISCLOSED'
  };
}

/**
 * Schedules/creates an authenticated developer-to-tenant video/voice call or multi-tenant conference.
 * Recording is ALWAYS disabled by default (`recordingEnabled: false`).
 * Unapproved/rejected tenants cannot be invited (`403`).
 */
export async function createConferenceRoom(params: {
  hostDeveloperId: string;
  hostName: string;
  hostEmail: string;
  title: string;
  callType: 'VIDEO_CALL' | 'VOICE_CALL' | 'MULTI_TENANT_CONFERENCE';
  sfuProvider: 'LIVEKIT' | 'MEDIASOUP' | 'TWILIO_VIDEO' | 'CUSTOM_SFU';
  scheduledStartAt?: string;
  scheduledEndAt?: string;
  waitingRoomEnabled: boolean;
  maxParticipants: number;
  invitedTenantIds: string[];
}) {
  const prisma = getPrisma();
  const uniqueTenantIds = Array.from(new Set(params.invitedTenantIds));

  const tenants = await prisma.globalTenant.findMany({
    where: { id: { in: uniqueTenantIds } },
    select: { id: true, tenantUid: true, officialName: true, adminName: true, adminEmail: true, lifecycleStatus: true }
  });

  if (tenants.length !== uniqueTenantIds.length) {
    throw new AppError(404, 'TENANT_NOT_FOUND', 'One or more invited tenants were not found.');
  }

  const unapproved = tenants.find((t) => ['PENDING_APPROVAL', 'REJECTED', 'ARCHIVED'].includes(t.lifecycleStatus));
  if (unapproved) {
    throw new AppError(
      403,
      'UNAPPROVED_TENANT_CONFERENCE_BLOCKED',
      `Tenant '${unapproved.officialName}' (${unapproved.lifecycleStatus}) is not authorised for live conferences.`
    );
  }

  const now = new Date();
  const startAt = params.scheduledStartAt ? new Date(params.scheduledStartAt) : now;
  const endAt = params.scheduledEndAt ? new Date(params.scheduledEndAt) : null;
  if (endAt && endAt <= startAt) {
    throw new AppError(400, 'INVALID_SCHEDULE_WINDOW', 'scheduledEndAt must be strictly after scheduledStartAt.');
  }

  const hostInviteSecret = generateOpaqueToken(32);
  const tenantInvites = tenants.map((t) => ({
    tenant: t,
    rawInviteSecret: generateOpaqueToken(32)
  }));

  const created = await prisma.$transaction(async (tx) => {
    const room = await tx.conferenceRoom.create({
      data: {
        roomCode: generateRoomCode(),
        title: params.title,
        callType: params.callType,
        sfuProvider: params.sfuProvider,
        hostDeveloperId: params.hostDeveloperId,
        scheduledStartAt: startAt,
        scheduledEndAt: endAt,
        status: 'SCHEDULED',
        waitingRoomEnabled: params.waitingRoomEnabled,
        recordingEnabled: false,
        recordingLegalConsentDisclosed: false,
        maxParticipants: params.maxParticipants,
        auditLogJson: [
          {
            event: 'ROOM_CREATED',
            actorId: params.hostDeveloperId,
            callType: params.callType,
            invitedTenantCount: tenants.length,
            recordingEnabled: false,
            at: now.toISOString()
          }
        ] as Prisma.InputJsonValue
      }
    });

    const hostParticipant = await tx.conferenceParticipant.create({
      data: {
        roomId: room.id,
        participantType: 'DEVELOPER',
        developerId: params.hostDeveloperId,
        displayName: params.hostName,
        contactEmail: params.hostEmail,
        inviteCodeHash: hashInviteSecret(hostInviteSecret),
        admissionStatus: 'ADMITTED',
        isHost: true,
        cameraEnabled: params.callType !== 'VOICE_CALL',
        micEnabled: true,
        screenShareAllowed: true
      }
    });

    const invitedRows = [];
    for (const ti of tenantInvites) {
      const p = await tx.conferenceParticipant.create({
        data: {
          roomId: room.id,
          participantType: 'TENANT_ADMIN',
          tenantId: ti.tenant.id,
          displayName: `${ti.tenant.adminName} (${ti.tenant.officialName})`,
          contactEmail: ti.tenant.adminEmail,
          inviteCodeHash: hashInviteSecret(ti.rawInviteSecret),
          admissionStatus: params.waitingRoomEnabled ? 'WAITING_ADMISSION' : 'ADMITTED',
          isHost: false,
          cameraEnabled: false,
          micEnabled: true,
          screenShareAllowed: false
        }
      });
      invitedRows.push({
        participantId: p.id,
        tenantId: ti.tenant.id,
        tenantUid: ti.tenant.tenantUid,
        displayName: p.displayName,
        admissionStatus: p.admissionStatus,
        inviteSecret: ti.rawInviteSecret
      });
    }

    return { room, hostParticipant, invitedRows };
  });

  return {
    room: created.room,
    hostInvitation: {
      participantId: created.hostParticipant.id,
      inviteSecret: hostInviteSecret
    },
    tenantInvitations: created.invitedRows,
    notice: 'Store inviteSecrets securely and deliver only to the named invitees. Recording is disabled by default.'
  };
}

/**
 * Mints a short-lived signed WebRTC/SFU room join token + ICE/TURN config for an authenticated, ADMITTED participant.
 * Strictly blocks uninvited callers, waiting-room participants, removed participants, ended rooms, and unconfigured SFU!
 */
export async function issueShortLivedRoomJoinToken(params: {
  roomCode: string;
  inviteSecret: string;
  ttlSeconds: number;
}) {
  const prisma = getPrisma();
  const room = await prisma.conferenceRoom.findUnique({
    where: { roomCode: params.roomCode.trim().toUpperCase() }
  });
  if (!room) throw new AppError(404, 'CONFERENCE_ROOM_NOT_FOUND', 'Conference room not found.');
  if (room.status === 'ENDED' || room.status === 'CANCELLED') {
    throw new AppError(410, 'CONFERENCE_ENDED', `Conference room is '${room.status}' and no longer accepts joins.`);
  }

  const inviteHash = hashInviteSecret(params.inviteSecret);
  const participant = await prisma.conferenceParticipant.findFirst({
    where: { roomId: room.id, inviteCodeHash: inviteHash }
  });
  if (!participant) {
    throw new AppError(401, 'INVALID_CONFERENCE_INVITATION', 'Invalid or unauthorized conference invitation secret.');
  }
  if (participant.admissionStatus === 'REMOVED') {
    throw new AppError(403, 'PARTICIPANT_REMOVED', 'You have been removed from this conference by the host.');
  }
  if (participant.admissionStatus !== 'ADMITTED') {
    throw new AppError(
      403,
      'ADMISSION_REQUIRED_BY_HOST',
      `Participant status is '${participant.admissionStatus}'. Host admission is required before entering the live room.`
    );
  }

  // Honest SFU Infrastructure Check — NEVER simulates live calls when SFU is unconfigured!
  const [sfuUrl, sfuSecret, turnUrl, turnSecret] = await Promise.all([
    resolveRuntimeSecretForInternalService('SFU_SERVER_URL'),
    resolveRuntimeSecretForInternalService('SFU_API_SECRET'),
    resolveRuntimeSecretForInternalService('TURN_SERVER_URL'),
    resolveRuntimeSecretForInternalService('TURN_SHARED_SECRET')
  ]);
  if (!sfuUrl || !sfuSecret) {
    throw new AppError(
      503,
      'SFU_MEDIA_NOT_CONFIGURED',
      'WebRTC SFU media server credentials (SFU_SERVER_URL / SFU_API_SECRET) are not configured in Managed Secrets Vault. Live calls are never simulated.'
    );
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    if (room.status === 'SCHEDULED') {
      await tx.conferenceRoom.update({
        where: { id: room.id },
        data: { status: 'LIVE', startedAt: now }
      });
    }
    await tx.conferenceParticipant.update({
      where: { id: participant.id },
      data: { joinedAt: participant.joinedAt || now }
    });
  });

  const token = jwt.sign(
    {
      roomId: room.id,
      roomCode: room.roomCode,
      participantId: participant.id,
      participantType: participant.participantType,
      tenantId: participant.tenantId,
      isHost: participant.isHost,
      tokenVersion: participant.tokenVersion,
      grants: {
        canPublishAudio: participant.micEnabled,
        canPublishVideo: room.callType !== 'VOICE_CALL' && participant.cameraEnabled,
        canScreenShare: participant.screenShareAllowed,
        recordingActive: room.recordingEnabled
      }
    },
    sfuSecret.value,
    {
      algorithm: 'HS256',
      issuer: 'gbs-central-sfu',
      audience: room.sfuProvider,
      subject: participant.id,
      expiresIn: params.ttlSeconds
    }
  );

  const iceServers: Array<Record<string, unknown>> = [{ urls: PUBLIC_STUN_FALLBACKS }];
  if (turnUrl && turnSecret) {
    iceServers.push(buildEphemeralTurnIceServer(turnUrl.value, turnSecret.value, participant.id, params.ttlSeconds));
  }

  return {
    roomCode: room.roomCode,
    callType: room.callType,
    sfuProvider: room.sfuProvider,
    sfuServerUrl: sfuUrl.value,
    token,
    expiresInSeconds: params.ttlSeconds,
    iceServers,
    recordingEnabled: room.recordingEnabled,
    recordingNotice: room.recordingEnabled
      ? `DISCLOSURE: Authorised recording is active (${room.recordingLegalBasis}).`
      : 'Recording is disabled.'
  };
}

/**
 * Independent SFU media-gateway verification of a short-lived room join token.
 * Rejects tampered, expired, removed-participant, or terminated-room tokens immediately!
 */
export async function verifyRoomJoinToken(rawToken: string) {
  const sfuSecret = await resolveRuntimeSecretForInternalService('SFU_API_SECRET');
  if (!sfuSecret) {
    throw new AppError(503, 'SFU_MEDIA_NOT_CONFIGURED', 'SFU signing secret is not configured.');
  }

  let decoded: {
    roomId: string;
    roomCode: string;
    participantId: string;
    tokenVersion: number;
    isHost: boolean;
    grants: Record<string, unknown>;
  };
  try {
    decoded = jwt.verify(rawToken, sfuSecret.value, {
      algorithms: ['HS256'],
      issuer: 'gbs-central-sfu'
    }) as typeof decoded;
  } catch {
    return { valid: false, code: 'ROOM_TOKEN_INVALID_OR_EXPIRED' };
  }

  const prisma = getPrisma();
  const participant = await prisma.conferenceParticipant.findUnique({
    where: { id: decoded.participantId },
    include: { room: true }
  });
  if (!participant || participant.roomId !== decoded.roomId) {
    return { valid: false, code: 'PARTICIPANT_NOT_FOUND' };
  }
  if (participant.room.status === 'ENDED' || participant.room.status === 'CANCELLED') {
    return { valid: false, code: 'CONFERENCE_ENDED' };
  }
  if (participant.admissionStatus !== 'ADMITTED') {
    return { valid: false, code: 'PARTICIPANT_NOT_ADMITTED' };
  }
  if (participant.tokenVersion !== decoded.tokenVersion) {
    return { valid: false, code: 'ROOM_TOKEN_REVOKED' };
  }

  return {
    valid: true,
    roomCode: participant.room.roomCode,
    participantId: participant.id,
    isHost: participant.isHost,
    grants: decoded.grants
  };
}

async function appendRoomAudit(roomId: string, entry: Record<string, unknown>) {
  const prisma = getPrisma();
  const room = await prisma.conferenceRoom.findUnique({ where: { id: roomId }, select: { auditLogJson: true } });
  const prev = Array.isArray(room?.auditLogJson) ? (room!.auditLogJson as unknown[]) : [];
  await prisma.conferenceRoom.update({
    where: { id: roomId },
    data: { auditLogJson: [...prev, { ...entry, at: new Date().toISOString() }] as Prisma.InputJsonValue }
  });
}

export async function admitParticipant(roomId: string, participantId: string, actorId: string) {
  const prisma = getPrisma();
  const participant = await prisma.conferenceParticipant.findFirst({ where: { id: participantId, roomId } });
  if (!participant) throw new AppError(404, 'PARTICIPANT_NOT_FOUND', 'Participant not found in conference.');
  if (participant.admissionStatus === 'REMOVED') {
    throw new AppError(409, 'PARTICIPANT_WAS_REMOVED', 'Removed participants cannot be re-admitted without a fresh invitation.');
  }
  const updated = await prisma.conferenceParticipant.update({
    where: { id: participant.id },
    data: { admissionStatus: 'ADMITTED' }
  });
  await appendRoomAudit(roomId, { event: 'PARTICIPANT_ADMITTED', actorId, participantId: participant.id });
  return { participant: updated };
}

export async function updateParticipantControls(params: {
  roomId: string;
  participantId: string;
  actorId: string;
  micEnabled?: boolean;
  cameraEnabled?: boolean;
  screenShareAllowed?: boolean;
  screenSharingActive?: boolean;
}) {
  const prisma = getPrisma();
  const participant = await prisma.conferenceParticipant.findFirst({
    where: { id: params.participantId, roomId: params.roomId },
    include: { room: true }
  });
  if (!participant) throw new AppError(404, 'PARTICIPANT_NOT_FOUND', 'Participant not found in conference.');

  if (params.cameraEnabled === true && participant.room.callType === 'VOICE_CALL') {
    throw new AppError(400, 'CAMERA_DISABLED_IN_VOICE_CALL', 'Camera cannot be enabled in a VOICE_CALL conference.');
  }
  if (params.screenSharingActive === true && params.screenShareAllowed === false) {
    throw new AppError(400, 'SCREEN_SHARE_NOT_ALLOWED', 'Cannot activate screen sharing while disallowing it.');
  }

  const nextScreenAllowed = params.screenShareAllowed ?? participant.screenShareAllowed;
  if (params.screenSharingActive === true && !nextScreenAllowed) {
    throw new AppError(403, 'SCREEN_SHARE_PERMISSION_REQUIRED', 'Host must grant screenShareAllowed before screen sharing.');
  }

  const updated = await prisma.conferenceParticipant.update({
    where: { id: participant.id },
    data: {
      ...(params.micEnabled !== undefined ? { micEnabled: params.micEnabled } : {}),
      ...(params.cameraEnabled !== undefined ? { cameraEnabled: params.cameraEnabled } : {}),
      ...(params.screenShareAllowed !== undefined ? { screenShareAllowed: params.screenShareAllowed } : {}),
      ...(params.screenSharingActive !== undefined
        ? { screenSharingActive: params.screenSharingActive }
        : params.screenShareAllowed === false
          ? { screenSharingActive: false }
          : {})
    }
  });

  await appendRoomAudit(params.roomId, {
    event: 'MEDIA_CONTROLS_UPDATED',
    actorId: params.actorId,
    participantId: participant.id,
    micEnabled: updated.micEnabled,
    cameraEnabled: updated.cameraEnabled,
    screenShareAllowed: updated.screenShareAllowed,
    screenSharingActive: updated.screenSharingActive
  });

  return { participant: updated };
}

export async function removeParticipantFromRoom(params: {
  roomId: string;
  participantId: string;
  actorId: string;
  removalReason: string;
}) {
  const prisma = getPrisma();
  const participant = await prisma.conferenceParticipant.findFirst({
    where: { id: params.participantId, roomId: params.roomId }
  });
  if (!participant) throw new AppError(404, 'PARTICIPANT_NOT_FOUND', 'Participant not found in conference.');
  if (participant.isHost) {
    throw new AppError(400, 'CANNOT_REMOVE_HOST', 'Terminate the conference instead of removing the host.');
  }

  const updated = await prisma.conferenceParticipant.update({
    where: { id: participant.id },
    data: {
      admissionStatus: 'REMOVED',
      cameraEnabled: false,
      micEnabled: false,
      screenShareAllowed: false,
      screenSharingActive: false,
      leftAt: new Date(),
      removedById: params.actorId,
      removalReason: params.removalReason,
      tokenVersion: { increment: 1 } // Immediately invalidates all live join tokens!
    }
  });

  await appendRoomAudit(params.roomId, {
    event: 'PARTICIPANT_REMOVED',
    actorId: params.actorId,
    participantId: participant.id,
    reason: params.removalReason
  });

  return { participant: updated };
}

/**
 * Recording Governance: disabled by default; enabling strictly requires legal consent disclosure + legal basis!
 */
export async function setConferenceRecordingPolicy(params: {
  roomId: string;
  actorId: string;
  recordingEnabled: boolean;
  recordingLegalConsentDisclosed: boolean;
  recordingLegalBasis?: string;
}) {
  const prisma = getPrisma();
  const room = await prisma.conferenceRoom.findUnique({ where: { id: params.roomId } });
  if (!room) throw new AppError(404, 'CONFERENCE_ROOM_NOT_FOUND', 'Conference room not found.');

  if (params.recordingEnabled) {
    if (!params.recordingLegalConsentDisclosed || !params.recordingLegalBasis || params.recordingLegalBasis.trim().length < 10) {
      throw new AppError(
        400,
        'RECORDING_LEGAL_CONSENT_REQUIRED',
        'Enabling conference recording strictly requires recordingLegalConsentDisclosed=true and a documented recordingLegalBasis.'
      );
    }
  }

  const updated = await prisma.conferenceRoom.update({
    where: { id: room.id },
    data: {
      recordingEnabled: params.recordingEnabled,
      recordingLegalConsentDisclosed: params.recordingEnabled ? true : false,
      recordingAuthorizedById: params.recordingEnabled ? params.actorId : null,
      recordingLegalBasis: params.recordingEnabled ? params.recordingLegalBasis!.trim() : null
    }
  });

  await appendRoomAudit(room.id, {
    event: params.recordingEnabled ? 'RECORDING_AUTHORIZED_AND_DISCLOSED' : 'RECORDING_DISABLED',
    actorId: params.actorId,
    legalBasis: updated.recordingLegalBasis
  });

  return { room: updated };
}

export async function recordConnectionQualityMetric(params: {
  roomId: string;
  participantId: string;
  rttMs: number;
  jitterMs: number;
  packetLossPct: number;
  bitrateKbps: number;
  iceState: string;
}) {
  const prisma = getPrisma();
  const room = await prisma.conferenceRoom.findUnique({ where: { id: params.roomId } });
  if (!room) throw new AppError(404, 'CONFERENCE_ROOM_NOT_FOUND', 'Conference room not found.');

  const prev = Array.isArray(room.qualityMetricsJson) ? (room.qualityMetricsJson as unknown[]) : [];
  const grade =
    params.packetLossPct <= 1 && params.rttMs <= 120
      ? 'EXCELLENT'
      : params.packetLossPct <= 3 && params.rttMs <= 250
        ? 'GOOD'
        : 'DEGRADED';

  const sample = {
    participantId: params.participantId,
    rttMs: params.rttMs,
    jitterMs: params.jitterMs,
    packetLossPct: params.packetLossPct,
    bitrateKbps: params.bitrateKbps,
    iceState: params.iceState,
    grade,
    recordedAt: new Date().toISOString()
  };

  await prisma.conferenceRoom.update({
    where: { id: room.id },
    data: { qualityMetricsJson: [...prev.slice(-199), sample] as Prisma.InputJsonValue }
  });

  return { metric: sample };
}

export async function terminateConferenceRoom(roomId: string, actorId: string, reason: string) {
  const prisma = getPrisma();
  const room = await prisma.conferenceRoom.findUnique({ where: { id: roomId } });
  if (!room) throw new AppError(404, 'CONFERENCE_ROOM_NOT_FOUND', 'Conference room not found.');
  if (room.status === 'ENDED') {
    throw new AppError(409, 'CONFERENCE_ALREADY_ENDED', 'Conference room is already terminated.');
  }

  const now = new Date();
  const prevAudit = Array.isArray(room.auditLogJson) ? (room.auditLogJson as unknown[]) : [];

  const updated = await prisma.$transaction(async (tx) => {
    await tx.conferenceParticipant.updateMany({
      where: { roomId: room.id },
      data: {
        screenSharingActive: false,
        leftAt: now,
        tokenVersion: { increment: 1 } // Invalidate EVERY active room token immediately!
      }
    });

    return tx.conferenceRoom.update({
      where: { id: room.id },
      data: {
        status: 'ENDED',
        endedAt: now,
        auditLogJson: [
          ...prevAudit,
          { event: 'CONFERENCE_TERMINATED', actorId, reason, at: now.toISOString() }
        ] as Prisma.InputJsonValue
      }
    });
  });

  return { room: updated };
}

export async function listConferenceHistory(status?: string) {
  const prisma = getPrisma();
  const rooms = await prisma.conferenceRoom.findMany({
    where: status ? { status: status.toUpperCase() } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      participants: {
        select: {
          id: true,
          participantType: true,
          tenantId: true,
          displayName: true,
          admissionStatus: true,
          isHost: true,
          cameraEnabled: true,
          micEnabled: true,
          screenShareAllowed: true,
          joinedAt: true,
          leftAt: true
        }
      }
    }
  });
  return { rooms };
}

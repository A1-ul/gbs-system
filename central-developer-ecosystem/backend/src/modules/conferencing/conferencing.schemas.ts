import { z } from 'zod';

export const createConferenceRoomSchema = z
  .object({
    title: z.string().trim().min(4).max(160),
    callType: z.enum(['VIDEO_CALL', 'VOICE_CALL', 'MULTI_TENANT_CONFERENCE']),
    sfuProvider: z.enum(['LIVEKIT', 'MEDIASOUP', 'TWILIO_VIDEO', 'CUSTOM_SFU']).default('LIVEKIT'),
    scheduledStartAt: z.string().datetime().optional(),
    scheduledEndAt: z.string().datetime().optional(),
    waitingRoomEnabled: z.boolean().default(true),
    maxParticipants: z.number().int().min(2).max(500).default(50),
    invitedTenantIds: z.array(z.string().uuid()).min(1, 'Select at least one tenant to invite.').max(200)
  })
  .strict();

export const inviteParticipantSchema = z
  .object({
    tenantId: z.string().uuid()
  })
  .strict();

export const requestJoinTokenSchema = z
  .object({
    inviteSecret: z.string().trim().min(16).max(200),
    ttlSeconds: z.number().int().min(60).max(1800).default(900)
  })
  .strict();

export const verifyRoomTokenSchema = z
  .object({
    token: z.string().trim().min(20).max(4000)
  })
  .strict();

export const participantControlsSchema = z
  .object({
    micEnabled: z.boolean().optional(),
    cameraEnabled: z.boolean().optional(),
    screenShareAllowed: z.boolean().optional(),
    screenSharingActive: z.boolean().optional()
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, {
    message: 'Provide at least one media control toggle.'
  });

export const removeParticipantSchema = z
  .object({
    removalReason: z.string().trim().min(5).max(300)
  })
  .strict();

export const recordingToggleSchema = z
  .object({
    recordingEnabled: z.boolean(),
    recordingLegalConsentDisclosed: z.boolean().default(false),
    recordingLegalBasis: z.string().trim().min(10).max(400).optional()
  })
  .strict();

export const qualityTelemetrySchema = z
  .object({
    participantId: z.string().uuid(),
    rttMs: z.number().min(0).max(10000),
    jitterMs: z.number().min(0).max(5000),
    packetLossPct: z.number().min(0).max(100),
    bitrateKbps: z.number().min(0).max(100000),
    iceState: z.enum(['checking', 'connected', 'completed', 'disconnected', 'failed'])
  })
  .strict();

export const terminateConferenceSchema = z
  .object({
    reason: z.string().trim().min(4).max(300).default('Meeting concluded by host.')
  })
  .strict();

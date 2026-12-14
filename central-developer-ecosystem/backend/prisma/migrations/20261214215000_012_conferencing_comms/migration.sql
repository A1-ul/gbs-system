-- Phase 14: Video, Voice & Multi-Tenant Conferencing

CREATE TABLE "conference_rooms" (
    "id" UUID NOT NULL,
    "roomCode" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "callType" TEXT NOT NULL,
    "sfuProvider" TEXT NOT NULL DEFAULT 'LIVEKIT',
    "hostDeveloperId" UUID NOT NULL,
    "scheduledStartAt" TIMESTAMP(3) NOT NULL,
    "scheduledEndAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "waitingRoomEnabled" BOOLEAN NOT NULL DEFAULT true,
    "recordingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "recordingLegalConsentDisclosed" BOOLEAN NOT NULL DEFAULT false,
    "recordingAuthorizedById" UUID,
    "recordingLegalBasis" TEXT,
    "maxParticipants" INTEGER NOT NULL DEFAULT 50,
    "qualityMetricsJson" JSONB NOT NULL DEFAULT '[]',
    "auditLogJson" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conference_rooms_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "conference_rooms_callType_chk" CHECK ("callType" IN ('VIDEO_CALL', 'VOICE_CALL', 'MULTI_TENANT_CONFERENCE')),
    CONSTRAINT "conference_rooms_sfu_chk" CHECK ("sfuProvider" IN ('LIVEKIT', 'MEDIASOUP', 'TWILIO_VIDEO', 'CUSTOM_SFU')),
    CONSTRAINT "conference_rooms_status_chk" CHECK ("status" IN ('SCHEDULED', 'LIVE', 'ENDED', 'CANCELLED')),
    CONSTRAINT "conference_rooms_maxp_chk" CHECK ("maxParticipants" >= 2 AND "maxParticipants" <= 500),
    CONSTRAINT "conference_rooms_recording_consent_chk" CHECK (
      NOT "recordingEnabled"
      OR ("recordingLegalConsentDisclosed" = true AND "recordingAuthorizedById" IS NOT NULL AND length(coalesce("recordingLegalBasis", '')) >= 10)
    )
);

CREATE TABLE "conference_participants" (
    "id" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "participantType" TEXT NOT NULL,
    "developerId" UUID,
    "tenantId" UUID,
    "displayName" TEXT NOT NULL,
    "contactEmail" TEXT NOT NULL,
    "inviteCodeHash" TEXT NOT NULL,
    "admissionStatus" TEXT NOT NULL DEFAULT 'INVITED',
    "isHost" BOOLEAN NOT NULL DEFAULT false,
    "cameraEnabled" BOOLEAN NOT NULL DEFAULT false,
    "micEnabled" BOOLEAN NOT NULL DEFAULT true,
    "screenShareAllowed" BOOLEAN NOT NULL DEFAULT false,
    "screenSharingActive" BOOLEAN NOT NULL DEFAULT false,
    "joinedAt" TIMESTAMP(3),
    "leftAt" TIMESTAMP(3),
    "removedById" UUID,
    "removalReason" TEXT,
    "tokenVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conference_participants_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "conference_participants_type_chk" CHECK ("participantType" IN ('DEVELOPER', 'TENANT_ADMIN')),
    CONSTRAINT "conference_participants_admission_chk" CHECK (
      "admissionStatus" IN ('INVITED', 'WAITING_ADMISSION', 'ADMITTED', 'REMOVED', 'LEFT')
    )
);

CREATE UNIQUE INDEX "conference_rooms_roomCode_key" ON "conference_rooms"("roomCode");
CREATE INDEX "conference_rooms_host_status_idx" ON "conference_rooms"("hostDeveloperId", "status");
CREATE INDEX "conference_rooms_schedule_status_idx" ON "conference_rooms"("scheduledStartAt", "status");

CREATE UNIQUE INDEX "conference_participants_inviteCodeHash_key" ON "conference_participants"("inviteCodeHash");
CREATE INDEX "conference_participants_room_admission_idx" ON "conference_participants"("roomId", "admissionStatus");
CREATE INDEX "conference_participants_tenant_created_idx" ON "conference_participants"("tenantId", "createdAt");

ALTER TABLE "conference_rooms"
  ADD CONSTRAINT "conference_rooms_hostDeveloperId_fkey"
  FOREIGN KEY ("hostDeveloperId") REFERENCES "developer_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "conference_participants"
  ADD CONSTRAINT "conference_participants_roomId_fkey"
  FOREIGN KEY ("roomId") REFERENCES "conference_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "conference_participants"
  ADD CONSTRAINT "conference_participants_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "global_tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

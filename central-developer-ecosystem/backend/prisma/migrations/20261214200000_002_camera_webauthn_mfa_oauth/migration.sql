-- Phase 4 Migration 002: Camera Quality Attestation, WebAuthn Passkeys, TOTP MFA & Google OAuth 2.0 / OIDC
-- Privacy Guarantee: Zero raw facial images or biometric templates are persisted in any table.

CREATE TABLE "developer_passkeys" (
  "id" UUID NOT NULL,
  "developerId" UUID NOT NULL,
  "credentialId" TEXT NOT NULL,
  "publicKey" BYTEA NOT NULL,
  "counter" BIGINT NOT NULL DEFAULT 0,
  "transports" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "aaguid" TEXT,
  "deviceLabel" TEXT NOT NULL DEFAULT 'Registered Passkey / Security Key',
  "deviceType" TEXT NOT NULL DEFAULT 'singleDevice',
  "backedUp" BOOLEAN NOT NULL DEFAULT false,
  "lastUsedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "developer_passkeys_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "developer_passkeys_developerId_fkey"
    FOREIGN KEY ("developerId") REFERENCES "developer_users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "developer_passkeys_credentialId_key" ON "developer_passkeys"("credentialId");
CREATE INDEX "developer_passkeys_developerId_revokedAt_idx" ON "developer_passkeys"("developerId", "revokedAt");

CREATE TABLE "webauthn_ceremony_challenges" (
  "id" UUID NOT NULL,
  "developerId" UUID NOT NULL,
  "preAuthChallengeId" UUID,
  "ceremonyType" TEXT NOT NULL,
  "challenge" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "webauthn_ceremony_challenges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "webauthn_ceremony_challenges_developerId_fkey"
    FOREIGN KEY ("developerId") REFERENCES "developer_users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "webauthn_ceremony_challenges_challenge_key" ON "webauthn_ceremony_challenges"("challenge");
CREATE INDEX "webauthn_ceremony_challenges_developerId_ceremonyType_expiresAt_idx"
  ON "webauthn_ceremony_challenges"("developerId", "ceremonyType", "expiresAt");

CREATE TABLE "developer_mfa_methods" (
  "id" UUID NOT NULL,
  "developerId" UUID NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'TOTP',
  "encryptedSecret" TEXT NOT NULL,
  "iv" TEXT NOT NULL,
  "authTag" TEXT NOT NULL,
  "verifiedAt" TIMESTAMP(3),
  "lastUsedCounter" BIGINT,
  "lastUsedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "developer_mfa_methods_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "developer_mfa_methods_developerId_fkey"
    FOREIGN KEY ("developerId") REFERENCES "developer_users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "developer_mfa_methods_developerId_type_revokedAt_idx"
  ON "developer_mfa_methods"("developerId", "type", "revokedAt");

CREATE TABLE "camera_quality_attestations" (
  "id" UUID NOT NULL,
  "developerId" UUID NOT NULL,
  "preAuthChallengeId" UUID,
  "challengeNonce" TEXT NOT NULL,
  "width" INTEGER NOT NULL,
  "height" INTEGER NOT NULL,
  "focusScore" DOUBLE PRECISION NOT NULL,
  "lightingScore" DOUBLE PRECISION NOT NULL,
  "clarityScore" DOUBLE PRECISION NOT NULL,
  "framingScore" DOUBLE PRECISION NOT NULL,
  "completenessScore" DOUBLE PRECISION NOT NULL,
  "obstructionDetected" BOOLEAN NOT NULL DEFAULT false,
  "verdict" TEXT NOT NULL,
  "rejectionReasons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "livenessProvider" TEXT NOT NULL DEFAULT 'LOCAL_QUALITY_PLUS_DEVICE_WEBAUTHN',
  "consentRecordedAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "camera_quality_attestations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "camera_quality_attestations_developerId_fkey"
    FOREIGN KEY ("developerId") REFERENCES "developer_users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "camera_quality_attestations_challengeNonce_key" ON "camera_quality_attestations"("challengeNonce");
CREATE INDEX "camera_quality_attestations_developerId_createdAt_idx" ON "camera_quality_attestations"("developerId", "createdAt");

CREATE TABLE "developer_oauth_connections" (
  "id" UUID NOT NULL,
  "developerId" UUID NOT NULL,
  "provider" TEXT NOT NULL,
  "providerSub" TEXT,
  "providerAccountEmail" TEXT NOT NULL,
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "encryptedAccessToken" TEXT,
  "accessIv" TEXT,
  "accessAuthTag" TEXT,
  "encryptedRefreshToken" TEXT,
  "refreshIv" TEXT,
  "refreshAuthTag" TEXT,
  "tokenExpiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "developer_oauth_connections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "developer_oauth_connections_developerId_fkey"
    FOREIGN KEY ("developerId") REFERENCES "developer_users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "developer_oauth_connections_developerId_provider_key"
  ON "developer_oauth_connections"("developerId", "provider");
CREATE INDEX "developer_oauth_connections_provider_providerAccountEmail_idx"
  ON "developer_oauth_connections"("provider", "providerAccountEmail");

CREATE TABLE "oauth_state_nonces" (
  "id" UUID NOT NULL,
  "stateHash" TEXT NOT NULL,
  "pkceVerifierEncrypted" TEXT NOT NULL,
  "pkceIv" TEXT NOT NULL,
  "pkceAuthTag" TEXT NOT NULL,
  "nonce" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "developerId" UUID,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "oauth_state_nonces_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "oauth_state_nonces_stateHash_key" ON "oauth_state_nonces"("stateHash");
CREATE INDEX "oauth_state_nonces_purpose_expiresAt_idx" ON "oauth_state_nonces"("purpose", "expiresAt");

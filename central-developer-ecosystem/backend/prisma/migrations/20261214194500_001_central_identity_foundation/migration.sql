-- Phase 3 Migration 001: GBS Central Developer Ecosystem — Identity & Authentication Foundation
-- Independent Layer A Control Plane Schema (Zero impact on Layer B operational databases)

CREATE TYPE "DeveloperRole" AS ENUM (
  'DEVELOPER_OWNER',
  'SECURITY_ADMIN',
  'SYSTEM_ADMIN',
  'BILLING_ADMIN',
  'AUDITOR'
);

CREATE TYPE "DeveloperStatus" AS ENUM (
  'ACTIVE',
  'LOCKED',
  'SUSPENDED',
  'REVOKED'
);

CREATE TABLE "developer_users" (
  "id" UUID NOT NULL,
  "email" TEXT NOT NULL,
  "fullName" TEXT NOT NULL,
  "role" "DeveloperRole" NOT NULL DEFAULT 'AUDITOR',
  "passwordHash" TEXT NOT NULL,
  "status" "DeveloperStatus" NOT NULL DEFAULT 'ACTIVE',
  "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMP(3),
  "googleSub" TEXT,
  "allowedGoogleEmail" TEXT,
  "mfaRequired" BOOLEAN NOT NULL DEFAULT true,
  "passkeyRequired" BOOLEAN NOT NULL DEFAULT true,
  "cameraRequired" BOOLEAN NOT NULL DEFAULT true,
  "enrolledPasskeys" INTEGER NOT NULL DEFAULT 0,
  "enrolledMfa" BOOLEAN NOT NULL DEFAULT false,
  "lastLoginAt" TIMESTAMP(3),
  "passwordChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "developer_users_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "developer_users_email_key" ON "developer_users"("email");
CREATE UNIQUE INDEX "developer_users_googleSub_key" ON "developer_users"("googleSub");
CREATE INDEX "developer_users_role_status_idx" ON "developer_users"("role", "status");
CREATE INDEX "developer_users_lower_email_idx" ON "developer_users"(LOWER("email"));

CREATE TABLE "pre_auth_challenges" (
  "id" UUID NOT NULL,
  "developerId" UUID NOT NULL,
  "challengeTokenHash" TEXT NOT NULL,
  "ipAddress" TEXT NOT NULL,
  "userAgent" TEXT NOT NULL,
  "deviceFingerprintHash" TEXT NOT NULL,
  "passwordVerifiedAt" TIMESTAMP(3),
  "cameraVerifiedAt" TIMESTAMP(3),
  "passkeyVerifiedAt" TIMESTAMP(3),
  "mfaVerifiedAt" TIMESTAMP(3),
  "oidcVerifiedAt" TIMESTAMP(3),
  "consumedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pre_auth_challenges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pre_auth_challenges_developerId_fkey"
    FOREIGN KEY ("developerId") REFERENCES "developer_users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "pre_auth_challenges_challengeTokenHash_key" ON "pre_auth_challenges"("challengeTokenHash");
CREATE INDEX "pre_auth_challenges_developerId_expiresAt_idx" ON "pre_auth_challenges"("developerId", "expiresAt");

CREATE TABLE "developer_sessions" (
  "id" UUID NOT NULL,
  "developerId" UUID NOT NULL,
  "tokenFamilyId" UUID NOT NULL,
  "refreshTokenHash" TEXT NOT NULL,
  "rotatedToSessionId" UUID,
  "deviceFingerprintHash" TEXT NOT NULL,
  "ipAddress" TEXT NOT NULL,
  "userAgent" TEXT NOT NULL,
  "riskScore" INTEGER NOT NULL DEFAULT 0,
  "sessionScope" TEXT NOT NULL DEFAULT 'FULL_CONTROL',
  "cameraVerifiedAt" TIMESTAMP(3),
  "passkeyVerifiedAt" TIMESTAMP(3),
  "mfaVerifiedAt" TIMESTAMP(3),
  "lastReauthAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "revokedReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "developer_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "developer_sessions_developerId_fkey"
    FOREIGN KEY ("developerId") REFERENCES "developer_users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "developer_sessions_refreshTokenHash_key" ON "developer_sessions"("refreshTokenHash");
CREATE INDEX "developer_sessions_developerId_revokedAt_expiresAt_idx" ON "developer_sessions"("developerId", "revokedAt", "expiresAt");
CREATE INDEX "developer_sessions_tokenFamilyId_idx" ON "developer_sessions"("tokenFamilyId");

CREATE TABLE "developer_recovery_codes" (
  "id" UUID NOT NULL,
  "developerId" UUID NOT NULL,
  "codeHash" TEXT NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "developer_recovery_codes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "developer_recovery_codes_developerId_fkey"
    FOREIGN KEY ("developerId") REFERENCES "developer_users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "developer_recovery_codes_developerId_usedAt_idx" ON "developer_recovery_codes"("developerId", "usedAt");

CREATE TABLE "auth_security_events" (
  "id" UUID NOT NULL,
  "developerId" UUID,
  "attemptedEmail" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
  "riskScore" INTEGER NOT NULL DEFAULT 0,
  "ipAddress" TEXT NOT NULL,
  "userAgent" TEXT NOT NULL,
  "detailsJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "auth_security_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "auth_security_events_developerId_fkey"
    FOREIGN KEY ("developerId") REFERENCES "developer_users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "auth_security_events_eventType_createdAt_idx" ON "auth_security_events"("eventType", "createdAt");
CREATE INDEX "auth_security_events_attemptedEmail_createdAt_idx" ON "auth_security_events"("attemptedEmail", "createdAt");
CREATE INDEX "auth_security_events_developerId_createdAt_idx" ON "auth_security_events"("developerId", "createdAt");

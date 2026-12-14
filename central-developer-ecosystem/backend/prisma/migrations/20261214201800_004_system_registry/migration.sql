-- Phase 6 Migration 004: GBS System Registry, Independent Service Credentials & Replay Nonce Guard

CREATE TABLE "registered_systems" (
  "id" UUID NOT NULL,
  "systemCode" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "productCategory" TEXT NOT NULL,
  "serviceIdentity" TEXT NOT NULL,
  "apiBaseUrl" TEXT NOT NULL,
  "apiVersion" TEXT NOT NULL DEFAULT 'v1',
  "healthEndpoint" TEXT NOT NULL,
  "commandEndpoint" TEXT NOT NULL,
  "tenantMappingSchema" JSONB NOT NULL,
  "supportedCommands" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "capabilitiesJson" JSONB NOT NULL,
  "adapterPublicKeyPem" TEXT,
  "verificationStatus" TEXT NOT NULL DEFAULT 'PENDING_VERIFICATION',
  "technicalCheckPassed" BOOLEAN NOT NULL DEFAULT false,
  "securityCheckPassed" BOOLEAN NOT NULL DEFAULT false,
  "verificationReportJson" JSONB,
  "registeredById" UUID NOT NULL,
  "approvedById" UUID,
  "approvedAt" TIMESTAMP(3),
  "suspendedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "registered_systems_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "registered_systems_systemCode_key" ON "registered_systems"("systemCode");
CREATE UNIQUE INDEX "registered_systems_serviceIdentity_key" ON "registered_systems"("serviceIdentity");
CREATE INDEX "registered_systems_verificationStatus_idx" ON "registered_systems"("verificationStatus");

CREATE TABLE "system_credentials" (
  "id" UUID NOT NULL,
  "systemId" UUID NOT NULL,
  "keyId" TEXT NOT NULL,
  "encryptedSecret" TEXT NOT NULL,
  "iv" TEXT NOT NULL,
  "authTag" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "expiresAt" TIMESTAMP(3),
  "lastUsedAt" TIMESTAMP(3),
  "createdById" UUID NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "system_credentials_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "system_credentials_systemId_fkey"
    FOREIGN KEY ("systemId") REFERENCES "registered_systems"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "system_credentials_keyId_key" ON "system_credentials"("keyId");
CREATE INDEX "system_credentials_systemId_status_idx" ON "system_credentials"("systemId", "status");

CREATE TABLE "system_signed_request_nonces" (
  "id" UUID NOT NULL,
  "systemId" UUID NOT NULL,
  "nonceHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "system_signed_request_nonces_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "system_signed_request_nonces_nonceHash_key" ON "system_signed_request_nonces"("nonceHash");
CREATE INDEX "system_signed_request_nonces_expiresAt_idx" ON "system_signed_request_nonces"("expiresAt");

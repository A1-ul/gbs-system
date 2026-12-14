-- Phase 5 Migration 003: Dual-Approval Governance & AES-256-GCM Managed Secrets Vault
-- Enforces DB-level self-approval prevention via CHECK ("approverId" IS NULL OR "approverId" <> "requesterId").

CREATE TABLE "approval_requests" (
  "id" UUID NOT NULL,
  "actionType" TEXT NOT NULL,
  "targetEntityType" TEXT NOT NULL,
  "targetEntityId" TEXT NOT NULL,
  "targetSystemId" UUID,
  "targetTenantId" UUID,
  "payloadJson" JSONB NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "justification" TEXT NOT NULL,
  "requesterId" UUID NOT NULL,
  "approverId" UUID,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "decisionNotes" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "decidedAt" TIMESTAMP(3),
  "executedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "approval_requests_no_self_approval_chk"
    CHECK ("approverId" IS NULL OR "approverId" <> "requesterId"),
  CONSTRAINT "approval_requests_requesterId_fkey"
    FOREIGN KEY ("requesterId") REFERENCES "developer_users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "approval_requests_approverId_fkey"
    FOREIGN KEY ("approverId") REFERENCES "developer_users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "approval_requests_status_expiresAt_idx" ON "approval_requests"("status", "expiresAt");
CREATE INDEX "approval_requests_actionType_status_idx" ON "approval_requests"("actionType", "status");
CREATE INDEX "approval_requests_requesterId_createdAt_idx" ON "approval_requests"("requesterId", "createdAt");

CREATE TABLE "managed_secrets" (
  "id" UUID NOT NULL,
  "secretKey" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "version" INTEGER NOT NULL DEFAULT 1,
  "encryptedValue" TEXT NOT NULL,
  "iv" TEXT NOT NULL,
  "authTag" TEXT NOT NULL,
  "fingerprintSha256" TEXT NOT NULL,
  "createdById" UUID NOT NULL,
  "rotatedById" UUID,
  "rotatedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "managed_secrets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "managed_secrets_secretKey_key" ON "managed_secrets"("secretKey");
CREATE INDEX "managed_secrets_scope_revokedAt_idx" ON "managed_secrets"("scope", "revokedAt");

CREATE TABLE "managed_secret_rotation_logs" (
  "id" UUID NOT NULL,
  "secretId" UUID NOT NULL,
  "secretKey" TEXT NOT NULL,
  "previousVersion" INTEGER NOT NULL,
  "newVersion" INTEGER NOT NULL,
  "action" TEXT NOT NULL,
  "actorId" UUID NOT NULL,
  "approvalRequestId" UUID,
  "fingerprintSha256" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "managed_secret_rotation_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "managed_secret_rotation_logs_secretId_fkey"
    FOREIGN KEY ("secretId") REFERENCES "managed_secrets"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "managed_secret_rotation_logs_secretKey_createdAt_idx"
  ON "managed_secret_rotation_logs"("secretKey", "createdAt");

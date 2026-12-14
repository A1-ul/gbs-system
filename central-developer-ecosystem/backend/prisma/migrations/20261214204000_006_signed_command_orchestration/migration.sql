-- Phase 8: Signed Command Orchestration Engine & Tenant Lifecycle Management

CREATE TABLE "control_plane_signing_keys" (
    "id" UUID NOT NULL,
    "keyId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "algorithm" TEXT NOT NULL DEFAULT 'Ed25519',
    "publicKeyPem" TEXT NOT NULL,
    "encryptedPrivateKey" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "authTag" TEXT NOT NULL,
    "fingerprintSha256" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdById" UUID,
    "rotatedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "control_plane_signing_keys_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "control_plane_signing_keys_purpose_chk" CHECK ("purpose" IN ('COMMAND_SIGNING', 'LICENSE_SIGNING')),
    CONSTRAINT "control_plane_signing_keys_status_chk" CHECK ("status" IN ('ACTIVE', 'ROTATING', 'REVOKED'))
);

CREATE TABLE "command_executions" (
    "id" UUID NOT NULL,
    "commandId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "developerId" UUID NOT NULL,
    "systemId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "operation" TEXT NOT NULL,
    "permissionScope" TEXT NOT NULL,
    "signingKeyId" TEXT NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "payloadSha256" TEXT NOT NULL,
    "signatureEd25519" TEXT NOT NULL,
    "approvalRequestId" UUID,
    "reason" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "previousState" TEXT NOT NULL,
    "newState" TEXT NOT NULL,
    "executionResult" TEXT NOT NULL DEFAULT 'DISPATCHED',
    "remoteHttpStatus" INTEGER,
    "remoteReceiptJson" JSONB,
    "errorDetails" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "command_executions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "command_executions_operation_chk" CHECK (
      "operation" IN (
        'LOCK',
        'UNLOCK',
        'SUSPEND',
        'REACTIVATE',
        'RENEW',
        'CHANGE_LICENSE',
        'REVOKE_LICENSE',
        'APPROVE',
        'REJECT',
        'REQUEST_CORRECTIONS',
        'REQUEST_MAINTENANCE',
        'REVOKE_SESSION',
        'REVOKE_INTEGRATION_CREDENTIAL',
        'INITIATE_CONTROLLED_DELETION'
      )
    ),
    CONSTRAINT "command_executions_result_chk" CHECK (
      "executionResult" IN ('DISPATCHED', 'SUCCEEDED', 'REJECTED', 'FAILED', 'EXPIRED')
    ),
    CONSTRAINT "command_executions_ttl_chk" CHECK ("expiresAt" > "issuedAt")
);

CREATE UNIQUE INDEX "control_plane_signing_keys_keyId_key" ON "control_plane_signing_keys"("keyId");
CREATE INDEX "control_plane_signing_keys_purpose_status_idx" ON "control_plane_signing_keys"("purpose", "status");

CREATE UNIQUE INDEX "command_executions_commandId_key" ON "command_executions"("commandId");
CREATE UNIQUE INDEX "command_executions_idempotencyKey_key" ON "command_executions"("idempotencyKey");
CREATE UNIQUE INDEX "command_executions_nonce_key" ON "command_executions"("nonce");
CREATE INDEX "command_executions_systemId_tenantId_createdAt_idx" ON "command_executions"("systemId", "tenantId", "createdAt");
CREATE INDEX "command_executions_developerId_createdAt_idx" ON "command_executions"("developerId", "createdAt");
CREATE INDEX "command_executions_executionResult_createdAt_idx" ON "command_executions"("executionResult", "createdAt");

ALTER TABLE "command_executions"
  ADD CONSTRAINT "command_executions_developerId_fkey"
  FOREIGN KEY ("developerId") REFERENCES "developer_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "command_executions"
  ADD CONSTRAINT "command_executions_systemId_fkey"
  FOREIGN KEY ("systemId") REFERENCES "registered_systems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "command_executions"
  ADD CONSTRAINT "command_executions_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "global_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "command_executions"
  ADD CONSTRAINT "command_executions_approvalRequestId_fkey"
  FOREIGN KEY ("approvalRequestId") REFERENCES "approval_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

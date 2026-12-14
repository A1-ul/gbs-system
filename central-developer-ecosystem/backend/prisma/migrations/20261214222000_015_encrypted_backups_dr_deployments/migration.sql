-- Phase 17: Encrypted Verified Backups, Disaster Recovery & Deployment Management

CREATE TABLE "encrypted_backups" (
    "id" UUID NOT NULL,
    "backupRef" TEXT NOT NULL,
    "backupType" TEXT NOT NULL,
    "parentBackupId" UUID,
    "status" TEXT NOT NULL DEFAULT 'CREATED_UNVERIFIED',
    "encryptionAlgorithm" TEXT NOT NULL DEFAULT 'AES-256-GCM',
    "backupKeyRef" TEXT NOT NULL,
    "localStagingPath" TEXT,
    "offsiteProvider" TEXT,
    "offsiteUri" TEXT,
    "offsiteReplicated" BOOLEAN NOT NULL DEFAULT false,
    "offsiteReplicatedAt" TIMESTAMP(3),
    "plaintextSizeBytes" INTEGER NOT NULL,
    "ciphertextSizeBytes" INTEGER NOT NULL,
    "sha256Plaintext" CHAR(64) NOT NULL,
    "sha256Ciphertext" CHAR(64) NOT NULL,
    "ivHex" TEXT NOT NULL,
    "authTagHex" TEXT NOT NULL,
    "tableCountsJson" JSONB NOT NULL DEFAULT '{}',
    "restoreVerified" BOOLEAN NOT NULL DEFAULT false,
    "restoreVerifiedAt" TIMESTAMP(3),
    "restoreTestDurationMs" INTEGER,
    "restoreTestReportJson" JSONB,
    "rpoTargetMinutes" INTEGER NOT NULL DEFAULT 60,
    "rtoTargetMinutes" INTEGER NOT NULL DEFAULT 30,
    "initiatedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "encrypted_backups_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "encrypted_backups_type_chk" CHECK ("backupType" IN ('FULL', 'INCREMENTAL')),
    CONSTRAINT "encrypted_backups_status_chk" CHECK (
      "status" IN ('CREATED_UNVERIFIED', 'OFFSITE_REPLICATED', 'VERIFIED_SUCCESS', 'RESTORE_TEST_FAILED', 'EXPIRED')
    ),
    CONSTRAINT "encrypted_backups_verified_gate_chk" CHECK (
      "status" <> 'VERIFIED_SUCCESS'
      OR ("restoreVerified" = true AND "restoreVerifiedAt" IS NOT NULL AND "offsiteReplicated" = true AND "offsiteUri" IS NOT NULL)
    )
);

CREATE TABLE "deployment_releases" (
    "id" UUID NOT NULL,
    "releaseTag" TEXT NOT NULL,
    "systemCode" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "gitCommitSha" TEXT NOT NULL,
    "migrationCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "preDeployBackupRef" TEXT,
    "rolledBackFromId" UUID,
    "deployedById" UUID NOT NULL,
    "releaseNotes" TEXT NOT NULL,
    "verificationSummaryJson" JSONB NOT NULL DEFAULT '{}',
    "deployedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "deployment_releases_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "deployment_releases_env_chk" CHECK ("environment" IN ('DEVELOPMENT', 'STAGING', 'PRODUCTION')),
    CONSTRAINT "deployment_releases_status_chk" CHECK (
      "status" IN ('PLANNED', 'VERIFIED_STAGING', 'DEPLOYED', 'ROLLED_BACK', 'FAILED')
    )
);

CREATE UNIQUE INDEX "encrypted_backups_backupRef_key" ON "encrypted_backups"("backupRef");
CREATE INDEX "encrypted_backups_status_created_idx" ON "encrypted_backups"("status", "createdAt");
CREATE INDEX "encrypted_backups_type_verified_idx" ON "encrypted_backups"("backupType", "restoreVerified");

CREATE UNIQUE INDEX "deployment_releases_releaseTag_key" ON "deployment_releases"("releaseTag");
CREATE INDEX "deployment_releases_sys_env_created_idx" ON "deployment_releases"("systemCode", "environment", "createdAt");
CREATE INDEX "deployment_releases_status_env_idx" ON "deployment_releases"("status", "environment");

ALTER TABLE "encrypted_backups"
  ADD CONSTRAINT "encrypted_backups_parentBackupId_fkey"
  FOREIGN KEY ("parentBackupId") REFERENCES "encrypted_backups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

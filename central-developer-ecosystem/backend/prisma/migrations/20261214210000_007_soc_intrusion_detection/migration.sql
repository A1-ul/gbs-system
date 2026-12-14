-- Phase 9: Intrusion Detection & Security Operations Centre (SOC)

CREATE TABLE "security_risk_rules" (
    "id" UUID NOT NULL,
    "ruleCode" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "thresholdCount" INTEGER NOT NULL DEFAULT 1,
    "windowSeconds" INTEGER NOT NULL DEFAULT 900,
    "baseRiskPoints" INTEGER NOT NULL DEFAULT 30,
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "automatedAction" TEXT NOT NULL DEFAULT 'ALERT_ONLY',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "security_risk_rules_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "security_risk_rules_points_chk" CHECK ("baseRiskPoints" >= 0 AND "baseRiskPoints" <= 100),
    CONSTRAINT "security_risk_rules_threshold_chk" CHECK ("thresholdCount" >= 1 AND "windowSeconds" >= 10),
    CONSTRAINT "security_risk_rules_severity_chk" CHECK ("severity" IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    CONSTRAINT "security_risk_rules_action_chk" CHECK (
      "automatedAction" IN (
        'ALERT_ONLY',
        'EARLY_MONITORING_NOTIFICATION',
        'CHALLENGE_MFA',
        'REVOKE_SESSION',
        'LOCK_ACCOUNT',
        'TEMP_BLOCK_IP',
        'EMERGENCY_REVIEW'
      )
    )
);

CREATE TABLE "security_incidents" (
    "id" UUID NOT NULL,
    "incidentCode" TEXT NOT NULL,
    "systemId" UUID,
    "tenantId" UUID,
    "protectedAccountRef" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "riskScore" INTEGER NOT NULL DEFAULT 0,
    "ipAddress" TEXT NOT NULL,
    "deviceSummary" TEXT NOT NULL DEFAULT 'Unknown device',
    "approxNetworkLocation" TEXT,
    "detectionReason" TEXT NOT NULL,
    "securityAction" TEXT NOT NULL,
    "investigationStatus" TEXT NOT NULL DEFAULT 'OPEN',
    "resolutionNotes" TEXT,
    "resolvedById" UUID,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedById" UUID,
    "notifiedRoles" TEXT[] DEFAULT ARRAY['DEVELOPER_OWNER', 'SECURITY_ADMIN']::TEXT[],
    "metadataJson" JSONB NOT NULL DEFAULT '{}',
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "security_incidents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "security_incidents_risk_score_chk" CHECK ("riskScore" >= 0 AND "riskScore" <= 100),
    CONSTRAINT "security_incidents_severity_chk" CHECK ("severity" IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    CONSTRAINT "security_incidents_status_chk" CHECK (
      "investigationStatus" IN ('OPEN', 'INVESTIGATING', 'CONTAINED', 'RESOLVED', 'FALSE_POSITIVE')
    ),
    CONSTRAINT "security_incidents_no_covert_capture_chk" CHECK (
      NOT ("metadataJson"::text ~* '"(covertWebcamCapture|rawImageBase64|webcamFrame|microphoneAudio|covertMicCapture|stealthBiometric|facePhotoBase64)"')
    )
);

CREATE TABLE "security_ip_blocks" (
    "id" UUID NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "incidentId" UUID,
    "blockedById" UUID,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "security_ip_blocks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "emergency_lockdowns" (
    "id" UUID NOT NULL,
    "scope" TEXT NOT NULL,
    "targetSystemId" UUID,
    "targetTenantId" UUID,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "initiatedById" UUID NOT NULL,
    "approvalRequestId" UUID,
    "liftedById" UUID,
    "liftedReason" TEXT,
    "liftedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "emergency_lockdowns_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "emergency_lockdowns_scope_chk" CHECK ("scope" IN ('CONTROL_PLANE', 'SYSTEM', 'TENANT')),
    CONSTRAINT "emergency_lockdowns_status_chk" CHECK ("status" IN ('ACTIVE', 'LIFTED'))
);

CREATE UNIQUE INDEX "security_risk_rules_ruleCode_key" ON "security_risk_rules"("ruleCode");
CREATE INDEX "security_risk_rules_enabled_ruleCode_idx" ON "security_risk_rules"("enabled", "ruleCode");

CREATE UNIQUE INDEX "security_incidents_incidentCode_key" ON "security_incidents"("incidentCode");
CREATE INDEX "security_incidents_status_severity_occurredAt_idx" ON "security_incidents"("investigationStatus", "severity", "occurredAt");
CREATE INDEX "security_incidents_eventType_occurredAt_idx" ON "security_incidents"("eventType", "occurredAt");
CREATE INDEX "security_incidents_ipAddress_occurredAt_idx" ON "security_incidents"("ipAddress", "occurredAt");
CREATE INDEX "security_incidents_account_occurredAt_idx" ON "security_incidents"("protectedAccountRef", "occurredAt");
CREATE INDEX "security_incidents_system_tenant_occurredAt_idx" ON "security_incidents"("systemId", "tenantId", "occurredAt");

CREATE UNIQUE INDEX "security_ip_blocks_ipAddress_key" ON "security_ip_blocks"("ipAddress");
CREATE INDEX "security_ip_blocks_ip_expires_revoked_idx" ON "security_ip_blocks"("ipAddress", "expiresAt", "revokedAt");

CREATE INDEX "emergency_lockdowns_status_scope_idx" ON "emergency_lockdowns"("status", "scope");

ALTER TABLE "security_incidents"
  ADD CONSTRAINT "security_incidents_systemId_fkey"
  FOREIGN KEY ("systemId") REFERENCES "registered_systems"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "security_incidents"
  ADD CONSTRAINT "security_incidents_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "global_tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

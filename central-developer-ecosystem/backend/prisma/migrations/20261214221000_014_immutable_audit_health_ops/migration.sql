-- Phase 16: Append-Only Hash-Chained Audit Ledger, Live Health Monitoring & Incident Response

CREATE TABLE "immutable_audit_logs" (
    "seq" BIGSERIAL NOT NULL,
    "id" UUID NOT NULL,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorIdentity" TEXT NOT NULL,
    "systemId" UUID,
    "tenantId" UUID,
    "operation" TEXT NOT NULL,
    "previousStateJson" JSONB,
    "newStateJson" JSONB,
    "commandId" TEXT,
    "approvalId" TEXT,
    "result" TEXT NOT NULL,
    "securityContextJson" JSONB NOT NULL DEFAULT '{}',
    "prevHash" CHAR(64) NOT NULL,
    "entryHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "immutable_audit_logs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "immutable_audit_logs_actor_chk" CHECK ("actorType" IN ('DEVELOPER', 'SYSTEM', 'TENANT', 'AUTOMATION')),
    CONSTRAINT "immutable_audit_logs_result_chk" CHECK ("result" IN ('SUCCESS', 'FAILURE', 'REJECTED', 'DENIED'))
);

-- STRICT APPEND-ONLY DATABASE-LEVEL IMMUTABILITY TRIGGER
CREATE OR REPLACE FUNCTION prevent_immutable_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_AUDIT_LOG_VIOLATION: Historical audit records cannot be updated or deleted.'
    USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER immutable_audit_logs_no_update_delete
BEFORE UPDATE OR DELETE ON "immutable_audit_logs"
FOR EACH ROW EXECUTE FUNCTION prevent_immutable_audit_log_mutation();

CREATE TABLE "system_health_checks" (
    "id" UUID NOT NULL,
    "systemId" UUID,
    "systemCode" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "overallStatus" TEXT NOT NULL,
    "apiStatus" TEXT NOT NULL,
    "serverStatus" TEXT NOT NULL,
    "databaseStatus" TEXT NOT NULL,
    "responseTimeMs" INTEGER,
    "errorRatePct" DECIMAL(5,2),
    "cpuPct" DECIMAL(5,2),
    "memoryPct" DECIMAL(5,2),
    "storagePct" DECIMAL(5,2),
    "queueDepth" INTEGER,
    "backgroundJobsStatus" TEXT,
    "sslExpiresAt" TIMESTAMP(3),
    "backupStatus" TEXT,
    "deploymentVersion" TEXT,
    "integrationStatus" TEXT,
    "alertsTriggered" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "detailsJson" JSONB NOT NULL DEFAULT '{}',
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "system_health_checks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "system_health_checks_source_chk" CHECK ("source" IN ('ACTIVE_PROBE', 'PUSH_TELEMETRY', 'SELF_CHECK')),
    CONSTRAINT "system_health_checks_status_chk" CHECK ("overallStatus" IN ('HEALTHY', 'DEGRADED', 'UNHEALTHY', 'UNKNOWN'))
);

CREATE TABLE "operational_incidents" (
    "id" UUID NOT NULL,
    "incidentRef" TEXT NOT NULL,
    "systemId" UUID,
    "systemCode" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "triggerHealthCheckId" UUID,
    "runbookRef" TEXT,
    "ownerDeveloperId" UUID,
    "timelineJson" JSONB NOT NULL DEFAULT '[]',
    "evidenceSnapshotJson" JSONB NOT NULL DEFAULT '{}',
    "rootCauseSummary" TEXT,
    "resolutionSummary" TEXT,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operational_incidents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "operational_incidents_sev_chk" CHECK ("severity" IN ('SEV1', 'SEV2', 'SEV3', 'SEV4')),
    CONSTRAINT "operational_incidents_status_chk" CHECK (
      "status" IN ('OPEN', 'ACKNOWLEDGED', 'MITIGATING', 'RESOLVED', 'POSTMORTEM_COMPLETE')
    )
);

CREATE UNIQUE INDEX "immutable_audit_logs_seq_key" ON "immutable_audit_logs"("seq");
CREATE UNIQUE INDEX "immutable_audit_logs_entryHash_key" ON "immutable_audit_logs"("entryHash");
CREATE INDEX "immutable_audit_logs_op_created_idx" ON "immutable_audit_logs"("operation", "createdAt");
CREATE INDEX "immutable_audit_logs_actor_created_idx" ON "immutable_audit_logs"("actorId", "createdAt");
CREATE INDEX "immutable_audit_logs_sys_tenant_created_idx" ON "immutable_audit_logs"("systemId", "tenantId", "createdAt");

CREATE INDEX "system_health_checks_code_checked_idx" ON "system_health_checks"("systemCode", "checkedAt");
CREATE INDEX "system_health_checks_status_checked_idx" ON "system_health_checks"("overallStatus", "checkedAt");

CREATE UNIQUE INDEX "operational_incidents_incidentRef_key" ON "operational_incidents"("incidentRef");
CREATE INDEX "operational_incidents_status_sev_detected_idx" ON "operational_incidents"("status", "severity", "detectedAt");
CREATE INDEX "operational_incidents_code_status_idx" ON "operational_incidents"("systemCode", "status");

ALTER TABLE "system_health_checks"
  ADD CONSTRAINT "system_health_checks_systemId_fkey"
  FOREIGN KEY ("systemId") REFERENCES "registered_systems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Phase 15: Company Policy Centre, Notifications & Official Gmail OAuth Integration

CREATE TABLE "policy_documents" (
    "id" UUID NOT NULL,
    "policyCode" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL DEFAULT 1,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "bodyMarkdown" TEXT NOT NULL,
    "targetScope" TEXT NOT NULL,
    "targetSystemCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "targetTenantIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "deliveryChannels" TEXT[] DEFAULT ARRAY['IN_APP']::TEXT[],
    "requiresAcknowledgement" BOOLEAN NOT NULL DEFAULT true,
    "issuingDeveloperId" UUID NOT NULL,
    "effectiveDate" TIMESTAMP(3) NOT NULL,
    "reviewDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "policy_documents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "policy_documents_category_chk" CHECK (
      "category" IN (
        'SUBSCRIPTION_POLICY',
        'PAYMENT_REMINDER',
        'OVERDUE_NOTICE',
        'SUSPENSION_NOTICE',
        'LICENSE_EXPIRATION',
        'MAINTENANCE',
        'SECURITY_ANNOUNCEMENT',
        'NEW_FEATURES',
        'REGULATORY_NOTICE'
      )
    ),
    CONSTRAINT "policy_documents_scope_chk" CHECK (
      "targetScope" IN (
        'SINGLE_TENANT',
        'SELECTED_TENANTS',
        'SINGLE_SYSTEM',
        'MULTIPLE_SYSTEMS',
        'ALL_AUTHORIZED_TENANTS'
      )
    ),
    CONSTRAINT "policy_documents_status_chk" CHECK ("status" IN ('DRAFT', 'PUBLISHED', 'SUPERSEDED', 'ARCHIVED')),
    CONSTRAINT "policy_documents_review_date_chk" CHECK ("reviewDate" IS NULL OR "reviewDate" > "effectiveDate")
);

CREATE TABLE "policy_deliveries" (
    "id" UUID NOT NULL,
    "deliveryRef" TEXT NOT NULL,
    "policyId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "systemId" UUID NOT NULL,
    "recipientEmail" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "deliveryStatus" TEXT NOT NULL DEFAULT 'QUEUED',
    "externalMessageId" TEXT,
    "failureReason" TEXT,
    "ackTokenHash" TEXT NOT NULL,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedByName" TEXT,
    "acknowledgedByEmail" TEXT,
    "acknowledgementIp" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "policy_deliveries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "policy_deliveries_channel_chk" CHECK ("channel" IN ('IN_APP', 'GMAIL_OAUTH')),
    CONSTRAINT "policy_deliveries_status_chk" CHECK (
      "deliveryStatus" IN ('QUEUED', 'DELIVERED', 'FAILED', 'SKIPPED_NOT_CONFIGURED')
    )
);

CREATE UNIQUE INDEX "policy_documents_policyCode_versionNumber_key" ON "policy_documents"("policyCode", "versionNumber");
CREATE INDEX "policy_documents_category_status_effective_idx" ON "policy_documents"("category", "status", "effectiveDate");

CREATE UNIQUE INDEX "policy_deliveries_deliveryRef_key" ON "policy_deliveries"("deliveryRef");
CREATE UNIQUE INDEX "policy_deliveries_ackTokenHash_key" ON "policy_deliveries"("ackTokenHash");
CREATE UNIQUE INDEX "policy_deliveries_policy_tenant_channel_key" ON "policy_deliveries"("policyId", "tenantId", "channel");
CREATE INDEX "policy_deliveries_tenant_ack_idx" ON "policy_deliveries"("tenantId", "acknowledgedAt");
CREATE INDEX "policy_deliveries_policy_status_idx" ON "policy_deliveries"("policyId", "deliveryStatus");

ALTER TABLE "policy_documents"
  ADD CONSTRAINT "policy_documents_issuingDeveloperId_fkey"
  FOREIGN KEY ("issuingDeveloperId") REFERENCES "developer_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "policy_deliveries"
  ADD CONSTRAINT "policy_deliveries_policyId_fkey"
  FOREIGN KEY ("policyId") REFERENCES "policy_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "policy_deliveries"
  ADD CONSTRAINT "policy_deliveries_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "global_tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "policy_deliveries"
  ADD CONSTRAINT "policy_deliveries_systemId_fkey"
  FOREIGN KEY ("systemId") REFERENCES "registered_systems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

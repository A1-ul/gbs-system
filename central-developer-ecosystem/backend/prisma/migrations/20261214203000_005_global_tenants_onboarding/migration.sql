-- Phase 7: Global Tenant Registry & Universal Onboarding

CREATE TABLE "global_tenants" (
    "id" UUID NOT NULL,
    "tenantUid" TEXT NOT NULL,
    "systemId" UUID NOT NULL,
    "externalTenantId" TEXT,
    "tenantCode" TEXT NOT NULL,
    "officialName" TEXT NOT NULL,
    "organizationType" TEXT NOT NULL,
    "registrationNumber" TEXT,
    "countryCode" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "registeredAddress" TEXT NOT NULL,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "locationSource" TEXT NOT NULL DEFAULT 'MANUAL_ADDRESS',
    "locationConsentGranted" BOOLEAN NOT NULL DEFAULT false,
    "currencyCode" TEXT NOT NULL DEFAULT 'GHS',
    "languageCode" TEXT NOT NULL DEFAULT 'en',
    "lifecycleStatus" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    "adminName" TEXT NOT NULL,
    "adminEmail" TEXT NOT NULL,
    "adminPhone" TEXT NOT NULL,
    "adminTitle" TEXT,
    "activeUserCount" INTEGER NOT NULL DEFAULT 0,
    "productMetadataJson" JSONB NOT NULL DEFAULT '{}',
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "global_tenants_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "global_tenants_lifecycle_status_chk" CHECK (
      "lifecycleStatus" IN (
        'PENDING_APPROVAL',
        'APPROVED_AWAITING_PAYMENT',
        'ACTIVE',
        'LOCKED',
        'SUSPENDED',
        'EXPIRED',
        'REJECTED',
        'DELETION_PENDING',
        'ARCHIVED'
      )
    ),
    CONSTRAINT "global_tenants_explicit_location_consent_chk" CHECK (
      "locationConsentGranted" = true OR ("latitude" IS NULL AND "longitude" IS NULL)
    )
);

CREATE TABLE "tenant_onboarding_applications" (
    "id" UUID NOT NULL,
    "applicationRef" TEXT NOT NULL,
    "tenantId" UUID NOT NULL,
    "systemId" UUID NOT NULL,
    "applicantTokenHash" TEXT NOT NULL,
    "submissionVersion" INTEGER NOT NULL DEFAULT 1,
    "submittedOrgPayload" JSONB NOT NULL,
    "documentRefsJson" JSONB NOT NULL,
    "locationConsentGranted" BOOLEAN NOT NULL DEFAULT false,
    "locationSource" TEXT NOT NULL DEFAULT 'MANUAL_ADDRESS',
    "status" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    "correctionFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reviewerId" UUID,
    "reviewNotes" TEXT,
    "reviewHistoryJson" JSONB NOT NULL DEFAULT '[]',
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_onboarding_applications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tenant_onboarding_status_chk" CHECK (
      "status" IN ('PENDING_APPROVAL', 'CORRECTIONS_REQUESTED', 'APPROVED', 'REJECTED')
    )
);

CREATE UNIQUE INDEX "global_tenants_tenantUid_key" ON "global_tenants"("tenantUid");
CREATE UNIQUE INDEX "global_tenants_systemId_tenantCode_key" ON "global_tenants"("systemId", "tenantCode");
CREATE UNIQUE INDEX "global_tenants_systemId_externalTenantId_key" ON "global_tenants"("systemId", "externalTenantId");
CREATE INDEX "global_tenants_systemId_lifecycleStatus_idx" ON "global_tenants"("systemId", "lifecycleStatus");
CREATE INDEX "global_tenants_countryCode_region_idx" ON "global_tenants"("countryCode", "region");
CREATE INDEX "global_tenants_adminEmail_idx" ON "global_tenants"("adminEmail");

CREATE UNIQUE INDEX "tenant_onboarding_applications_applicationRef_key" ON "tenant_onboarding_applications"("applicationRef");
CREATE UNIQUE INDEX "tenant_onboarding_applications_applicantTokenHash_key" ON "tenant_onboarding_applications"("applicantTokenHash");
CREATE INDEX "tenant_onboarding_applications_systemId_status_idx" ON "tenant_onboarding_applications"("systemId", "status");
CREATE INDEX "tenant_onboarding_applications_tenantId_createdAt_idx" ON "tenant_onboarding_applications"("tenantId", "createdAt");

ALTER TABLE "global_tenants"
  ADD CONSTRAINT "global_tenants_systemId_fkey"
  FOREIGN KEY ("systemId") REFERENCES "registered_systems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tenant_onboarding_applications"
  ADD CONSTRAINT "tenant_onboarding_applications_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "global_tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "tenant_onboarding_applications"
  ADD CONSTRAINT "tenant_onboarding_applications_systemId_fkey"
  FOREIGN KEY ("systemId") REFERENCES "registered_systems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

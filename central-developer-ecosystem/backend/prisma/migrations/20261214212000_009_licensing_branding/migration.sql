-- Phase 11: Cryptographic Licensing & Tenant Branding Approval

CREATE TABLE "tenant_licenses" (
    "id" UUID NOT NULL,
    "licenseUid" TEXT NOT NULL,
    "licenseSerial" TEXT NOT NULL,
    "systemId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "officialOrgName" TEXT NOT NULL,
    "approvedLogoUrl" TEXT,
    "countryCode" TEXT NOT NULL,
    "licenseType" TEXT NOT NULL DEFAULT 'STANDARD',
    "tierCode" TEXT NOT NULL,
    "permittedFeatures" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "maxUsers" INTEGER,
    "maxStudents" INTEGER,
    "subscriptionRef" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'GHS',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "signingKeyId" TEXT NOT NULL,
    "signedEnvelopeJson" JSONB NOT NULL,
    "signatureEd25519" TEXT NOT NULL,
    "issuedById" UUID NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "graceEndsAt" TIMESTAMP(3),
    "revokedById" UUID,
    "revokedAt" TIMESTAMP(3),
    "revocationReason" TEXT,
    "revocationApprovalId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_licenses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tenant_licenses_type_chk" CHECK ("licenseType" IN ('STANDARD', 'PREMIUM', 'ENTERPRISE', 'SOVEREIGN', 'TRIAL')),
    CONSTRAINT "tenant_licenses_status_chk" CHECK ("status" IN ('ACTIVE', 'GRACE_PERIOD', 'SUSPENDED', 'REVOKED', 'EXPIRED')),
    CONSTRAINT "tenant_licenses_dates_chk" CHECK ("expiresAt" > "validFrom")
);

CREATE TABLE "tenant_branding_submissions" (
    "id" UUID NOT NULL,
    "submissionRef" TEXT NOT NULL,
    "tenantId" UUID NOT NULL,
    "systemId" UUID NOT NULL,
    "proposedInstitutionName" TEXT NOT NULL,
    "normalizedOrgName" TEXT NOT NULL,
    "proposedLogoUrl" TEXT,
    "logoSha256" TEXT,
    "brandColorsJson" JSONB NOT NULL DEFAULT '{}',
    "documentBrandingJson" JSONB NOT NULL DEFAULT '{}',
    "loginPageBrandingJson" JSONB NOT NULL DEFAULT '{}',
    "officialReportBrandingJson" JSONB NOT NULL DEFAULT '{}',
    "gbsAttributionText" TEXT NOT NULL DEFAULT 'Powered by GBS Company of Management System',
    "gbsAttributionLocked" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
    "submittedBy" TEXT NOT NULL,
    "reviewerId" UUID,
    "reviewNotes" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_branding_submissions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tenant_branding_status_chk" CHECK ("status" IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'SUPERSEDED')),
    CONSTRAINT "tenant_branding_gbs_attribution_chk" CHECK (
      "gbsAttributionLocked" = true AND "gbsAttributionText" ~* 'GBS'
    )
);

CREATE UNIQUE INDEX "tenant_licenses_licenseUid_key" ON "tenant_licenses"("licenseUid");
CREATE UNIQUE INDEX "tenant_licenses_licenseSerial_key" ON "tenant_licenses"("licenseSerial");
CREATE INDEX "tenant_licenses_system_tenant_status_idx" ON "tenant_licenses"("systemId", "tenantId", "status");
CREATE INDEX "tenant_licenses_status_expiresAt_idx" ON "tenant_licenses"("status", "expiresAt");

CREATE UNIQUE INDEX "tenant_branding_submissions_submissionRef_key" ON "tenant_branding_submissions"("submissionRef");
CREATE INDEX "tenant_branding_submissions_tenant_status_idx" ON "tenant_branding_submissions"("tenantId", "status");
CREATE INDEX "tenant_branding_submissions_normalized_status_idx" ON "tenant_branding_submissions"("normalizedOrgName", "status");

ALTER TABLE "tenant_licenses"
  ADD CONSTRAINT "tenant_licenses_systemId_fkey"
  FOREIGN KEY ("systemId") REFERENCES "registered_systems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tenant_licenses"
  ADD CONSTRAINT "tenant_licenses_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "global_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tenant_licenses"
  ADD CONSTRAINT "tenant_licenses_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "tenant_subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tenant_branding_submissions"
  ADD CONSTRAINT "tenant_branding_submissions_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "global_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tenant_branding_submissions"
  ADD CONSTRAINT "tenant_branding_submissions_systemId_fkey"
  FOREIGN KEY ("systemId") REFERENCES "registered_systems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

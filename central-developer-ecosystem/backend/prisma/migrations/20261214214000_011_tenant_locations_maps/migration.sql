-- Phase 13: Google Maps Platform & Tenant Location Registration

CREATE TABLE "tenant_locations" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "registeredAddress" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    "postalCode" TEXT,
    "latitude" DECIMAL(10,7),
    "longitude" DECIMAL(10,7),
    "source" TEXT NOT NULL DEFAULT 'MANUAL_ADDRESS',
    "consentGranted" BOOLEAN NOT NULL DEFAULT false,
    "consentNoticeText" TEXT,
    "googlePlaceId" TEXT,
    "formattedPlaceAddress" TEXT,
    "verificationStatus" TEXT NOT NULL DEFAULT 'UNVERIFIED',
    "verifiedById" UUID,
    "verifiedAt" TIMESTAMP(3),
    "verificationNotes" TEXT,
    "lastUpdatedById" UUID,
    "locationHistoryJson" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_locations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tenant_locations_source_chk" CHECK (
      "source" IN ('EXPLICIT_GEOLOCATION', 'MANUAL_ADDRESS', 'GOOGLE_PLACES_VERIFIED')
    ),
    CONSTRAINT "tenant_locations_verification_chk" CHECK (
      "verificationStatus" IN ('UNVERIFIED', 'VERIFIED', 'DISPUTED')
    ),
    CONSTRAINT "tenant_locations_explicit_consent_chk" CHECK (
      ("source" <> 'EXPLICIT_GEOLOCATION') OR ("consentGranted" = true AND "latitude" IS NOT NULL AND "longitude" IS NOT NULL)
    ),
    CONSTRAINT "tenant_locations_no_worker_tracking_chk" CHECK (
      NOT ("locationHistoryJson"::text ~* '"(workerId|employeeGpsTrack|studentGpsTrack|covertLocation|backgroundTrack)"')
    )
);

CREATE UNIQUE INDEX "tenant_locations_tenantId_key" ON "tenant_locations"("tenantId");
CREATE INDEX "tenant_locations_country_region_ver_idx" ON "tenant_locations"("countryCode", "region", "verificationStatus");
CREATE INDEX "tenant_locations_lat_lng_idx" ON "tenant_locations"("latitude", "longitude");

ALTER TABLE "tenant_locations"
  ADD CONSTRAINT "tenant_locations_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "global_tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

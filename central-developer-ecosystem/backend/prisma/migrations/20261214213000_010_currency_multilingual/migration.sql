-- Phase 12: Central Currency & Multilingual Services

CREATE TABLE "exchange_rate_snapshots" (
    "id" UUID NOT NULL,
    "baseCurrency" TEXT NOT NULL,
    "quoteCurrency" TEXT NOT NULL,
    "rate" DECIMAL(18,8) NOT NULL,
    "providerSource" TEXT NOT NULL,
    "retrievedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "recordedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exchange_rate_snapshots_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "exchange_rate_snapshots_rate_positive_chk" CHECK ("rate" > 0),
    CONSTRAINT "exchange_rate_snapshots_pair_distinct_chk" CHECK ("baseCurrency" <> "quoteCurrency"),
    CONSTRAINT "exchange_rate_snapshots_validity_chk" CHECK ("validUntil" > "retrievedAt")
);

CREATE TABLE "language_packs" (
    "id" UUID NOT NULL,
    "languageCode" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "nativeName" TEXT NOT NULL,
    "fallbackLanguageCode" TEXT NOT NULL DEFAULT 'en',
    "localeTag" TEXT NOT NULL,
    "direction" TEXT NOT NULL DEFAULT 'LTR',
    "dateFormat" TEXT NOT NULL DEFAULT 'YYYY-MM-DD',
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "approvedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "language_packs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "language_packs_direction_chk" CHECK ("direction" IN ('LTR', 'RTL'))
);

CREATE TABLE "translation_entries" (
    "id" UUID NOT NULL,
    "languagePackId" UUID NOT NULL,
    "translationKey" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'UI',
    "translatedText" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'HUMAN_VERIFIED',
    "isProtectedLegalOrFinancial" BOOLEAN NOT NULL DEFAULT false,
    "verifiedById" UUID,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "translation_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "translation_entries_category_chk" CHECK ("category" IN ('UI', 'NOTIFICATION', 'LEGAL', 'FINANCIAL')),
    CONSTRAINT "translation_entries_source_chk" CHECK ("source" IN ('HUMAN_VERIFIED', 'AUTOMATIC_MACHINE')),
    CONSTRAINT "translation_entries_legal_financial_verified_chk" CHECK (
      (NOT "isProtectedLegalOrFinancial" AND "category" NOT IN ('LEGAL', 'FINANCIAL'))
      OR ("source" = 'HUMAN_VERIFIED' AND "verifiedById" IS NOT NULL)
    )
);

CREATE INDEX "exchange_rate_snapshots_pair_retrieved_idx" ON "exchange_rate_snapshots"("baseCurrency", "quoteCurrency", "retrievedAt");
CREATE INDEX "exchange_rate_snapshots_pair_validUntil_idx" ON "exchange_rate_snapshots"("baseCurrency", "quoteCurrency", "validUntil");

CREATE UNIQUE INDEX "language_packs_languageCode_key" ON "language_packs"("languageCode");
CREATE INDEX "language_packs_approved_code_idx" ON "language_packs"("approved", "languageCode");

CREATE UNIQUE INDEX "translation_entries_pack_key_key" ON "translation_entries"("languagePackId", "translationKey");
CREATE INDEX "translation_entries_key_category_idx" ON "translation_entries"("translationKey", "category");

ALTER TABLE "translation_entries"
  ADD CONSTRAINT "translation_entries_languagePackId_fkey"
  FOREIGN KEY ("languagePackId") REFERENCES "language_packs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

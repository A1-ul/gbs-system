-- Phase 10: Global Multi-Product Pricing Engine, Backend Payment Verification & Subscriptions

CREATE TABLE "pricing_plans" (
    "id" UUID NOT NULL,
    "planCode" TEXT NOT NULL,
    "systemCode" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "organizationType" TEXT NOT NULL,
    "pricingModel" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pricing_plans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pricing_plans_model_chk" CHECK (
      "pricingModel" IN (
        'PER_STUDENT',
        'PER_PATIENT',
        'PER_FACILITY',
        'PER_EMPLOYEE',
        'PER_MEMBER',
        'PER_TRANSACTION',
        'PER_INSTITUTION',
        'FIXED_MONTHLY',
        'ANNUAL',
        'USAGE_BASED',
        'HYBRID',
        'ENTERPRISE_CUSTOM'
      )
    )
);

CREATE TABLE "pricing_versions" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'GHS',
    "unitPrice" DECIMAL(14,4) NOT NULL,
    "baseFixedFee" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "billingCycle" TEXT NOT NULL DEFAULT 'MONTHLY',
    "taxRatePct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "discountRulesJson" JSONB NOT NULL DEFAULT '{}',
    "gracePeriodDays" INTEGER NOT NULL DEFAULT 7,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "approvalRequestId" UUID,
    "approvedById" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pricing_versions_nonneg_chk" CHECK ("unitPrice" >= 0 AND "baseFixedFee" >= 0 AND "taxRatePct" >= 0 AND "taxRatePct" <= 100 AND "gracePeriodDays" >= 0),
    CONSTRAINT "pricing_versions_cycle_chk" CHECK ("billingCycle" IN ('MONTHLY', 'ANNUAL', 'CUSTOM')),
    CONSTRAINT "pricing_versions_status_chk" CHECK ("status" IN ('DRAFT', 'ACTIVE', 'SUPERSEDED', 'RETIRED'))
);

CREATE TABLE "tenant_subscriptions" (
    "id" UUID NOT NULL,
    "subscriptionRef" TEXT NOT NULL,
    "tenantId" UUID NOT NULL,
    "systemId" UUID NOT NULL,
    "pricingVersionId" UUID NOT NULL,
    "billingCycle" TEXT NOT NULL DEFAULT 'MONTHLY',
    "currencyCode" TEXT NOT NULL DEFAULT 'GHS',
    "unitCount" INTEGER NOT NULL,
    "agreedUnitPrice" DECIMAL(14,4) NOT NULL,
    "agreedBaseFixedFee" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "agreedTaxRatePct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "agreedDiscountPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "gracePeriodDays" INTEGER NOT NULL DEFAULT 7,
    "status" TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
    "currentPeriodStart" TIMESTAMP(3) NOT NULL,
    "currentPeriodEnd" TIMESTAMP(3) NOT NULL,
    "graceEndsAt" TIMESTAMP(3) NOT NULL,
    "renewalNoticeSentAt" TIMESTAMP(3),
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_subscriptions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tenant_subscriptions_units_chk" CHECK ("unitCount" >= 1 AND "agreedUnitPrice" >= 0 AND "agreedBaseFixedFee" >= 0),
    CONSTRAINT "tenant_subscriptions_status_chk" CHECK (
      "status" IN ('PENDING_PAYMENT', 'ACTIVE', 'GRACE_PERIOD', 'PAST_DUE', 'SUSPENDED', 'EXPIRED', 'CANCELLED')
    )
);

CREATE TABLE "billing_invoices" (
    "id" UUID NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "tenantId" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'GHS',
    "unitCount" INTEGER NOT NULL,
    "unitPrice" DECIMAL(14,4) NOT NULL,
    "baseFixedFee" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "subtotalAmount" DECIMAL(14,2) NOT NULL,
    "discountAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalAmount" DECIMAL(14,2) NOT NULL,
    "amountPaid" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "outstandingBalance" DECIMAL(14,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "receiptNumber" TEXT,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "lineItemsJson" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_invoices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "billing_invoices_amounts_chk" CHECK ("totalAmount" >= 0 AND "amountPaid" >= 0 AND "outstandingBalance" >= 0),
    CONSTRAINT "billing_invoices_status_chk" CHECK ("status" IN ('ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'VOIDED'))
);

CREATE TABLE "payment_verifications" (
    "id" UUID NOT NULL,
    "paymentRef" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "providerCode" TEXT NOT NULL,
    "merchantAccountId" TEXT NOT NULL,
    "tenantId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "expectedAmount" DECIMAL(14,2) NOT NULL,
    "expectedCurrency" TEXT NOT NULL,
    "verifiedAmount" DECIMAL(14,2),
    "verifiedCurrency" TEXT,
    "providerTransactionRef" TEXT,
    "webhookSignatureValid" BOOLEAN NOT NULL DEFAULT false,
    "settlementStage" TEXT NOT NULL DEFAULT 'INITIATED',
    "rejectionReason" TEXT,
    "providerPayloadJson" JSONB,
    "initiatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "providerConfirmedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_verifications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payment_verifications_provider_chk" CHECK (
      "providerCode" IN ('PAYSTACK', 'HUBTEL_MOMO', 'MTN_MOMO_GH', 'BANK_TRANSFER_GH', 'STRIPE_INTL', 'CUSTOM_REGIONAL')
    ),
    CONSTRAINT "payment_verifications_stage_chk" CHECK (
      "settlementStage" IN ('INITIATED', 'PROVIDER_CONFIRMED', 'INVOICE_SETTLED', 'SUBSCRIPTION_ACTIVATED', 'REJECTED')
    )
);

CREATE UNIQUE INDEX "pricing_plans_planCode_key" ON "pricing_plans"("planCode");
CREATE INDEX "pricing_plans_system_org_active_idx" ON "pricing_plans"("systemCode", "organizationType", "active");

CREATE UNIQUE INDEX "pricing_versions_planId_versionNumber_key" ON "pricing_versions"("planId", "versionNumber");
CREATE INDEX "pricing_versions_plan_status_effective_idx" ON "pricing_versions"("planId", "status", "effectiveFrom");

CREATE UNIQUE INDEX "tenant_subscriptions_subscriptionRef_key" ON "tenant_subscriptions"("subscriptionRef");
CREATE INDEX "tenant_subscriptions_tenant_status_idx" ON "tenant_subscriptions"("tenantId", "status");
CREATE INDEX "tenant_subscriptions_system_status_idx" ON "tenant_subscriptions"("systemId", "status");
CREATE INDEX "tenant_subscriptions_period_status_idx" ON "tenant_subscriptions"("currentPeriodEnd", "status");

CREATE UNIQUE INDEX "billing_invoices_invoiceNumber_key" ON "billing_invoices"("invoiceNumber");
CREATE UNIQUE INDEX "billing_invoices_receiptNumber_key" ON "billing_invoices"("receiptNumber");
CREATE INDEX "billing_invoices_tenant_status_idx" ON "billing_invoices"("tenantId", "status");
CREATE INDEX "billing_invoices_subscription_created_idx" ON "billing_invoices"("subscriptionId", "createdAt");

CREATE UNIQUE INDEX "payment_verifications_paymentRef_key" ON "payment_verifications"("paymentRef");
CREATE UNIQUE INDEX "payment_verifications_idempotencyKey_key" ON "payment_verifications"("idempotencyKey");
CREATE UNIQUE INDEX "payment_verifications_providerTransactionRef_key" ON "payment_verifications"("providerTransactionRef");
CREATE INDEX "payment_verifications_tenant_stage_idx" ON "payment_verifications"("tenantId", "settlementStage");
CREATE INDEX "payment_verifications_invoice_stage_idx" ON "payment_verifications"("invoiceId", "settlementStage");

ALTER TABLE "pricing_versions"
  ADD CONSTRAINT "pricing_versions_planId_fkey"
  FOREIGN KEY ("planId") REFERENCES "pricing_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tenant_subscriptions"
  ADD CONSTRAINT "tenant_subscriptions_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "global_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tenant_subscriptions"
  ADD CONSTRAINT "tenant_subscriptions_systemId_fkey"
  FOREIGN KEY ("systemId") REFERENCES "registered_systems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tenant_subscriptions"
  ADD CONSTRAINT "tenant_subscriptions_pricingVersionId_fkey"
  FOREIGN KEY ("pricingVersionId") REFERENCES "pricing_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "billing_invoices"
  ADD CONSTRAINT "billing_invoices_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "global_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "billing_invoices"
  ADD CONSTRAINT "billing_invoices_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "tenant_subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_verifications"
  ADD CONSTRAINT "payment_verifications_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "global_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_verifications"
  ADD CONSTRAINT "payment_verifications_invoiceId_fkey"
  FOREIGN KEY ("invoiceId") REFERENCES "billing_invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

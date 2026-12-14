import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { getPrisma } from '../../core/database/prisma';
import { AppError } from '../../core/errors/AppError';
import { timingSafeEqualString } from '../../core/crypto/tokens';
import { verifyAndConsumeApproval } from '../permissions/approvals.service';
import { resolveRuntimeSecretForInternalService } from '../permissions/secretsVault.service';
import { recordAndEvaluateSecurityIncident } from '../soc/soc.service';
import { canonicalJsonStringify } from '../../../../sdk/dist/index';
import type { PaymentProviderCode } from './billing.schemas';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

const BASELINE_PLANS: Array<{
  planCode: string;
  systemCode: string;
  displayName: string;
  organizationType: string;
  pricingModel: string;
  description: string;
  currencyCode: string;
  unitPrice: number;
  baseFixedFee: number;
  billingCycle: 'MONTHLY' | 'ANNUAL' | 'CUSTOM';
  taxRatePct: number;
  gracePeriodDays: number;
  discountRules: Record<string, unknown>;
}> = [
  {
    planCode: 'SCHOOL_JHS_STD',
    systemCode: 'GBS_SCHOOL',
    displayName: 'GBS School — Junior High School (JHS)',
    organizationType: 'JHS',
    pricingModel: 'PER_STUDENT',
    description: 'Preserved GBS School JHS baseline: GH₵5.00 per student.',
    currencyCode: 'GHS',
    unitPrice: 5,
    baseFixedFee: 0,
    billingCycle: 'MONTHLY',
    taxRatePct: 0,
    gracePeriodDays: 7,
    discountRules: { annualDiscountPct: 10 }
  },
  {
    planCode: 'SCHOOL_SHS_STD',
    systemCode: 'GBS_SCHOOL',
    displayName: 'GBS School — Senior High School (SHS)',
    organizationType: 'SHS',
    pricingModel: 'PER_STUDENT',
    description: 'Preserved GBS School SHS baseline: GH₵10.00 per student.',
    currencyCode: 'GHS',
    unitPrice: 10,
    baseFixedFee: 0,
    billingCycle: 'MONTHLY',
    taxRatePct: 0,
    gracePeriodDays: 7,
    discountRules: { annualDiscountPct: 10 }
  },
  {
    planCode: 'SCHOOL_UNI_STD',
    systemCode: 'GBS_SCHOOL',
    displayName: 'GBS School — University & Tertiary',
    organizationType: 'UNIVERSITY',
    pricingModel: 'PER_STUDENT',
    description: 'Preserved GBS School University baseline: GH₵20.00 per student.',
    currencyCode: 'GHS',
    unitPrice: 20,
    baseFixedFee: 0,
    billingCycle: 'MONTHLY',
    taxRatePct: 0,
    gracePeriodDays: 10,
    discountRules: { annualDiscountPct: 10 }
  },
  {
    planCode: 'HOSPITAL_FACILITY_HYBRID',
    systemCode: 'GBS_HOSPITAL',
    displayName: 'GBS Hospital — Hybrid Facility + Per-Patient',
    organizationType: 'HOSPITAL',
    pricingModel: 'HYBRID',
    description: 'Base monthly facility fee plus per-active-patient usage pricing.',
    currencyCode: 'GHS',
    unitPrice: 3.5,
    baseFixedFee: 1500,
    billingCycle: 'MONTHLY',
    taxRatePct: 15,
    gracePeriodDays: 7,
    discountRules: { annualDiscountPct: 12, volumeTiers: [{ minUnits: 1000, discountPct: 8 }] }
  },
  {
    planCode: 'EXAM_TRANSACTION_STD',
    systemCode: 'GBS_EXAM',
    displayName: 'GBS Examination — Per-Candidate Assessment',
    organizationType: 'EXAM_BOARD',
    pricingModel: 'PER_TRANSACTION',
    description: 'Per-candidate examination session fee.',
    currencyCode: 'GHS',
    unitPrice: 15,
    baseFixedFee: 0,
    billingCycle: 'CUSTOM',
    taxRatePct: 0,
    gracePeriodDays: 5,
    discountRules: { volumeTiers: [{ minUnits: 500, discountPct: 5 }] }
  },
  {
    planCode: 'LOAN_MEMBER_STD',
    systemCode: 'GBS_LOAN',
    displayName: 'GBS Loan & Microfinance — Per Registered Member',
    organizationType: 'MICROFINANCE',
    pricingModel: 'PER_MEMBER',
    description: 'Per active borrower/member monthly platform fee.',
    currencyCode: 'GHS',
    unitPrice: 8,
    baseFixedFee: 500,
    billingCycle: 'MONTHLY',
    taxRatePct: 15,
    gracePeriodDays: 7,
    discountRules: { annualDiscountPct: 10 }
  },
  {
    planCode: 'REAL_ESTATE_INSTITUTION_STD',
    systemCode: 'GBS_REAL_ESTATE',
    displayName: 'GBS Real Estate — Fixed Monthly Institution Plan',
    organizationType: 'REAL_ESTATE',
    pricingModel: 'FIXED_MONTHLY',
    description: 'Fixed monthly agency platform license.',
    currencyCode: 'GHS',
    unitPrice: 0,
    baseFixedFee: 2500,
    billingCycle: 'MONTHLY',
    taxRatePct: 15,
    gracePeriodDays: 7,
    discountRules: { annualDiscountPct: 15 }
  },
  {
    planCode: 'POLICE_ENTERPRISE_CUSTOM',
    systemCode: 'GBS_POLICE',
    displayName: 'GBS Police — Enterprise Command Agreement',
    organizationType: 'POLICE_COMMAND',
    pricingModel: 'ENTERPRISE_CUSTOM',
    description: 'Annual sovereign/enterprise command license per operational unit.',
    currencyCode: 'GHS',
    unitPrice: 25,
    baseFixedFee: 5000,
    billingCycle: 'ANNUAL',
    taxRatePct: 0,
    gracePeriodDays: 14,
    discountRules: {}
  }
];

let baselineSeeded = false;

export async function ensureBaselinePricingPlans() {
  if (baselineSeeded) return;
  const prisma = getPrisma();
  for (const b of BASELINE_PLANS) {
    const plan = await prisma.pricingPlan.upsert({
      where: { planCode: b.planCode },
      create: {
        planCode: b.planCode,
        systemCode: b.systemCode,
        displayName: b.displayName,
        organizationType: b.organizationType,
        pricingModel: b.pricingModel,
        description: b.description,
        active: true
      },
      update: {}
    });
    const existingV1 = await prisma.pricingVersion.findUnique({
      where: { planId_versionNumber: { planId: plan.id, versionNumber: 1 } }
    });
    if (!existingV1) {
      await prisma.pricingVersion.create({
        data: {
          planId: plan.id,
          versionNumber: 1,
          currencyCode: b.currencyCode,
          unitPrice: b.unitPrice,
          baseFixedFee: b.baseFixedFee,
          billingCycle: b.billingCycle,
          taxRatePct: b.taxRatePct,
          discountRulesJson: b.discountRules as Prisma.InputJsonValue,
          gracePeriodDays: b.gracePeriodDays,
          status: 'ACTIVE',
          effectiveFrom: new Date('2026-01-01T00:00:00.000Z')
        }
      });
    }
  }
  baselineSeeded = true;
}

export function resetBillingSeedFlagForTest() {
  baselineSeeded = false;
}

export async function listPricingPlans(systemCode?: string) {
  await ensureBaselinePricingPlans();
  const prisma = getPrisma();
  const plans = await prisma.pricingPlan.findMany({
    where: systemCode ? { systemCode: systemCode.trim().toUpperCase() } : undefined,
    orderBy: [{ systemCode: 'asc' }, { planCode: 'asc' }],
    include: {
      versions: {
        orderBy: { versionNumber: 'desc' }
      }
    }
  });
  return {
    plans: plans.map((p) => ({
      ...p,
      versions: p.versions.map((v) => ({
        ...v,
        unitPrice: Number(v.unitPrice),
        baseFixedFee: Number(v.baseFixedFee),
        taxRatePct: Number(v.taxRatePct)
      }))
    }))
  };
}

export async function createPricingPlan(input: {
  actorId: string;
  planCode: string;
  systemCode: string;
  displayName: string;
  organizationType: string;
  pricingModel: string;
  description: string;
  currencyCode: string;
  unitPrice: number;
  baseFixedFee: number;
  billingCycle: 'MONTHLY' | 'ANNUAL' | 'CUSTOM';
  taxRatePct: number;
  gracePeriodDays: number;
  discountRules: Record<string, unknown>;
}) {
  await ensureBaselinePricingPlans();
  const prisma = getPrisma();
  const planCode = input.planCode.trim().toUpperCase();
  const existing = await prisma.pricingPlan.findUnique({ where: { planCode } });
  if (existing) {
    throw new AppError(409, 'PRICING_PLAN_EXISTS', `Pricing plan '${planCode}' already exists.`);
  }

  return prisma.$transaction(async (tx) => {
    const plan = await tx.pricingPlan.create({
      data: {
        planCode,
        systemCode: input.systemCode.trim().toUpperCase(),
        displayName: input.displayName.trim(),
        organizationType: input.organizationType.trim().toUpperCase(),
        pricingModel: input.pricingModel,
        description: input.description,
        active: true,
        createdById: input.actorId
      }
    });
    const version = await tx.pricingVersion.create({
      data: {
        planId: plan.id,
        versionNumber: 1,
        currencyCode: input.currencyCode.trim().toUpperCase(),
        unitPrice: input.unitPrice,
        baseFixedFee: input.baseFixedFee,
        billingCycle: input.billingCycle,
        taxRatePct: input.taxRatePct,
        discountRulesJson: input.discountRules as Prisma.InputJsonValue,
        gracePeriodDays: input.gracePeriodDays,
        status: 'ACTIVE',
        effectiveFrom: new Date(),
        createdById: input.actorId,
        approvedById: input.actorId
      }
    });
    return {
      plan,
      version: {
        ...version,
        unitPrice: Number(version.unitPrice),
        baseFixedFee: Number(version.baseFixedFee),
        taxRatePct: Number(version.taxRatePct)
      }
    };
  });
}

/**
 * Controlled dual-approved pricing update: NEVER mutates historical versions or existing tenant contracts!
 * Creates versionNumber + 1 and supersedes prior active version cleanly.
 */
export async function publishNewPricingVersion(params: {
  planCode: string;
  actorId: string;
  currencyCode: string;
  unitPrice: number;
  baseFixedFee: number;
  billingCycle: 'MONTHLY' | 'ANNUAL' | 'CUSTOM';
  taxRatePct: number;
  gracePeriodDays: number;
  effectiveFrom?: string;
  discountRules: Record<string, unknown>;
  approvalRequestId: string;
}) {
  await ensureBaselinePricingPlans();
  const prisma = getPrisma();
  const planCode = params.planCode.trim().toUpperCase();
  const plan = await prisma.pricingPlan.findUnique({
    where: { planCode },
    include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } }
  });
  if (!plan) {
    throw new AppError(404, 'PRICING_PLAN_NOT_FOUND', `Pricing plan '${planCode}' not found.`);
  }

  const consumed = await verifyAndConsumeApproval({
    approvalRequestId: params.approvalRequestId,
    expectedActionType: 'APPROVE_PRICING_VERSION',
    expectedTargetEntityId: plan.id,
    expectedPayload: {
      planCode,
      currencyCode: params.currencyCode.trim().toUpperCase(),
      unitPrice: params.unitPrice,
      baseFixedFee: params.baseFixedFee,
      billingCycle: params.billingCycle,
      taxRatePct: params.taxRatePct
    },
    executorId: params.actorId
  });

  const nextVersionNum = (plan.versions[0]?.versionNumber || 0) + 1;
  const effectiveFrom = params.effectiveFrom ? new Date(params.effectiveFrom) : new Date();

  const created = await prisma.$transaction(async (tx) => {
    await tx.pricingVersion.updateMany({
      where: { planId: plan.id, status: 'ACTIVE' },
      data: { status: 'SUPERSEDED', effectiveTo: effectiveFrom }
    });

    return tx.pricingVersion.create({
      data: {
        planId: plan.id,
        versionNumber: nextVersionNum,
        currencyCode: params.currencyCode.trim().toUpperCase(),
        unitPrice: params.unitPrice,
        baseFixedFee: params.baseFixedFee,
        billingCycle: params.billingCycle,
        taxRatePct: params.taxRatePct,
        discountRulesJson: params.discountRules as Prisma.InputJsonValue,
        gracePeriodDays: params.gracePeriodDays,
        status: 'ACTIVE',
        effectiveFrom,
        approvalRequestId: consumed.approvalId,
        approvedById: consumed.approverId,
        createdById: params.actorId
      }
    });
  });

  return {
    planCode,
    previousVersionNumber: nextVersionNum - 1,
    version: {
      ...created,
      unitPrice: Number(created.unitPrice),
      baseFixedFee: Number(created.baseFixedFee),
      taxRatePct: Number(created.taxRatePct)
    },
    contractImmutabilityNotice: 'Existing tenant subscriptions remain pinned to their previously contracted pricing version.'
  };
}

function computeLineAmounts(params: {
  unitCount: number;
  unitPrice: number;
  baseFixedFee: number;
  billingCycle: 'MONTHLY' | 'ANNUAL' | 'CUSTOM';
  planDefaultCycle: string;
  taxRatePct: number;
  discountPct: number;
}) {
  const cycleMultiplier =
    params.billingCycle === 'ANNUAL' && params.planDefaultCycle === 'MONTHLY' ? 12 : 1;
  const rawVariable = params.unitCount * params.unitPrice * cycleMultiplier;
  const rawFixed = params.baseFixedFee * cycleMultiplier;
  const subtotalAmount = round2(rawVariable + rawFixed);
  const discountAmount = round2((subtotalAmount * params.discountPct) / 100);
  const taxableAmount = round2(Math.max(0, subtotalAmount - discountAmount));
  const taxAmount = round2((taxableAmount * params.taxRatePct) / 100);
  const totalAmount = round2(taxableAmount + taxAmount);

  return {
    cycleMultiplier,
    subtotalAmount,
    discountAmount,
    taxAmount,
    totalAmount
  };
}

function resolveAutomaticDiscountPct(
  discountRulesJson: unknown,
  unitCount: number,
  billingCycle: 'MONTHLY' | 'ANNUAL' | 'CUSTOM',
  explicitCustomDiscountPct?: number
): number {
  let pct = explicitCustomDiscountPct ?? 0;
  const rules = (discountRulesJson || {}) as {
    annualDiscountPct?: number;
    volumeTiers?: Array<{ minUnits: number; discountPct: number }>;
  };
  if (billingCycle === 'ANNUAL' && typeof rules.annualDiscountPct === 'number') {
    pct = Math.max(pct, rules.annualDiscountPct);
  }
  if (Array.isArray(rules.volumeTiers)) {
    for (const tier of rules.volumeTiers) {
      if (unitCount >= tier.minUnits) {
        pct = Math.max(pct, tier.discountPct);
      }
    }
  }
  return Math.min(50, Math.max(0, pct));
}

export async function calculatePricingQuote(input: {
  planCode: string;
  unitCount: number;
  billingCycleOverride?: 'MONTHLY' | 'ANNUAL' | 'CUSTOM';
  customDiscountPct?: number;
}) {
  await ensureBaselinePricingPlans();
  const prisma = getPrisma();
  const plan = await prisma.pricingPlan.findUnique({
    where: { planCode: input.planCode.trim().toUpperCase() },
    include: {
      versions: {
        where: { status: 'ACTIVE' },
        orderBy: { versionNumber: 'desc' },
        take: 1
      }
    }
  });
  if (!plan || !plan.active || plan.versions.length === 0) {
    throw new AppError(404, 'ACTIVE_PRICING_VERSION_NOT_FOUND', `No active pricing version found for '${input.planCode}'.`);
  }

  const v = plan.versions[0];
  const cycle = (input.billingCycleOverride || v.billingCycle) as 'MONTHLY' | 'ANNUAL' | 'CUSTOM';
  const discountPct = resolveAutomaticDiscountPct(v.discountRulesJson, input.unitCount, cycle, input.customDiscountPct);
  const calc = computeLineAmounts({
    unitCount: input.unitCount,
    unitPrice: Number(v.unitPrice),
    baseFixedFee: Number(v.baseFixedFee),
    billingCycle: cycle,
    planDefaultCycle: v.billingCycle,
    taxRatePct: Number(v.taxRatePct),
    discountPct
  });

  return {
    planCode: plan.planCode,
    systemCode: plan.systemCode,
    pricingModel: plan.pricingModel,
    versionNumber: v.versionNumber,
    pricingVersionId: v.id,
    currencyCode: v.currencyCode,
    billingCycle: cycle,
    unitCount: input.unitCount,
    unitPrice: Number(v.unitPrice),
    baseFixedFee: Number(v.baseFixedFee),
    discountPct,
    taxRatePct: Number(v.taxRatePct),
    ...calc
  };
}

function generateBillingRef(prefix: 'SUB' | 'INV' | 'PAY' | 'RCPT'): string {
  const yr = new Date().getUTCFullYear();
  return `${prefix}-${yr}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

/**
 * Creates an immutable TenantSubscription contract snapshot + initial ISSUED BillingInvoice.
 * Blocks unapproved (PENDING_APPROVAL / REJECTED) tenants strictly!
 */
export async function createTenantSubscriptionAndInvoice(params: {
  actorId: string;
  tenantId: string;
  planCode: string;
  unitCount: number;
  billingCycle?: 'MONTHLY' | 'ANNUAL' | 'CUSTOM';
  customDiscountPct: number;
  periodDays?: number;
}) {
  await ensureBaselinePricingPlans();
  const prisma = getPrisma();

  const tenant = await prisma.globalTenant.findUnique({
    where: { id: params.tenantId },
    include: { system: { select: { id: true, systemCode: true } } }
  });
  if (!tenant) throw new AppError(404, 'TENANT_NOT_FOUND', 'Tenant not found.');

  if (['PENDING_APPROVAL', 'REJECTED', 'DELETION_PENDING', 'ARCHIVED'].includes(tenant.lifecycleStatus)) {
    throw new AppError(
      403,
      'TENANT_NOT_APPROVED_FOR_BILLING',
      `Tenant status '${tenant.lifecycleStatus}' is not eligible for subscription creation. Developer approval is required first.`
    );
  }

  const plan = await prisma.pricingPlan.findUnique({
    where: { planCode: params.planCode.trim().toUpperCase() },
    include: {
      versions: { where: { status: 'ACTIVE' }, orderBy: { versionNumber: 'desc' }, take: 1 }
    }
  });
  if (!plan || !plan.active || plan.versions.length === 0) {
    throw new AppError(404, 'ACTIVE_PRICING_VERSION_NOT_FOUND', `Active pricing plan '${params.planCode}' not found.`);
  }
  if (plan.systemCode !== 'GLOBAL' && plan.systemCode !== tenant.system.systemCode) {
    throw new AppError(
      400,
      'PRICING_PLAN_PRODUCT_MISMATCH',
      `Pricing plan '${plan.planCode}' belongs to '${plan.systemCode}', not tenant product '${tenant.system.systemCode}'.`
    );
  }

  const ver = plan.versions[0];
  const cycle = (params.billingCycle || ver.billingCycle) as 'MONTHLY' | 'ANNUAL' | 'CUSTOM';
  const discountPct = resolveAutomaticDiscountPct(ver.discountRulesJson, params.unitCount, cycle, params.customDiscountPct);
  const unitPrice = Number(ver.unitPrice);
  const baseFixedFee = Number(ver.baseFixedFee);
  const taxRatePct = Number(ver.taxRatePct);

  const calc = computeLineAmounts({
    unitCount: params.unitCount,
    unitPrice,
    baseFixedFee,
    billingCycle: cycle,
    planDefaultCycle: ver.billingCycle,
    taxRatePct,
    discountPct
  });

  const now = new Date();
  const days = params.periodDays ?? (cycle === 'ANNUAL' ? 365 : 30);
  const periodEnd = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  const graceEndsAt = new Date(periodEnd.getTime() + ver.gracePeriodDays * 24 * 60 * 60 * 1000);
  const dueAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const created = await prisma.$transaction(async (tx) => {
    const subscription = await tx.tenantSubscription.create({
      data: {
        subscriptionRef: generateBillingRef('SUB'),
        tenantId: tenant.id,
        systemId: tenant.systemId,
        pricingVersionId: ver.id,
        billingCycle: cycle,
        currencyCode: ver.currencyCode,
        unitCount: params.unitCount,
        agreedUnitPrice: unitPrice,
        agreedBaseFixedFee: baseFixedFee,
        agreedTaxRatePct: taxRatePct,
        agreedDiscountPct: discountPct,
        gracePeriodDays: ver.gracePeriodDays,
        status: 'PENDING_PAYMENT',
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        graceEndsAt,
        createdById: params.actorId
      }
    });

    const invoice = await tx.billingInvoice.create({
      data: {
        invoiceNumber: generateBillingRef('INV'),
        tenantId: tenant.id,
        subscriptionId: subscription.id,
        currencyCode: ver.currencyCode,
        unitCount: params.unitCount,
        unitPrice,
        baseFixedFee,
        subtotalAmount: calc.subtotalAmount,
        discountAmount: calc.discountAmount,
        taxAmount: calc.taxAmount,
        totalAmount: calc.totalAmount,
        amountPaid: 0,
        outstandingBalance: calc.totalAmount,
        status: 'ISSUED',
        dueAt,
        lineItemsJson: [
          {
            planCode: plan.planCode,
            pricingModel: plan.pricingModel,
            versionNumber: ver.versionNumber,
            unitCount: params.unitCount,
            unitPrice,
            baseFixedFee,
            billingCycle: cycle,
            cycleMultiplier: calc.cycleMultiplier,
            subtotalAmount: calc.subtotalAmount,
            discountPct,
            discountAmount: calc.discountAmount,
            taxRatePct,
            taxAmount: calc.taxAmount,
            totalAmount: calc.totalAmount
          }
        ] as Prisma.InputJsonValue
      }
    });

    return { subscription, invoice };
  });

  return {
    subscription: {
      ...created.subscription,
      agreedUnitPrice: Number(created.subscription.agreedUnitPrice),
      agreedBaseFixedFee: Number(created.subscription.agreedBaseFixedFee),
      agreedTaxRatePct: Number(created.subscription.agreedTaxRatePct),
      agreedDiscountPct: Number(created.subscription.agreedDiscountPct)
    },
    invoice: {
      ...created.invoice,
      unitPrice: Number(created.invoice.unitPrice),
      baseFixedFee: Number(created.invoice.baseFixedFee),
      subtotalAmount: Number(created.invoice.subtotalAmount),
      discountAmount: Number(created.invoice.discountAmount),
      taxAmount: Number(created.invoice.taxAmount),
      totalAmount: Number(created.invoice.totalAmount),
      amountPaid: Number(created.invoice.amountPaid),
      outstandingBalance: Number(created.invoice.outstandingBalance)
    }
  };
}

/**
 * Generates a renewal invoice strictly pinned to the subscription's contracted immutable terms
 * (never silently pulls higher prices from newer pricing versions!).
 */
export async function renewSubscriptionInvoice(subscriptionId: string, unitCountOverride?: number) {
  const prisma = getPrisma();
  const sub = await prisma.tenantSubscription.findUnique({
    where: { id: subscriptionId },
    include: { pricingVersion: { include: { plan: true } } }
  });
  if (!sub) throw new AppError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription not found.');
  if (sub.status === 'CANCELLED') {
    throw new AppError(409, 'SUBSCRIPTION_CANCELLED', 'Cancelled subscription cannot be renewed.');
  }

  const units = unitCountOverride ?? sub.unitCount;
  const calc = computeLineAmounts({
    unitCount: units,
    unitPrice: Number(sub.agreedUnitPrice),
    baseFixedFee: Number(sub.agreedBaseFixedFee),
    billingCycle: sub.billingCycle as 'MONTHLY' | 'ANNUAL' | 'CUSTOM',
    planDefaultCycle: sub.pricingVersion.billingCycle,
    taxRatePct: Number(sub.agreedTaxRatePct),
    discountPct: Number(sub.agreedDiscountPct)
  });

  const dueAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const invoice = await prisma.billingInvoice.create({
    data: {
      invoiceNumber: generateBillingRef('INV'),
      tenantId: sub.tenantId,
      subscriptionId: sub.id,
      currencyCode: sub.currencyCode,
      unitCount: units,
      unitPrice: Number(sub.agreedUnitPrice),
      baseFixedFee: Number(sub.agreedBaseFixedFee),
      subtotalAmount: calc.subtotalAmount,
      discountAmount: calc.discountAmount,
      taxAmount: calc.taxAmount,
      totalAmount: calc.totalAmount,
      amountPaid: 0,
      outstandingBalance: calc.totalAmount,
      status: 'ISSUED',
      dueAt,
      lineItemsJson: [
        {
          type: 'RENEWAL',
          planCode: sub.pricingVersion.plan.planCode,
          contractedVersionNumber: sub.pricingVersion.versionNumber,
          unitCount: units,
          agreedUnitPrice: Number(sub.agreedUnitPrice),
          agreedBaseFixedFee: Number(sub.agreedBaseFixedFee),
          totalAmount: calc.totalAmount
        }
      ] as Prisma.InputJsonValue
    }
  });

  return {
    contractedPricingVersion: sub.pricingVersion.versionNumber,
    invoice: {
      ...invoice,
      unitPrice: Number(invoice.unitPrice),
      totalAmount: Number(invoice.totalAmount),
      outstandingBalance: Number(invoice.outstandingBalance)
    }
  };
}

/**
 * STAGE 1: Payment Initiation (strictly separated from Provider Confirmation, Invoice Settlement & Activation).
 * Reads configured provider merchant account from Managed Secrets Vault — fails honestly 503 if unconfigured.
 */
export async function initiatePaymentVerification(params: {
  tenantId: string;
  invoiceId: string;
  providerCode: PaymentProviderCode;
  idempotencyKey: string;
}) {
  const prisma = getPrisma();

  // Idempotency deduplication
  const existing = await prisma.paymentVerification.findUnique({
    where: { idempotencyKey: params.idempotencyKey }
  });
  if (existing) {
    if (
      existing.tenantId !== params.tenantId ||
      existing.invoiceId !== params.invoiceId ||
      existing.providerCode !== params.providerCode
    ) {
      throw new AppError(409, 'IDEMPOTENCY_KEY_CONFLICT', 'idempotencyKey already used for a different payment request.');
    }
    return {
      idempotentReplay: true,
      payment: {
        ...existing,
        expectedAmount: Number(existing.expectedAmount),
        verifiedAmount: existing.verifiedAmount !== null ? Number(existing.verifiedAmount) : null
      }
    };
  }

  const invoice = await prisma.billingInvoice.findFirst({
    where: { id: params.invoiceId, tenantId: params.tenantId },
    include: { tenant: true }
  });
  if (!invoice) {
    throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found for specified tenant.');
  }
  if (invoice.status === 'PAID' || Number(invoice.outstandingBalance) <= 0) {
    throw new AppError(409, 'INVOICE_ALREADY_PAID', 'Invoice has no remaining outstanding balance.');
  }
  if (['PENDING_APPROVAL', 'REJECTED'].includes(invoice.tenant.lifecycleStatus)) {
    throw new AppError(403, 'TENANT_NOT_APPROVED', 'Cannot initiate payment for an unapproved or rejected tenant.');
  }

  // Verify payment provider credentials exist in Phase 5 Managed Secrets Vault (ZERO hardcoded merchant secrets!)
  const merchantAccount = await resolveRuntimeSecretForInternalService(`PAYMENT_MERCHANT_ACCOUNT_${params.providerCode}`);
  const webhookSecret = await resolveRuntimeSecretForInternalService(`PAYMENT_WEBHOOK_SECRET_${params.providerCode}`);
  if (!merchantAccount || !webhookSecret) {
    throw new AppError(
      503,
      'PAYMENT_PROVIDER_NOT_CONFIGURED',
      `Payment provider '${params.providerCode}' merchant account or webhook signing secret is not configured in the Managed Secrets Vault.`
    );
  }

  const created = await prisma.paymentVerification.create({
    data: {
      paymentRef: generateBillingRef('PAY'),
      idempotencyKey: params.idempotencyKey,
      providerCode: params.providerCode,
      merchantAccountId: merchantAccount.value,
      tenantId: invoice.tenantId,
      invoiceId: invoice.id,
      expectedAmount: Number(invoice.outstandingBalance),
      expectedCurrency: invoice.currencyCode,
      webhookSignatureValid: false,
      settlementStage: 'INITIATED'
    }
  });

  return {
    idempotentReplay: false,
    payment: {
      ...created,
      expectedAmount: Number(created.expectedAmount)
    },
    notice:
      'Payment initiated in INITIATED stage. Subscription and tenant activation strictly require cryptographically verified backend provider webhook settlement.'
  };
}

export function computeProviderWebhookSignature(payload: Record<string, unknown>, secret: string): string {
  return crypto.createHmac('sha256', secret).update(canonicalJsonStringify(payload), 'utf8').digest('hex');
}

/**
 * STAGES 2 -> 3 -> 4: Cryptographic Backend Payment Provider Webhook Verification.
 * Independently verifies:
 *   1. Provider identity
 *   2. HMAC-SHA256 webhook signature (Managed Secrets Vault)
 *   3. Merchant account match
 *   4. Tenant ID match
 *   5. Invoice number match
 *   6. Exact currency match
 *   7. Exact expected amount match (blocks partial/forged tampering!)
 *   8. Unique providerTransactionRef (blocks receipt reuse across tenants!)
 *   9. Idempotency (safe deduplication of duplicate provider webhook delivery)
 * Any tampering fires a CRITICAL PAYMENT_TAMPERING SOC incident immediately!
 */
export async function processVerifiedProviderWebhook(params: {
  providerCode: PaymentProviderCode;
  signatureHeader: string;
  payload: {
    paymentRef: string;
    providerTransactionRef: string;
    merchantAccountId: string;
    tenantId: string;
    invoiceNumber: string;
    amount: number;
    currency: string;
    providerStatus: 'SUCCESS' | 'FAILED' | 'PENDING';
    paidAt?: string;
  };
  ipAddress: string;
  userAgent: string;
}) {
  const prisma = getPrisma();
  const providerCode = params.providerCode;
  const p = params.payload;

  const merchantSecret = await resolveRuntimeSecretForInternalService(`PAYMENT_MERCHANT_ACCOUNT_${providerCode}`);
  const webhookSecret = await resolveRuntimeSecretForInternalService(`PAYMENT_WEBHOOK_SECRET_${providerCode}`);
  if (!merchantSecret || !webhookSecret) {
    throw new AppError(
      503,
      'PAYMENT_PROVIDER_NOT_CONFIGURED',
      `Provider '${providerCode}' webhook verification is not configured in Managed Secrets Vault.`
    );
  }

  const flagTampering = async (reason: string, tenantId?: string | null, systemId?: string | null) => {
    await recordAndEvaluateSecurityIncident({
      systemId: systemId || null,
      tenantId: tenantId || null,
      protectedAccountRef: `payment:${p.paymentRef}`,
      eventType: 'PAYMENT_TAMPERING',
      requestedSeverity: 'CRITICAL',
      ipAddress: params.ipAddress,
      deviceSummary: params.userAgent.slice(0, 250),
      detectionReason: reason,
      metadata: {
        providerCode,
        paymentRef: p.paymentRef,
        providerTransactionRef: p.providerTransactionRef,
        claimedAmount: p.amount,
        claimedCurrency: p.currency,
        invoiceNumber: p.invoiceNumber
      }
    }).catch(() => { });
  };

  // CHECK 1 & 2: Cryptographic Webhook Signature Verification
  const expectedSig = computeProviderWebhookSignature(p as unknown as Record<string, unknown>, webhookSecret.value);
  if (!params.signatureHeader || !timingSafeEqualString(params.signatureHeader.trim(), expectedSig)) {
    await flagTampering(`Invalid cryptographic webhook signature received for provider '${providerCode}' (${p.paymentRef}).`);
    throw new AppError(401, 'PAYMENT_WEBHOOK_SIGNATURE_INVALID', 'Payment provider webhook signature verification failed.');
  }

  // CHECK 3: Merchant Account Verification
  if (p.merchantAccountId !== merchantSecret.value) {
    await flagTampering(`Merchant account mismatch on webhook for ${p.paymentRef} (claimed '${p.merchantAccountId}').`);
    throw new AppError(403, 'PAYMENT_MERCHANT_MISMATCH', 'Merchant account in webhook does not match configured GBS merchant account.');
  }

  // Lookup initiated payment record
  const payment = await prisma.paymentVerification.findUnique({
    where: { paymentRef: p.paymentRef },
    include: {
      invoice: { include: { subscription: true } },
      tenant: true
    }
  });
  if (!payment) {
    await flagTampering(`Webhook referenced unknown paymentRef '${p.paymentRef}'.`);
    throw new AppError(404, 'PAYMENT_REFERENCE_NOT_FOUND', 'Initiated payment reference not found.');
  }

  // CHECK 4: Provider Identity Match
  if (payment.providerCode !== providerCode) {
    await flagTampering(
      `Provider spoofing: payment '${p.paymentRef}' was initiated for '${payment.providerCode}' but webhook came from '${providerCode}'.`,
      payment.tenantId,
      payment.tenant.systemId
    );
    throw new AppError(403, 'PAYMENT_PROVIDER_MISMATCH', 'Webhook provider does not match initiated payment provider.');
  }

  // CHECK 9: Idempotent Replay of Already-Settled Same Transaction
  if (
    payment.settlementStage === 'SUBSCRIPTION_ACTIVATED' &&
    payment.providerTransactionRef === p.providerTransactionRef
  ) {
    return {
      idempotentReplay: true,
      stagesCompleted: ['INITIATED', 'PROVIDER_CONFIRMED', 'INVOICE_SETTLED', 'SUBSCRIPTION_ACTIVATED'],
      paymentRef: payment.paymentRef,
      invoiceNumber: payment.invoice.invoiceNumber,
      receiptNumber: payment.invoice.receiptNumber,
      tenantLifecycleStatus: payment.tenant.lifecycleStatus
    };
  }

  // CHECK 8: Unique Provider Transaction Reference (blocks cross-tenant / cross-invoice receipt reuse!)
  const existingTxRef = await prisma.paymentVerification.findUnique({
    where: { providerTransactionRef: p.providerTransactionRef }
  });
  if (existingTxRef && existingTxRef.id !== payment.id) {
    await flagTampering(
      `Duplicate providerTransactionRef '${p.providerTransactionRef}' replayed against payment '${p.paymentRef}' (already bound to '${existingTxRef.paymentRef}').`,
      payment.tenantId,
      payment.tenant.systemId
    );
    throw new AppError(409, 'PROVIDER_TRANSACTION_ALREADY_USED', 'Provider transaction reference has already been consumed by another invoice.');
  }

  // CHECK 5 & 6: Tenant & Invoice Identity Verification
  if (payment.tenantId !== p.tenantId || payment.invoice.invoiceNumber !== p.invoiceNumber) {
    await flagTampering(
      `Tenant/invoice mismatch on webhook for '${p.paymentRef}' (expected tenant=${payment.tenantId}, inv=${payment.invoice.invoiceNumber}).`,
      payment.tenantId,
      payment.tenant.systemId
    );
    throw new AppError(403, 'PAYMENT_TENANT_OR_INVOICE_MISMATCH', 'Webhook tenantId or invoiceNumber does not match initiated payment.');
  }

  // Provider reported FAILED or PENDING
  if (p.providerStatus !== 'SUCCESS') {
    await prisma.paymentVerification.update({
      where: { id: payment.id },
      data: {
        webhookSignatureValid: true,
        settlementStage: p.providerStatus === 'FAILED' ? 'REJECTED' : 'INITIATED',
        rejectionReason: p.providerStatus === 'FAILED' ? 'Provider reported FAILED transaction.' : null,
        providerPayloadJson: p as unknown as Prisma.InputJsonValue
      }
    });
    return {
      idempotentReplay: false,
      stagesCompleted: ['INITIATED'],
      paymentRef: payment.paymentRef,
      settlementStage: p.providerStatus === 'FAILED' ? 'REJECTED' : 'INITIATED',
      tenantLifecycleStatus: payment.tenant.lifecycleStatus
    };
  }

  // CHECK 7: Strict Currency & Exact Amount Match
  const expectedAmount = round2(Number(payment.expectedAmount));
  const receivedAmount = round2(p.amount);
  const receivedCurrency = p.currency.trim().toUpperCase();

  if (receivedCurrency !== payment.expectedCurrency) {
    await prisma.paymentVerification.update({
      where: { id: payment.id },
      data: {
        webhookSignatureValid: true,
        settlementStage: 'REJECTED',
        rejectionReason: `Currency mismatch: expected ${payment.expectedCurrency}, received ${receivedCurrency}.`,
        providerPayloadJson: p as unknown as Prisma.InputJsonValue
      }
    });
    await flagTampering(
      `Currency spoofing detected on ${p.paymentRef}: expected ${payment.expectedCurrency}, received ${receivedCurrency}.`,
      payment.tenantId,
      payment.tenant.systemId
    );
    throw new AppError(409, 'PAYMENT_CURRENCY_MISMATCH', 'Verified payment currency does not match invoice currency.');
  }

  if (Math.abs(receivedAmount - expectedAmount) > 0.005) {
    await prisma.paymentVerification.update({
      where: { id: payment.id },
      data: {
        webhookSignatureValid: true,
        settlementStage: 'REJECTED',
        rejectionReason: `Amount mismatch: expected ${expectedAmount.toFixed(2)}, received ${receivedAmount.toFixed(2)}.`,
        providerPayloadJson: p as unknown as Prisma.InputJsonValue
      }
    });
    await flagTampering(
      `Payment amount manipulation detected on ${p.paymentRef}: expected ${expectedAmount.toFixed(2)} ${payment.expectedCurrency}, received ${receivedAmount.toFixed(2)}.`,
      payment.tenantId,
      payment.tenant.systemId
    );
    throw new AppError(409, 'PAYMENT_AMOUNT_MISMATCH', 'Verified payment amount does not match invoice outstanding balance.');
  }

  // Final Tenant Approval Gate: NEVER activate an unapproved or rejected tenant!
  if (['PENDING_APPROVAL', 'REJECTED'].includes(payment.tenant.lifecycleStatus)) {
    throw new AppError(403, 'TENANT_NOT_APPROVED_FOR_ACTIVATION', 'Cannot activate an unapproved or rejected tenant.');
  }

  // EXECUTE EXPLICIT STAGED PROGRESSION ATOMICALLY:
  // Stage 2 (PROVIDER_CONFIRMED) -> Stage 3 (INVOICE_SETTLED + Receipt) -> Stage 4 (SUBSCRIPTION_ACTIVATED + Tenant ACTIVE)
  const confirmedAt = p.paidAt ? new Date(p.paidAt) : new Date();
  const settledAt = new Date();
  const receiptNumber = generateBillingRef('RCPT');

  const result = await prisma.$transaction(async (tx) => {
    // Stage 2: Provider Confirmed
    await tx.paymentVerification.update({
      where: { id: payment.id },
      data: {
        providerTransactionRef: p.providerTransactionRef,
        verifiedAmount: receivedAmount,
        verifiedCurrency: receivedCurrency,
        webhookSignatureValid: true,
        settlementStage: 'PROVIDER_CONFIRMED',
        providerConfirmedAt: confirmedAt,
        providerPayloadJson: p as unknown as Prisma.InputJsonValue
      }
    });

    // Stage 3: Invoice Settled + Official Receipt Issued
    const updatedInvoice = await tx.billingInvoice.update({
      where: { id: payment.invoiceId },
      data: {
        amountPaid: round2(Number(payment.invoice.amountPaid) + receivedAmount),
        outstandingBalance: 0,
        status: 'PAID',
        receiptNumber,
        paidAt: settledAt
      }
    });

    await tx.paymentVerification.update({
      where: { id: payment.id },
      data: {
        settlementStage: 'INVOICE_SETTLED',
        settledAt
      }
    });

    // Stage 4: Subscription Activated & Approved Tenant Activated!
    const sub = payment.invoice.subscription;
    const isRenewal = sub.status === 'ACTIVE' || sub.status === 'GRACE_PERIOD' || sub.status === 'PAST_DUE' || sub.status === 'SUSPENDED';
    const cycleDays = sub.billingCycle === 'ANNUAL' ? 365 : 30;
    const nextStart = isRenewal && sub.currentPeriodEnd > settledAt ? sub.currentPeriodEnd : settledAt;
    const nextEnd = new Date(nextStart.getTime() + cycleDays * 24 * 60 * 60 * 1000);
    const nextGraceEnd = new Date(nextEnd.getTime() + sub.gracePeriodDays * 24 * 60 * 60 * 1000);

    const updatedSub = await tx.tenantSubscription.update({
      where: { id: sub.id },
      data: {
        status: 'ACTIVE',
        ...(isRenewal ? { currentPeriodStart: nextStart, currentPeriodEnd: nextEnd, graceEndsAt: nextGraceEnd } : {})
      }
    });

    const updatedTenant = await tx.globalTenant.update({
      where: { id: payment.tenantId },
      data: {
        lifecycleStatus: 'ACTIVE',
        activatedAt: payment.tenant.activatedAt || settledAt
      }
    });

    const finalPayment = await tx.paymentVerification.update({
      where: { id: payment.id },
      data: {
        settlementStage: 'SUBSCRIPTION_ACTIVATED',
        activatedAt: settledAt
      }
    });

    return { updatedInvoice, updatedSub, updatedTenant, finalPayment };
  });

  return {
    idempotentReplay: false,
    stagesCompleted: ['INITIATED', 'PROVIDER_CONFIRMED', 'INVOICE_SETTLED', 'SUBSCRIPTION_ACTIVATED'],
    paymentRef: result.finalPayment.paymentRef,
    providerTransactionRef: result.finalPayment.providerTransactionRef,
    invoiceNumber: result.updatedInvoice.invoiceNumber,
    receiptNumber: result.updatedInvoice.receiptNumber,
    verifiedAmount: Number(result.finalPayment.verifiedAmount),
    verifiedCurrency: result.finalPayment.verifiedCurrency,
    subscriptionRef: result.updatedSub.subscriptionRef,
    subscriptionStatus: result.updatedSub.status,
    tenantUid: result.updatedTenant.tenantUid,
    tenantLifecycleStatus: result.updatedTenant.lifecycleStatus
  };
}

/**
 * Evaluates subscription expiration into GRACE_PERIOD (sending renewal notice) and PAST_DUE/SUSPENDED after graceEndsAt.
 */
export async function evaluateSubscriptionLifecycles(asOfIso?: string) {
  const prisma = getPrisma();
  const now = asOfIso ? new Date(asOfIso) : new Date();

  const enteringGrace = await prisma.tenantSubscription.findMany({
    where: {
      status: 'ACTIVE',
      currentPeriodEnd: { lt: now },
      graceEndsAt: { gte: now }
    }
  });

  const expiringAfterGrace = await prisma.tenantSubscription.findMany({
    where: {
      status: { in: ['ACTIVE', 'GRACE_PERIOD'] },
      graceEndsAt: { lt: now }
    }
  });

  await prisma.$transaction(async (tx) => {
    for (const s of enteringGrace) {
      await tx.tenantSubscription.update({
        where: { id: s.id },
        data: { status: 'GRACE_PERIOD', renewalNoticeSentAt: s.renewalNoticeSentAt || now }
      });
    }
    for (const s of expiringAfterGrace) {
      await tx.tenantSubscription.update({
        where: { id: s.id },
        data: { status: 'SUSPENDED', renewalNoticeSentAt: s.renewalNoticeSentAt || now }
      });
      await tx.globalTenant.update({
        where: { id: s.tenantId },
        data: { lifecycleStatus: 'SUSPENDED' }
      });
      await tx.billingInvoice.updateMany({
        where: { subscriptionId: s.id, status: 'ISSUED', dueAt: { lt: now } },
        data: { status: 'OVERDUE' }
      });
    }
  });

  return {
    evaluatedAt: now.toISOString(),
    movedToGracePeriod: enteringGrace.length,
    suspendedAfterGrace: expiringAfterGrace.length
  };
}

export async function getFinancialReconciliationSummary() {
  const prisma = getPrisma();
  const [invoices, payments, subs] = await Promise.all([
    prisma.billingInvoice.findMany({
      include: { tenant: { include: { system: { select: { systemCode: true } } } } }
    }),
    prisma.paymentVerification.groupBy({
      by: ['settlementStage'],
      _count: { _all: true }
    }),
    prisma.tenantSubscription.groupBy({
      by: ['status'],
      _count: { _all: true }
    })
  ]);

  const byCurrency: Record<string, { billed: number; collected: number; outstanding: number }> = {};
  const bySystem: Record<string, { billed: number; collected: number; outstanding: number }> = {};

  for (const inv of invoices) {
    const cur = inv.currencyCode;
    const sys = inv.tenant.system.systemCode;
    if (!byCurrency[cur]) byCurrency[cur] = { billed: 0, collected: 0, outstanding: 0 };
    if (!bySystem[sys]) bySystem[sys] = { billed: 0, collected: 0, outstanding: 0 };
    const tot = Number(inv.totalAmount);
    const paid = Number(inv.amountPaid);
    const out = Number(inv.outstandingBalance);
    byCurrency[cur].billed = round2(byCurrency[cur].billed + tot);
    byCurrency[cur].collected = round2(byCurrency[cur].collected + paid);
    byCurrency[cur].outstanding = round2(byCurrency[cur].outstanding + out);
    bySystem[sys].billed = round2(bySystem[sys].billed + tot);
    bySystem[sys].collected = round2(bySystem[sys].collected + paid);
    bySystem[sys].outstanding = round2(bySystem[sys].outstanding + out);
  }

  const paymentsByStage: Record<string, number> = {};
  for (const p of payments) paymentsByStage[p.settlementStage] = p._count._all;

  const subscriptionsByStatus: Record<string, number> = {};
  for (const s of subs) subscriptionsByStatus[s.status] = s._count._all;

  return {
    totalInvoices: invoices.length,
    byCurrency,
    bySystem,
    paymentsByStage,
    subscriptionsByStatus
  };
}

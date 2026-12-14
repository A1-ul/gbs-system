import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { getPrisma } from '../../core/database/prisma';
import { generateOpaqueToken } from '../../core/crypto/tokens';
import { AppError } from '../../core/errors/AppError';
import type { AuthenticatedSystemContext } from '../../middleware/authenticateSystem';
import type {
  OnboardingApplyInput,
  OnboardingResubmitInput,
  OnboardingReviewInput
} from './tenants.schemas';

export const TENANT_LIFECYCLE_INDICATORS: Record<
  string,
  { badge: string; color: string; icon: string; operationalAccessAllowed: boolean }
> = {
  PENDING_APPROVAL: { badge: 'PENDING', color: 'amber', icon: 'clock', operationalAccessAllowed: false },
  APPROVED_AWAITING_PAYMENT: { badge: 'AWAITING_PAYMENT', color: 'amber', icon: 'credit-card', operationalAccessAllowed: false },
  ACTIVE: { badge: 'ACTIVE', color: 'green', icon: 'check-circle', operationalAccessAllowed: true },
  LOCKED: { badge: 'LOCKED', color: 'red', icon: 'padlock-closed', operationalAccessAllowed: false },
  SUSPENDED: { badge: 'SUSPENDED', color: 'orange', icon: 'pause-circle', operationalAccessAllowed: false },
  EXPIRED: { badge: 'EXPIRED', color: 'gray', icon: 'calendar-x', operationalAccessAllowed: false },
  REJECTED: { badge: 'REJECTED', color: 'red', icon: 'x-circle', operationalAccessAllowed: false },
  DELETION_PENDING: { badge: 'DELETION_PENDING', color: 'red', icon: 'trash', operationalAccessAllowed: false },
  ARCHIVED: { badge: 'ARCHIVED', color: 'gray', icon: 'archive', operationalAccessAllowed: false }
};

export function hashApplicantToken(rawToken: string): string {
  return crypto.createHash('sha256').update(`gbs_applicant:${rawToken.trim()}`, 'utf8').digest('hex');
}

export function canTenantAccessOperationalFunctions(lifecycleStatus: string): boolean {
  return lifecycleStatus === 'ACTIVE';
}

function generateTenantUid(systemCode: string): string {
  const shortSys = systemCode.replace(/^GBS_/, '').slice(0, 8).toUpperCase();
  return `TEN-${shortSys}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

function generateApplicationRef(): string {
  const year = new Date().getUTCFullYear();
  return `APP-${year}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function validateLocationConsent(
  consentGranted: boolean,
  latitude: number | null | undefined,
  longitude: number | null | undefined
): { locationSource: 'EXPLICIT_GEOLOCATION' | 'MANUAL_ADDRESS'; lat: number | null; lng: number | null } {
  const hasLat = latitude !== undefined && latitude !== null;
  const hasLng = longitude !== undefined && longitude !== null;

  if (hasLat !== hasLng) {
    throw new AppError(400, 'INCOMPLETE_COORDINATES', 'Both latitude and longitude must be provided together.');
  }

  if (hasLat && hasLng) {
    if (!consentGranted) {
      throw new AppError(
        400,
        'LOCATION_CONSENT_REQUIRED',
        'Geographic coordinates require explicit locationConsentGranted=true. Use manual address registration if permission is declined.'
      );
    }
    return { locationSource: 'EXPLICIT_GEOLOCATION', lat: latitude!, lng: longitude! };
  }

  return { locationSource: 'MANUAL_ADDRESS', lat: null, lng: null };
}

/**
 * Public catalog of VERIFIED GBS products accepting tenant onboarding applications.
 * Never exposes internal endpoints, credentials, or unverified products.
 */
export async function getUniversalOnboardingCatalog() {
  const prisma = getPrisma();
  const systems = await prisma.registeredSystem.findMany({
    where: { verificationStatus: 'VERIFIED' },
    orderBy: { displayName: 'asc' },
    select: {
      systemCode: true,
      displayName: true,
      productCategory: true,
      apiVersion: true
    }
  });
  return { products: systems };
}

/**
 * Universal Onboarding Gateway across ALL verified GBS products.
 * Enforces strict PENDING_APPROVAL initial state, explicit location consent, and duplicate conflict protection.
 */
export async function submitUniversalOnboardingApplication(
  input: OnboardingApplyInput,
  requestMeta?: { ip?: string; userAgent?: string }
) {
  const prisma = getPrisma();
  const systemCode = input.systemCode.trim().toUpperCase();
  const tenantCode = input.tenantCode.trim().toUpperCase();
  const countryCode = input.countryCode.trim().toUpperCase();
  const currencyCode = input.currencyCode.trim().toUpperCase();
  const adminEmail = input.adminEmail.trim().toLowerCase();

  // 1. Target GBS system MUST be registered AND VERIFIED
  const system = await prisma.registeredSystem.findUnique({ where: { systemCode } });
  if (!system) {
    throw new AppError(404, 'SYSTEM_NOT_FOUND', `GBS product '${systemCode}' is not registered.`);
  }
  if (system.verificationStatus !== 'VERIFIED') {
    throw new AppError(
      403,
      'SYSTEM_NOT_ACCEPTING_ONBOARDING',
      `GBS product '${systemCode}' is '${system.verificationStatus}' and cannot accept tenant onboarding.`
    );
  }

  // 2. Explicit location consent enforcement (zero covert geolocation)
  const loc = validateLocationConsent(input.locationConsentGranted, input.latitude, input.longitude);

  // 3. Duplicate / conflict checks scoped to the product
  const codeConflict = await prisma.globalTenant.findUnique({
    where: { systemId_tenantCode: { systemId: system.id, tenantCode } }
  });
  if (codeConflict) {
    throw new AppError(409, 'TENANT_CODE_ALREADY_EXISTS', `Tenant code '${tenantCode}' is already registered under ${systemCode}.`);
  }

  if (input.externalTenantId) {
    const extConflict = await prisma.globalTenant.findUnique({
      where: { systemId_externalTenantId: { systemId: system.id, externalTenantId: input.externalTenantId } }
    });
    if (extConflict) {
      throw new AppError(409, 'EXTERNAL_TENANT_ALREADY_REGISTERED', 'This externalTenantId is already registered.');
    }
  }

  const orgNameConflict = await prisma.globalTenant.findFirst({
    where: {
      systemId: system.id,
      countryCode,
      officialName: { equals: input.officialName.trim(), mode: 'insensitive' },
      lifecycleStatus: { notIn: ['REJECTED', 'ARCHIVED'] }
    }
  });
  if (orgNameConflict) {
    throw new AppError(
      409,
      'DUPLICATE_ORGANIZATION_APPLICATION',
      `An active or pending registration already exists for '${input.officialName.trim()}' in ${countryCode} under ${systemCode}.`
    );
  }

  const adminEmailConflict = await prisma.globalTenant.findFirst({
    where: {
      systemId: system.id,
      adminEmail,
      lifecycleStatus: { notIn: ['REJECTED', 'ARCHIVED'] }
    }
  });
  if (adminEmailConflict) {
    throw new AppError(
      409,
      'ADMIN_EMAIL_ALREADY_ASSOCIATED',
      `Administrator email '${adminEmail}' is already linked to an active or pending tenant under ${systemCode}.`
    );
  }

  const rawApplicantToken = generateOpaqueToken(32);
  const applicantTokenHash = hashApplicantToken(rawApplicantToken);
  const tenantUid = generateTenantUid(system.systemCode);
  const applicationRef = generateApplicationRef();

  const submittedOrgPayload = {
    systemCode: system.systemCode,
    tenantCode,
    officialName: input.officialName.trim(),
    organizationType: input.organizationType.trim().toUpperCase(),
    registrationNumber: input.registrationNumber?.trim() || null,
    countryCode,
    region: input.region.trim(),
    city: input.city.trim(),
    registeredAddress: input.registeredAddress.trim(),
    currencyCode,
    languageCode: input.languageCode.trim().toLowerCase(),
    adminName: input.adminName.trim(),
    adminEmail,
    adminPhone: input.adminPhone.trim(),
    adminTitle: input.adminTitle?.trim() || null,
    estimatedUserCount: input.estimatedUserCount ?? null,
    productMetadata: input.productMetadata ?? {}
  };

  const result = await prisma.$transaction(async (tx) => {
    // STRICT INVARIANT: Always created in PENDING_APPROVAL — no unapproved tenant may access operational functions!
    const tenant = await tx.globalTenant.create({
      data: {
        tenantUid,
        systemId: system.id,
        externalTenantId: input.externalTenantId || null,
        tenantCode,
        officialName: input.officialName.trim(),
        organizationType: input.organizationType.trim().toUpperCase(),
        registrationNumber: input.registrationNumber?.trim() || null,
        countryCode,
        region: input.region.trim(),
        city: input.city.trim(),
        registeredAddress: input.registeredAddress.trim(),
        latitude: loc.lat,
        longitude: loc.lng,
        locationSource: loc.locationSource,
        locationConsentGranted: input.locationConsentGranted,
        currencyCode,
        languageCode: input.languageCode.trim().toLowerCase(),
        lifecycleStatus: 'PENDING_APPROVAL',
        adminName: input.adminName.trim(),
        adminEmail,
        adminPhone: input.adminPhone.trim(),
        adminTitle: input.adminTitle?.trim() || null,
        activeUserCount: 0,
        productMetadataJson: (input.productMetadata ?? {}) as Prisma.InputJsonValue
      }
    });

    const application = await tx.tenantOnboardingApplication.create({
      data: {
        applicationRef,
        tenantId: tenant.id,
        systemId: system.id,
        applicantTokenHash,
        submissionVersion: 1,
        submittedOrgPayload: submittedOrgPayload as Prisma.InputJsonValue,
        documentRefsJson: input.documentRefs as unknown as Prisma.InputJsonValue,
        locationConsentGranted: input.locationConsentGranted,
        locationSource: loc.locationSource,
        status: 'PENDING_APPROVAL',
        correctionFields: [],
        reviewHistoryJson: [
          {
            event: 'SUBMITTED',
            version: 1,
            at: new Date().toISOString(),
            locationSource: loc.locationSource
          }
        ] as Prisma.InputJsonValue
      }
    });

    await tx.authSecurityEvent.create({
      data: {
        eventType: 'TENANT_ONBOARDING_SUBMITTED',
        severity: 'LOW',
        attemptedEmail: adminEmail,
        ipAddress: requestMeta?.ip || 'unknown',
        userAgent: requestMeta?.userAgent || 'unknown',
        detailsJson: {
          applicationRef,
          tenantUid,
          systemCode: system.systemCode,
          officialName: tenant.officialName
        } as Prisma.InputJsonValue
      }
    });

    return { tenant, application };
  });

  return {
    applicationId: result.application.id,
    applicationRef: result.application.applicationRef,
    tenantId: result.tenant.id,
    tenantUid: result.tenant.tenantUid,
    systemCode: system.systemCode,
    status: result.application.status,
    lifecycleStatus: result.tenant.lifecycleStatus,
    operationalAccessAllowed: false,
    locationSource: result.tenant.locationSource,
    applicantStatusToken: rawApplicantToken,
    notice:
      'Application received and placed in PENDING_APPROVAL. Save applicantStatusToken securely to check status or submit requested corrections. Operational access remains blocked until Developer approval, verified payment, and license issuance.'
  };
}

/**
 * Applicant-facing secure status inquiry using applicationRef + X-Applicant-Token.
 */
export async function getApplicantOnboardingStatus(applicationRef: string, rawApplicantToken: string) {
  if (!rawApplicantToken || rawApplicantToken.trim().length < 16) {
    throw new AppError(401, 'APPLICANT_TOKEN_REQUIRED', 'A valid X-Applicant-Token header is required.');
  }
  const prisma = getPrisma();
  const tokenHash = hashApplicantToken(rawApplicantToken);
  const app = await prisma.tenantOnboardingApplication.findFirst({
    where: {
      applicationRef: applicationRef.trim().toUpperCase(),
      applicantTokenHash: tokenHash
    },
    include: {
      tenant: true,
      system: { select: { systemCode: true, displayName: true, productCategory: true } }
    }
  });
  if (!app) {
    throw new AppError(401, 'INVALID_APPLICANT_TOKEN', 'Application reference or applicant status token is invalid.');
  }

  let nextStep = 'AWAITING_DEVELOPER_REVIEW';
  if (app.status === 'CORRECTIONS_REQUESTED') nextStep = 'CORRECTIONS_REQUIRED';
  else if (app.status === 'REJECTED') nextStep = 'APPLICATION_REJECTED';
  else if (app.tenant.lifecycleStatus === 'APPROVED_AWAITING_PAYMENT') nextStep = 'READY_FOR_OFFICIAL_PRICING_AND_PAYMENT';
  else if (app.tenant.lifecycleStatus === 'ACTIVE') nextStep = 'OPERATIONAL_ACTIVE';

  return {
    applicationRef: app.applicationRef,
    submissionVersion: app.submissionVersion,
    status: app.status,
    lifecycleStatus: app.tenant.lifecycleStatus,
    statusIndicator: TENANT_LIFECYCLE_INDICATORS[app.tenant.lifecycleStatus],
    operationalAccessAllowed: canTenantAccessOperationalFunctions(app.tenant.lifecycleStatus),
    system: app.system,
    tenantUid: app.tenant.tenantUid,
    officialName: app.tenant.officialName,
    correctionFields: app.correctionFields,
    reviewNotes: app.reviewNotes,
    decidedAt: app.decidedAt,
    nextStep
  };
}

/**
 * Applicant resubmits updated details/documents after a Developer REQUEST_CORRECTIONS decision.
 */
export async function resubmitOnboardingCorrections(
  applicationRef: string,
  rawApplicantToken: string,
  patch: OnboardingResubmitInput
) {
  if (!rawApplicantToken || rawApplicantToken.trim().length < 16) {
    throw new AppError(401, 'APPLICANT_TOKEN_REQUIRED', 'A valid X-Applicant-Token header is required.');
  }
  const prisma = getPrisma();
  const tokenHash = hashApplicantToken(rawApplicantToken);
  const app = await prisma.tenantOnboardingApplication.findFirst({
    where: {
      applicationRef: applicationRef.trim().toUpperCase(),
      applicantTokenHash: tokenHash
    },
    include: { tenant: true }
  });
  if (!app) {
    throw new AppError(401, 'INVALID_APPLICANT_TOKEN', 'Application reference or applicant status token is invalid.');
  }
  if (app.status !== 'CORRECTIONS_REQUESTED') {
    throw new AppError(
      409,
      'CORRECTIONS_NOT_REQUESTED',
      `Application status is '${app.status}'. Resubmission is only permitted when CORRECTIONS_REQUESTED.`
    );
  }

  const nextConsent = patch.locationConsentGranted ?? app.tenant.locationConsentGranted;
  const nextLat = patch.latitude === undefined ? (app.tenant.latitude ? Number(app.tenant.latitude) : null) : patch.latitude;
  const nextLng = patch.longitude === undefined ? (app.tenant.longitude ? Number(app.tenant.longitude) : null) : patch.longitude;
  const loc = validateLocationConsent(nextConsent, nextLat, nextLng);

  const nextVersion = app.submissionVersion + 1;
  const existingHistory = Array.isArray(app.reviewHistoryJson) ? (app.reviewHistoryJson as unknown[]) : [];
  const nextHistory = [
    ...existingHistory,
    {
      event: 'CORRECTIONS_RESUBMITTED',
      version: nextVersion,
      applicantNote: patch.applicantNote,
      at: new Date().toISOString()
    }
  ];

  const updated = await prisma.$transaction(async (tx) => {
    const tenant = await tx.globalTenant.update({
      where: { id: app.tenantId },
      data: {
        ...(patch.officialName ? { officialName: patch.officialName.trim() } : {}),
        ...(patch.organizationType ? { organizationType: patch.organizationType.trim().toUpperCase() } : {}),
        ...(patch.registrationNumber !== undefined ? { registrationNumber: patch.registrationNumber.trim() } : {}),
        ...(patch.region ? { region: patch.region.trim() } : {}),
        ...(patch.city ? { city: patch.city.trim() } : {}),
        ...(patch.registeredAddress ? { registeredAddress: patch.registeredAddress.trim() } : {}),
        ...(patch.adminName ? { adminName: patch.adminName.trim() } : {}),
        ...(patch.adminEmail ? { adminEmail: patch.adminEmail.trim().toLowerCase() } : {}),
        ...(patch.adminPhone ? { adminPhone: patch.adminPhone.trim() } : {}),
        ...(patch.adminTitle !== undefined ? { adminTitle: patch.adminTitle.trim() } : {}),
        ...(patch.productMetadata ? { productMetadataJson: patch.productMetadata as Prisma.InputJsonValue } : {}),
        locationConsentGranted: nextConsent,
        latitude: loc.lat,
        longitude: loc.lng,
        locationSource: loc.locationSource,
        lifecycleStatus: 'PENDING_APPROVAL'
      }
    });

    const application = await tx.tenantOnboardingApplication.update({
      where: { id: app.id },
      data: {
        submissionVersion: nextVersion,
        status: 'PENDING_APPROVAL',
        correctionFields: [],
        ...(patch.documentRefs ? { documentRefsJson: patch.documentRefs as unknown as Prisma.InputJsonValue } : {}),
        locationConsentGranted: nextConsent,
        locationSource: loc.locationSource,
        reviewHistoryJson: nextHistory as Prisma.InputJsonValue
      }
    });

    return { tenant, application };
  });

  return {
    applicationRef: updated.application.applicationRef,
    submissionVersion: updated.application.submissionVersion,
    previousState: 'CORRECTIONS_REQUESTED',
    newState: updated.application.status,
    lifecycleStatus: updated.tenant.lifecycleStatus,
    operationalAccessAllowed: false
  };
}

/**
 * Developer Review Queue listing (redacts applicantTokenHash strictly).
 */
export async function listOnboardingApplications(filter: {
  status?: string;
  systemCode?: string;
  q?: string;
}) {
  const prisma = getPrisma();
  const where: Prisma.TenantOnboardingApplicationWhereInput = {};
  if (filter.status) where.status = filter.status;
  if (filter.systemCode) {
    where.system = { systemCode: filter.systemCode.trim().toUpperCase() };
  }
  if (filter.q) {
    where.OR = [
      { applicationRef: { contains: filter.q, mode: 'insensitive' } },
      { tenant: { officialName: { contains: filter.q, mode: 'insensitive' } } },
      { tenant: { tenantCode: { contains: filter.q, mode: 'insensitive' } } },
      { tenant: { adminEmail: { contains: filter.q, mode: 'insensitive' } } }
    ];
  }

  const rows = await prisma.tenantOnboardingApplication.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      applicationRef: true,
      submissionVersion: true,
      status: true,
      correctionFields: true,
      locationConsentGranted: true,
      locationSource: true,
      documentRefsJson: true,
      submittedOrgPayload: true,
      reviewerId: true,
      reviewNotes: true,
      reviewHistoryJson: true,
      decidedAt: true,
      createdAt: true,
      updatedAt: true,
      system: { select: { id: true, systemCode: true, displayName: true, productCategory: true } },
      tenant: {
        select: {
          id: true,
          tenantUid: true,
          tenantCode: true,
          officialName: true,
          organizationType: true,
          countryCode: true,
          region: true,
          city: true,
          lifecycleStatus: true,
          adminName: true,
          adminEmail: true,
          adminPhone: true
        }
      }
    }
  });

  return { applications: rows, total: rows.length };
}

/**
 * Developer Review Decision: APPROVE, REJECT, or REQUEST_CORRECTIONS.
 * APPROVE transitions tenant strictly to APPROVED_AWAITING_PAYMENT (never bypasses payment & license issuance).
 */
export async function reviewOnboardingApplication(params: {
  applicationId: string;
  reviewerId: string;
  input: OnboardingReviewInput;
}) {
  const prisma = getPrisma();
  const app = await prisma.tenantOnboardingApplication.findUnique({
    where: { id: params.applicationId },
    include: {
      tenant: true,
      system: { select: { systemCode: true, displayName: true } }
    }
  });
  if (!app) {
    throw new AppError(404, 'APPLICATION_NOT_FOUND', 'Onboarding application not found.');
  }

  if (app.status === 'APPROVED' || app.status === 'REJECTED') {
    throw new AppError(
      409,
      'APPLICATION_ALREADY_DECIDED',
      `Onboarding application has already been finalized with status '${app.status}'.`
    );
  }

  const { decision, reviewNotes, correctionFields } = params.input;

  if (decision === 'REQUEST_CORRECTIONS') {
    if (app.status !== 'PENDING_APPROVAL') {
      throw new AppError(409, 'INVALID_REVIEW_TRANSITION', 'Corrections can only be requested while application is PENDING_APPROVAL.');
    }
    if (!correctionFields || correctionFields.length === 0) {
      throw new AppError(400, 'CORRECTION_FIELDS_REQUIRED', 'Specify at least one field in correctionFields when requesting corrections.');
    }
  }

  if (decision === 'APPROVE' && app.status !== 'PENDING_APPROVAL') {
    throw new AppError(
      409,
      'CORRECTIONS_STILL_OUTSTANDING',
      'Applicant must resubmit requested corrections before this application can be approved.'
    );
  }

  const now = new Date();
  const previousAppState = app.status;
  const previousTenantState = app.tenant.lifecycleStatus;

  const nextAppStatus =
    decision === 'APPROVE'
      ? 'APPROVED'
      : decision === 'REJECT'
        ? 'REJECTED'
        : 'CORRECTIONS_REQUESTED';

  const nextTenantStatus =
    decision === 'APPROVE'
      ? 'APPROVED_AWAITING_PAYMENT'
      : decision === 'REJECT'
        ? 'REJECTED'
        : 'PENDING_APPROVAL';

  const existingHistory = Array.isArray(app.reviewHistoryJson) ? (app.reviewHistoryJson as unknown[]) : [];
  const nextHistory = [
    ...existingHistory,
    {
      event: decision,
      reviewerId: params.reviewerId,
      reviewNotes,
      correctionFields: decision === 'REQUEST_CORRECTIONS' ? correctionFields : [],
      previousTenantState,
      newTenantState: nextTenantStatus,
      at: now.toISOString()
    }
  ];

  const updated = await prisma.$transaction(async (tx) => {
    const application = await tx.tenantOnboardingApplication.update({
      where: { id: app.id },
      data: {
        status: nextAppStatus,
        reviewerId: params.reviewerId,
        reviewNotes,
        correctionFields: decision === 'REQUEST_CORRECTIONS' ? correctionFields || [] : [],
        reviewHistoryJson: nextHistory as Prisma.InputJsonValue,
        decidedAt: decision === 'REQUEST_CORRECTIONS' ? null : now
      }
    });

    const tenant = await tx.globalTenant.update({
      where: { id: app.tenantId },
      data: {
        lifecycleStatus: nextTenantStatus,
        ...(decision === 'APPROVE' ? { approvedById: params.reviewerId, approvedAt: now } : {})
      }
    });

    return { application, tenant };
  });

  return {
    applicationId: updated.application.id,
    applicationRef: updated.application.applicationRef,
    targetSystem: app.system.systemCode,
    tenantId: updated.tenant.id,
    tenantUid: updated.tenant.tenantUid,
    requestedOperation: decision,
    previousApplicationState: previousAppState,
    newApplicationState: updated.application.status,
    previousTenantState,
    newTenantState: updated.tenant.lifecycleStatus,
    operationalAccessAllowed: canTenantAccessOperationalFunctions(updated.tenant.lifecycleStatus),
    statusIndicator: TENANT_LIFECYCLE_INDICATORS[updated.tenant.lifecycleStatus],
    decidedAt: updated.application.decidedAt
  };
}

/**
 * Global Tenant Directory with multi-product search, filters, pagination & live status counters.
 */
export async function listGlobalTenants(query: {
  q?: string;
  systemCode?: string;
  lifecycleStatus?: string;
  countryCode?: string;
  region?: string;
  page: number;
  limit: number;
}) {
  const prisma = getPrisma();
  const where: Prisma.GlobalTenantWhereInput = {};
  if (query.systemCode) {
    where.system = { systemCode: query.systemCode.trim().toUpperCase() };
  }
  if (query.lifecycleStatus) {
    where.lifecycleStatus = query.lifecycleStatus;
  }
  if (query.countryCode) {
    where.countryCode = query.countryCode.trim().toUpperCase();
  }
  if (query.region) {
    where.region = { contains: query.region.trim(), mode: 'insensitive' };
  }
  if (query.q) {
    where.OR = [
      { officialName: { contains: query.q, mode: 'insensitive' } },
      { tenantCode: { contains: query.q, mode: 'insensitive' } },
      { tenantUid: { contains: query.q, mode: 'insensitive' } },
      { adminEmail: { contains: query.q, mode: 'insensitive' } },
      { city: { contains: query.q, mode: 'insensitive' } }
    ];
  }

  const skip = (query.page - 1) * query.limit;
  const [total, rows, statusGroups] = await Promise.all([
    prisma.globalTenant.count({ where }),
    prisma.globalTenant.findMany({
      where,
      skip,
      take: query.limit,
      orderBy: { createdAt: 'desc' },
      include: {
        system: { select: { id: true, systemCode: true, displayName: true, productCategory: true } }
      }
    }),
    prisma.globalTenant.groupBy({
      by: ['lifecycleStatus'],
      where,
      _count: { _all: true }
    })
  ]);

  const summaryByStatus: Record<string, number> = {};
  for (const g of statusGroups) {
    summaryByStatus[g.lifecycleStatus] = g._count._all;
  }

  return {
    tenants: rows.map((t) => ({
      ...t,
      latitude: t.latitude !== null ? Number(t.latitude) : null,
      longitude: t.longitude !== null ? Number(t.longitude) : null,
      operationalAccessAllowed: canTenantAccessOperationalFunctions(t.lifecycleStatus),
      statusIndicator: TENANT_LIFECYCLE_INDICATORS[t.lifecycleStatus]
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit))
    },
    summaryByStatus
  };
}

/**
 * Full Tenant Detail Page View (redacts applicantTokenHash).
 */
export async function getGlobalTenantDetail(tenantId: string) {
  const prisma = getPrisma();
  const tenant = await prisma.globalTenant.findUnique({
    where: { id: tenantId },
    include: {
      system: {
        select: { id: true, systemCode: true, displayName: true, productCategory: true, verificationStatus: true }
      },
      onboardingApplications: {
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          applicationRef: true,
          submissionVersion: true,
          status: true,
          correctionFields: true,
          locationConsentGranted: true,
          locationSource: true,
          documentRefsJson: true,
          reviewerId: true,
          reviewNotes: true,
          reviewHistoryJson: true,
          decidedAt: true,
          createdAt: true
        }
      }
    }
  });
  if (!tenant) {
    throw new AppError(404, 'TENANT_NOT_FOUND', 'Tenant record not found.');
  }

  return {
    tenant: {
      ...tenant,
      latitude: tenant.latitude !== null ? Number(tenant.latitude) : null,
      longitude: tenant.longitude !== null ? Number(tenant.longitude) : null,
      operationalAccessAllowed: canTenantAccessOperationalFunctions(tenant.lifecycleStatus),
      statusIndicator: TENANT_LIFECYCLE_INDICATORS[tenant.lifecycleStatus]
    }
  };
}

/**
 * Signed Layer B -> Layer A Tenant Registration & Activation Entitlement Check.
 * Strictly isolated to authenticatedSystem.systemId so products can NEVER enumerate other products' tenants.
 * No unapproved tenant may ever receive canOperate=true.
 */
export async function checkTenantEntitlementForSystem(
  authenticatedSystem: AuthenticatedSystemContext,
  query: { tenantCode?: string; externalTenantId?: string; tenantUid?: string }
) {
  const prisma = getPrisma();
  const where: Prisma.GlobalTenantWhereInput = { systemId: authenticatedSystem.systemId };
  if (query.tenantUid) where.tenantUid = query.tenantUid.trim().toUpperCase();
  else if (query.tenantCode) where.tenantCode = query.tenantCode.trim().toUpperCase();
  else if (query.externalTenantId) where.externalTenantId = query.externalTenantId.trim();

  const tenant = await prisma.globalTenant.findFirst({ where });
  if (!tenant) {
    return {
      registered: false,
      canOperate: false,
      requiresOnboarding: true,
      lifecycleStatus: 'UNREGISTERED',
      reason: 'Tenant is not registered in the GBS Central Control Plane for this product.'
    };
  }

  const canOperate = canTenantAccessOperationalFunctions(tenant.lifecycleStatus);
  return {
    registered: true,
    canOperate,
    requiresOnboarding: false,
    tenantUid: tenant.tenantUid,
    tenantCode: tenant.tenantCode,
    officialName: tenant.officialName,
    lifecycleStatus: tenant.lifecycleStatus,
    statusIndicator: TENANT_LIFECYCLE_INDICATORS[tenant.lifecycleStatus],
    reason: canOperate
      ? 'Tenant is approved, licensed, and active.'
      : `Operational access blocked: persisted tenant status is '${tenant.lifecycleStatus}'.`
  };
}

/**
 * Signed Layer B -> Layer A Tenant Mapping Sync (binds local product externalTenantId & user count).
 * Strictly isolated to authenticatedSystem.systemId and blocks unapproved tenants.
 */
export async function syncExternalTenantMapping(
  authenticatedSystem: AuthenticatedSystemContext,
  input: { tenantUid: string; externalTenantId: string; activeUserCount?: number }
) {
  const prisma = getPrisma();
  const tenant = await prisma.globalTenant.findFirst({
    where: {
      systemId: authenticatedSystem.systemId,
      tenantUid: input.tenantUid.trim().toUpperCase()
    }
  });
  if (!tenant) {
    throw new AppError(404, 'TENANT_NOT_FOUND_IN_SYSTEM', 'Tenant not found under this verified GBS product.');
  }

  if (tenant.lifecycleStatus === 'PENDING_APPROVAL' || tenant.lifecycleStatus === 'REJECTED') {
    throw new AppError(
      403,
      'TENANT_NOT_APPROVED',
      `Cannot link operational externalTenantId while tenant status is '${tenant.lifecycleStatus}'.`
    );
  }

  const conflict = await prisma.globalTenant.findFirst({
    where: {
      systemId: authenticatedSystem.systemId,
      externalTenantId: input.externalTenantId.trim(),
      id: { not: tenant.id }
    }
  });
  if (conflict) {
    throw new AppError(409, 'EXTERNAL_TENANT_ALREADY_LINKED', 'externalTenantId is already linked to another tenant.');
  }

  const updated = await prisma.globalTenant.update({
    where: { id: tenant.id },
    data: {
      externalTenantId: input.externalTenantId.trim(),
      ...(input.activeUserCount !== undefined ? { activeUserCount: input.activeUserCount } : {})
    }
  });

  return {
    tenantUid: updated.tenantUid,
    externalTenantId: updated.externalTenantId,
    activeUserCount: updated.activeUserCount,
    lifecycleStatus: updated.lifecycleStatus
  };
}

import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { getPrisma } from '../../core/database/prisma';
import { AppError } from '../../core/errors/AppError';
import { assertSafeSystemEndpointUrl } from '../../core/security/ssrfGuard';
import { verifyAndConsumeApproval } from '../permissions/approvals.service';
import { getOrCreateActiveSigningKey } from '../commands/signingKeys.service';
import { recordAndEvaluateSecurityIncident } from '../soc/soc.service';
import { appendImmutableAuditEntry } from '../audit-monitoring/auditLedger.service';
import type { AuthenticatedSystemContext } from '../../middleware/authenticateSystem';
import {
  signGbsLicenseCertificate,
  verifySignedGbsLicense,
  type GbsLicenseCertificatePayload,
  type SignedGbsLicenseEnvelope
} from '../../../../sdk/dist/index';

const RESERVED_IMPERSONATION_TOKENS = [
  'gbscompany',
  'gbscentral',
  'gbsdevelopercontrol',
  'gbsheadquarters',
  'gbssuperadmin',
  'gbsglobalcontrolplane'
];

export function normalizeInstitutionName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function generateLicenseUid(): string {
  const yr = new Date().getUTCFullYear();
  return `LIC-${yr}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

function generateLicenseSerial(): string {
  const yr = new Date().getUTCFullYear();
  return `GBS-LIC-${yr}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function generateBrandingRef(): string {
  const yr = new Date().getUTCFullYear();
  return `BRD-${yr}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

/**
 * Issues a cryptographically Ed25519-signed license certificate bound to a verified ACTIVE tenant & ACTIVE subscription.
 * Offline-verifiable by Layer B GBS products via @gbs/central-control-sdk's verifySignedGbsLicense().
 */
export async function issueCryptographicLicense(params: {
  actorId: string;
  tenantId: string;
  subscriptionId: string;
  licenseType: 'STANDARD' | 'PREMIUM' | 'ENTERPRISE' | 'SOVEREIGN' | 'TRIAL';
  tierCode: string;
  permittedFeatures: string[];
  maxUsers?: number | null;
  maxStudents?: number | null;
  validDays?: number;
  graceDays: number;
}) {
  const prisma = getPrisma();
  const tenant = await prisma.globalTenant.findUnique({
    where: { id: params.tenantId },
    include: { system: { select: { id: true, systemCode: true, displayName: true } } }
  });
  if (!tenant) throw new AppError(404, 'TENANT_NOT_FOUND', 'Tenant not found.');

  if (tenant.lifecycleStatus !== 'ACTIVE') {
    throw new AppError(
      403,
      'TENANT_NOT_ACTIVE_FOR_LICENSING',
      `Tenant status is '${tenant.lifecycleStatus}'. Cryptographic licenses may only be issued to ACTIVE verified tenants.`
    );
  }

  const sub = await prisma.tenantSubscription.findFirst({
    where: { id: params.subscriptionId, tenantId: tenant.id }
  });
  if (!sub) {
    throw new AppError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription not found for this tenant.');
  }
  if (sub.status !== 'ACTIVE') {
    throw new AppError(
      403,
      'SUBSCRIPTION_NOT_ACTIVE',
      `Subscription status is '${sub.status}'. Verified active subscription is required before issuing a license.`
    );
  }

  // Pull latest Developer-approved branding if present (official org name + approved logo + mandatory GBS attribution)
  const approvedBranding = await prisma.tenantBrandingSubmission.findFirst({
    where: { tenantId: tenant.id, status: 'APPROVED' },
    orderBy: { decidedAt: 'desc' }
  });

  const officialOrgName = approvedBranding?.proposedInstitutionName || tenant.officialName;
  const approvedLogoUrl = approvedBranding?.proposedLogoUrl || null;
  const gbsAttribution = approvedBranding?.gbsAttributionText || 'Powered by GBS Company of Management System';

  const signingKey = await getOrCreateActiveSigningKey('LICENSE_SIGNING', params.actorId);
  const now = new Date();
  const expiresAt = params.validDays
    ? new Date(now.getTime() + params.validDays * 24 * 60 * 60 * 1000)
    : sub.currentPeriodEnd > now
      ? sub.currentPeriodEnd
      : new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const graceEndsAt = new Date(expiresAt.getTime() + params.graceDays * 24 * 60 * 60 * 1000);

  const licenseUid = generateLicenseUid();
  const licenseSerial = generateLicenseSerial();
  const cleanFeatures = Array.from(new Set(params.permittedFeatures.map((f) => f.trim().toUpperCase())));

  const certPayload: GbsLicenseCertificatePayload = {
    licenseId: licenseUid,
    licenseSerial,
    systemCode: tenant.system.systemCode,
    tenantId: tenant.id,
    tenantUid: tenant.tenantUid,
    tenantLegalName: officialOrgName,
    approvedLogoUrl,
    countryCode: tenant.countryCode,
    licenseType: params.licenseType,
    subscriptionRef: sub.subscriptionRef,
    gbsAttribution,
    tierCode: params.tierCode.trim().toUpperCase(),
    currency: sub.currencyCode,
    maxUsers: params.maxUsers ?? null,
    maxStudents: params.maxStudents ?? null,
    modulesEnabled: cleanFeatures,
    status: 'ACTIVE',
    issuedAt: now.toISOString(),
    validFrom: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    graceEndsAt: graceEndsAt.toISOString()
  };

  const signedEnvelope = signGbsLicenseCertificate(certPayload, signingKey.privateKeyPem, signingKey.keyId);

  const created = await prisma.tenantLicense.create({
    data: {
      licenseUid,
      licenseSerial,
      systemId: tenant.systemId,
      tenantId: tenant.id,
      subscriptionId: sub.id,
      officialOrgName,
      approvedLogoUrl,
      countryCode: tenant.countryCode,
      licenseType: params.licenseType,
      tierCode: certPayload.tierCode,
      permittedFeatures: cleanFeatures,
      maxUsers: certPayload.maxUsers,
      maxStudents: certPayload.maxStudents,
      subscriptionRef: sub.subscriptionRef,
      currencyCode: sub.currencyCode,
      status: 'ACTIVE',
      signingKeyId: signingKey.keyId,
      signedEnvelopeJson: signedEnvelope as unknown as Prisma.InputJsonValue,
      signatureEd25519: signedEnvelope.signatureBase64,
      issuedById: params.actorId,
      issuedAt: now,
      validFrom: now,
      expiresAt,
      graceEndsAt
    }
  });

  return {
    license: created,
    signedEnvelope,
    publicKeyPem: signingKey.publicKeyPem
  };
}

/**
 * Dual-Approved License Revocation (Phase 5 REVOKE_LICENSE approval required).
 * Immediately adds licenseUid to the system's Certificate Revocation List and suspends tenant access.
 */
export async function revokeCryptographicLicense(params: {
  licenseId: string;
  actorId: string;
  revocationReason: string;
  approvalRequestId: string;
}) {
  const prisma = getPrisma();
  const license = await prisma.tenantLicense.findUnique({ where: { id: params.licenseId } });
  if (!license) throw new AppError(404, 'LICENSE_NOT_FOUND', 'License certificate not found.');
  if (license.status === 'REVOKED') {
    throw new AppError(409, 'LICENSE_ALREADY_REVOKED', 'License has already been revoked.');
  }

  const consumed = await verifyAndConsumeApproval({
    approvalRequestId: params.approvalRequestId,
    expectedActionType: 'REVOKE_LICENSE',
    expectedTargetEntityId: license.id,
    expectedPayload: {
      licenseId: license.id,
      licenseUid: license.licenseUid,
      tenantId: license.tenantId,
      revocationReason: params.revocationReason
    },
    executorId: params.actorId
  });

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const lic = await tx.tenantLicense.update({
      where: { id: license.id },
      data: {
        status: 'REVOKED',
        revokedById: params.actorId,
        revokedAt: now,
        revocationReason: params.revocationReason,
        revocationApprovalId: consumed.approvalId
      }
    });

    await tx.globalTenant.update({
      where: { id: license.tenantId },
      data: { lifecycleStatus: 'SUSPENDED' }
    });

    return lic;
  });

  await appendImmutableAuditEntry({
    actorType: 'DEVELOPER',
    actorId: params.actorId,
    actorIdentity: params.actorId,
    systemId: license.systemId,
    tenantId: license.tenantId,
    operation: 'LICENSE_REVOKED',
    previousState: { licenseStatus: license.status },
    newState: { licenseStatus: 'REVOKED', tenantLifecycleStatus: 'SUSPENDED' },
    approvalId: consumed.approvalId,
    result: 'SUCCESS',
    securityContext: { licenseUid: license.licenseUid, reason: params.revocationReason }
  }).catch(() => { });

  return {
    license: updated,
    tenantLifecycleStatus: 'SUSPENDED',
    revocationApprovalId: consumed.approvalId
  };
}

/**
 * Signed Layer B -> Layer A Online License Verification.
 * Cryptographically verifies Ed25519 signature + DB authenticity + CRL status.
 * Any forged, modified, or cross-product-stolen license immediately triggers a CRITICAL LICENSE_TAMPERING SOC incident!
 */
export async function verifyPresentedLicenseForSystem(
  authenticatedSystem: AuthenticatedSystemContext,
  envelope: SignedGbsLicenseEnvelope,
  requestMeta: { ipAddress: string; userAgent: string }
) {
  const prisma = getPrisma();

  const reportTampering = async (reason: string, tenantId?: string | null) => {
    await recordAndEvaluateSecurityIncident({
      systemId: authenticatedSystem.systemId,
      tenantId: tenantId || null,
      protectedAccountRef: `license:${String(envelope?.payload?.licenseId || 'unknown')}`,
      eventType: 'LICENSE_TAMPERING',
      requestedSeverity: 'CRITICAL',
      ipAddress: requestMeta.ipAddress,
      deviceSummary: requestMeta.userAgent.slice(0, 250),
      detectionReason: reason,
      metadata: {
        reportingSystemCode: authenticatedSystem.systemCode,
        claimedKeyId: envelope?.keyId,
        claimedLicenseId: envelope?.payload?.licenseId,
        claimedTenantId: envelope?.payload?.tenantId
      }
    }).catch(() => { });
  };

  // 1. Lookup public signing key for keyId
  const keyRow = await prisma.controlPlaneSigningKey.findUnique({
    where: { keyId: envelope.keyId }
  });
  if (!keyRow || keyRow.purpose !== 'LICENSE_SIGNING' || keyRow.status === 'REVOKED') {
    await reportTampering(`Presented license references unknown or revoked signing key '${envelope.keyId}'.`);
    return {
      valid: false,
      tamperingDetected: true,
      code: 'LICENSE_KEY_INVALID_OR_REVOKED',
      message: 'License signing key is invalid or revoked.'
    };
  }

  // 2. Cryptographic offline-equivalent verification bound to authenticatedSystem.systemCode
  const cryptoCheck = verifySignedGbsLicense(envelope, {
    controlPlanePublicKeyPem: keyRow.publicKeyPem,
    expectedSystemCode: authenticatedSystem.systemCode,
    expectedTenantId: String(envelope.payload?.tenantId || '')
  });

  if (!cryptoCheck.valid) {
    if (
      cryptoCheck.code === 'LICENSE_SIGNATURE_INVALID' ||
      cryptoCheck.code === 'LICENSE_SYSTEM_MISMATCH' ||
      cryptoCheck.code === 'MALFORMED_LICENSE_ENVELOPE'
    ) {
      await reportTampering(
        `License tampering detected (${cryptoCheck.code}): ${cryptoCheck.message}`,
        typeof envelope.payload?.tenantId === 'string' ? envelope.payload.tenantId : null
      );
      return {
        valid: false,
        tamperingDetected: true,
        code: 'LICENSE_TAMPERING_DETECTED',
        message: cryptoCheck.message
      };
    }
    return {
      valid: false,
      tamperingDetected: false,
      code: cryptoCheck.code,
      message: cryptoCheck.message
    };
  }

  // 3. Cross-check against persisted Layer A license registry
  const dbLic = await prisma.tenantLicense.findUnique({
    where: { licenseUid: cryptoCheck.payload.licenseId },
    include: { tenant: { select: { lifecycleStatus: true } } }
  });
  if (!dbLic || dbLic.systemId !== authenticatedSystem.systemId || dbLic.tenantId !== cryptoCheck.payload.tenantId) {
    await reportTampering(
      `Signed license '${cryptoCheck.payload.licenseId}' does not match any authentic record for system '${authenticatedSystem.systemCode}'.`
    );
    return {
      valid: false,
      tamperingDetected: true,
      code: 'LICENSE_RECORD_MISMATCH',
      message: 'License record authenticity check failed.'
    };
  }

  if (dbLic.status === 'REVOKED') {
    return {
      valid: false,
      tamperingDetected: false,
      code: 'LICENSE_REVOKED',
      message: `License '${dbLic.licenseUid}' has been revoked (${dbLic.revocationReason || 'administrative revocation'}).`
    };
  }

  if (dbLic.status === 'SUSPENDED' || dbLic.tenant.lifecycleStatus !== 'ACTIVE') {
    return {
      valid: false,
      tamperingDetected: false,
      code: 'LICENSE_OR_TENANT_INACTIVE',
      message: `Tenant status is '${dbLic.tenant.lifecycleStatus}' and license status is '${dbLic.status}'.`
    };
  }

  return {
    valid: true,
    tamperingDetected: false,
    inGracePeriod: cryptoCheck.inGracePeriod,
    daysRemaining: cryptoCheck.daysRemaining,
    licenseUid: dbLic.licenseUid,
    licenseSerial: dbLic.licenseSerial,
    officialOrgName: dbLic.officialOrgName,
    approvedLogoUrl: dbLic.approvedLogoUrl,
    permittedFeatures: dbLic.permittedFeatures,
    expiresAt: dbLic.expiresAt.toISOString()
  };
}

export async function getLicenseRevocationListForSystem(authenticatedSystem: AuthenticatedSystemContext) {
  const prisma = getPrisma();
  const revoked = await prisma.tenantLicense.findMany({
    where: { systemId: authenticatedSystem.systemId, status: 'REVOKED' },
    orderBy: { revokedAt: 'desc' },
    select: {
      licenseUid: true,
      licenseSerial: true,
      tenantId: true,
      revokedAt: true
    }
  });
  return {
    systemCode: authenticatedSystem.systemCode,
    generatedAt: new Date().toISOString(),
    revokedLicenseIds: revoked.map((r) => r.licenseUid),
    entries: revoked
  };
}

/**
 * Tenant Branding Submission with Mandatory GBS Attribution Lock & Cross-Tenant Anti-Impersonation Guard.
 */
export async function submitTenantBrandingChange(params: {
  tenantId: string;
  proposedInstitutionName: string;
  proposedLogoUrl?: string | null;
  logoSha256?: string | null;
  brandColors: { primaryHex: string; secondaryHex: string; accentHex?: string };
  documentBranding: Record<string, unknown>;
  loginPageBranding: Record<string, unknown>;
  officialReportBranding: Record<string, unknown>;
  gbsAttributionText: string;
  gbsAttributionLocked: boolean;
  submittedBy: string;
  ipAddress: string;
  userAgent: string;
}) {
  const prisma = getPrisma();
  const tenant = await prisma.globalTenant.findUnique({ where: { id: params.tenantId } });
  if (!tenant) throw new AppError(404, 'TENANT_NOT_FOUND', 'Tenant not found.');

  // 1. Mandatory GBS Licensing Attribution Lock (never removable!)
  if (!params.gbsAttributionLocked || !/gbs/i.test(params.gbsAttributionText)) {
    throw new AppError(
      400,
      'GBS_ATTRIBUTION_REQUIRED',
      'Mandatory GBS licensing attribution must remain locked and explicitly preserve GBS attribution.'
    );
  }

  // 2. SSRF-Safe Logo URL Check
  let safeLogoUrl: string | null = null;
  if (params.proposedLogoUrl) {
    safeLogoUrl = assertSafeSystemEndpointUrl(params.proposedLogoUrl, 'proposedLogoUrl');
  }

  // 3. Anti-Impersonation Validation (Reserved GBS corporate names + other tenants' legal/approved names!)
  const normalizedProposed = normalizeInstitutionName(params.proposedInstitutionName);
  const normalizedOwnLegal = normalizeInstitutionName(tenant.officialName);

  const hitsReserved = RESERVED_IMPERSONATION_TOKENS.some(
    (tok) => normalizedProposed.includes(tok) && !normalizedOwnLegal.includes(tok)
  );
  if (hitsReserved) {
    await recordAndEvaluateSecurityIncident({
      systemId: tenant.systemId,
      tenantId: tenant.id,
      protectedAccountRef: params.submittedBy,
      eventType: 'PRIVILEGE_ESCALATION',
      requestedSeverity: 'HIGH',
      ipAddress: params.ipAddress,
      deviceSummary: params.userAgent.slice(0, 250),
      detectionReason: `Tenant '${tenant.tenantUid}' attempted reserved corporate impersonation branding '${params.proposedInstitutionName}'.`,
      metadata: { proposedInstitutionName: params.proposedInstitutionName }
    }).catch(() => { });
    throw new AppError(
      403,
      'RESERVED_BRAND_IMPERSONATION_BLOCKED',
      'Proposed institution branding conflicts with reserved GBS platform identity.'
    );
  }

  // Check collision against ALL OTHER tenants' official legal names
  const otherTenants = await prisma.globalTenant.findMany({
    where: { id: { not: tenant.id }, lifecycleStatus: { notIn: ['REJECTED', 'ARCHIVED'] } },
    select: { id: true, tenantUid: true, officialName: true }
  });
  const collidingTenant = otherTenants.find((o) => normalizeInstitutionName(o.officialName) === normalizedProposed);

  // Check collision against ALL OTHER tenants' approved branding submissions
  const collidingApprovedBrand = await prisma.tenantBrandingSubmission.findFirst({
    where: {
      tenantId: { not: tenant.id },
      normalizedOrgName: normalizedProposed,
      status: 'APPROVED'
    }
  });

  if (collidingTenant || collidingApprovedBrand) {
    await recordAndEvaluateSecurityIncident({
      systemId: tenant.systemId,
      tenantId: tenant.id,
      protectedAccountRef: params.submittedBy,
      eventType: 'CROSS_TENANT_ATTEMPT',
      requestedSeverity: 'CRITICAL',
      ipAddress: params.ipAddress,
      deviceSummary: params.userAgent.slice(0, 250),
      detectionReason: `Tenant '${tenant.tenantUid}' attempted to impersonate another registered organisation name '${params.proposedInstitutionName}'.`,
      metadata: {
        proposedInstitutionName: params.proposedInstitutionName,
        collidingTenantUid: collidingTenant?.tenantUid || null
      }
    }).catch(() => { });
    throw new AppError(
      409,
      'BRANDING_IMPERSONATION_BLOCKED',
      `Institution name '${params.proposedInstitutionName}' belongs to another registered organisation. Cross-tenant impersonation is strictly prohibited.`
    );
  }

  const created = await prisma.tenantBrandingSubmission.create({
    data: {
      submissionRef: generateBrandingRef(),
      tenantId: tenant.id,
      systemId: tenant.systemId,
      proposedInstitutionName: params.proposedInstitutionName.trim(),
      normalizedOrgName: normalizedProposed,
      proposedLogoUrl: safeLogoUrl,
      logoSha256: params.logoSha256 || null,
      brandColorsJson: params.brandColors as Prisma.InputJsonValue,
      documentBrandingJson: params.documentBranding as Prisma.InputJsonValue,
      loginPageBrandingJson: params.loginPageBranding as Prisma.InputJsonValue,
      officialReportBrandingJson: params.officialReportBranding as Prisma.InputJsonValue,
      gbsAttributionText: params.gbsAttributionText.trim(),
      gbsAttributionLocked: true,
      status: 'PENDING_REVIEW',
      submittedBy: params.submittedBy.trim()
    }
  });

  return { submission: created };
}

export async function reviewTenantBrandingSubmission(params: {
  submissionId: string;
  reviewerId: string;
  decision: 'APPROVE' | 'REJECT';
  reviewNotes: string;
}) {
  const prisma = getPrisma();
  const sub = await prisma.tenantBrandingSubmission.findUnique({ where: { id: params.submissionId } });
  if (!sub) throw new AppError(404, 'BRANDING_SUBMISSION_NOT_FOUND', 'Branding submission not found.');
  if (sub.status !== 'PENDING_REVIEW') {
    throw new AppError(409, 'BRANDING_ALREADY_DECIDED', `Branding submission is already '${sub.status}'.`);
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    if (params.decision === 'APPROVE') {
      await tx.tenantBrandingSubmission.updateMany({
        where: { tenantId: sub.tenantId, status: 'APPROVED' },
        data: { status: 'SUPERSEDED' }
      });
    }
    return tx.tenantBrandingSubmission.update({
      where: { id: sub.id },
      data: {
        status: params.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
        reviewerId: params.reviewerId,
        reviewNotes: params.reviewNotes,
        decidedAt: now
      }
    });
  });

  return { submission: updated };
}

export async function listLicenses(filter: { tenantId?: string; status?: string }) {
  const prisma = getPrisma();
  const licenses = await prisma.tenantLicense.findMany({
    where: {
      ...(filter.tenantId ? { tenantId: filter.tenantId } : {}),
      ...(filter.status ? { status: filter.status.toUpperCase() } : {})
    },
    orderBy: { issuedAt: 'desc' },
    include: {
      system: { select: { systemCode: true, displayName: true } },
      tenant: { select: { tenantUid: true, officialName: true, lifecycleStatus: true } }
    }
  });
  return { licenses };
}

export async function listBrandingSubmissions(filter: { tenantId?: string; status?: string }) {
  const prisma = getPrisma();
  const submissions = await prisma.tenantBrandingSubmission.findMany({
    where: {
      ...(filter.tenantId ? { tenantId: filter.tenantId } : {}),
      ...(filter.status ? { status: filter.status.toUpperCase() } : {})
    },
    orderBy: { createdAt: 'desc' },
    include: {
      tenant: { select: { tenantUid: true, officialName: true } }
    }
  });
  return { submissions };
}

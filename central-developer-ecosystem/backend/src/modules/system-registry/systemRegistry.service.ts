import crypto from 'crypto';
import { getPrisma } from '../../core/database/prisma';
import { encryptSecretAtRest } from '../../core/crypto/encryption';
import { generateOpaqueToken } from '../../core/crypto/tokens';
import { assertSafeSystemEndpointUrl } from '../../core/security/ssrfGuard';
import { AppError } from '../../core/errors/AppError';

export const ALLOWED_LIFECYCLE_COMMANDS = [
  'LOCK',
  'UNLOCK',
  'SUSPEND',
  'REACTIVATE',
  'RENEW',
  'CHANGE_LICENSE',
  'REVOKE_LICENSE',
  'APPROVE',
  'REJECT',
  'REQUEST_CORRECTIONS',
  'REQUEST_MAINTENANCE',
  'REVOKE_SESSION',
  'REVOKE_INTEGRATION_CREDENTIAL',
  'INITIATE_CONTROLLED_DELETION'
] as const;

export const DEFAULT_SYSTEM_SCOPES = [
  'handshake:ping',
  'health:report',
  'security:report',
  'audit:report',
  'tenant:sync',
  'license:verify'
];

function validateOptionalEd25519PublicKey(pem?: string | null): boolean {
  if (!pem) return true;
  try {
    const keyObj = crypto.createPublicKey(pem);
    return keyObj.asymmetricKeyType === 'ed25519';
  } catch {
    return false;
  }
}

export async function registerGbsSystem(input: {
  actorId: string;
  systemCode: string;
  displayName: string;
  productCategory: string;
  serviceIdentity: string;
  apiBaseUrl: string;
  apiVersion?: string;
  healthEndpoint: string;
  commandEndpoint: string;
  tenantMappingSchema: Record<string, unknown>;
  supportedCommands: string[];
  capabilities: {
    healthChecks: boolean;
    securityReporting: boolean;
    auditIntegration: boolean;
    licenseIntegration: boolean;
    pricingIntegration: boolean;
  };
  adapterPublicKeyPem?: string;
  allowLoopbackInDev?: boolean;
}) {
  const systemCode = input.systemCode.trim().toUpperCase();
  if (!/^GBS_[A-Z0-9_]{2,40}$/.test(systemCode)) {
    throw new AppError(400, 'INVALID_SYSTEM_CODE', 'systemCode must start with GBS_ followed by 2-40 uppercase alphanumeric/underscore characters.');
  }

  const serviceIdentity = input.serviceIdentity.trim().toLowerCase();
  if (!/^[a-z0-9._-]{4,96}$/.test(serviceIdentity)) {
    throw new AppError(400, 'INVALID_SERVICE_IDENTITY', 'Invalid serviceIdentity format.');
  }

  const safeBaseUrl = assertSafeSystemEndpointUrl(input.apiBaseUrl, 'apiBaseUrl', { allowLoopbackInDev: input.allowLoopbackInDev });
  const safeHealthUrl = assertSafeSystemEndpointUrl(input.healthEndpoint, 'healthEndpoint', { allowLoopbackInDev: input.allowLoopbackInDev });
  const safeCommandUrl = assertSafeSystemEndpointUrl(input.commandEndpoint, 'commandEndpoint', { allowLoopbackInDev: input.allowLoopbackInDev });

  if (!validateOptionalEd25519PublicKey(input.adapterPublicKeyPem)) {
    throw new AppError(400, 'INVALID_ADAPTER_PUBLIC_KEY', 'adapterPublicKeyPem must be a valid Ed25519 PEM public key.');
  }

  const allowedSet = new Set<string>(ALLOWED_LIFECYCLE_COMMANDS);
  const cleanCommands = Array.from(new Set(input.supportedCommands.map((c) => c.trim().toUpperCase())));
  for (const cmd of cleanCommands) {
    if (!allowedSet.has(cmd)) {
      throw new AppError(400, 'UNSUPPORTED_COMMAND_CAPABILITY', `Command '${cmd}' is not an approved GBS lifecycle command.`);
    }
  }

  const prisma = getPrisma();
  const conflict = await prisma.registeredSystem.findFirst({
    where: { OR: [{ systemCode }, { serviceIdentity }] }
  });
  if (conflict) {
    throw new AppError(409, 'SYSTEM_ALREADY_REGISTERED', 'A GBS product with this systemCode or serviceIdentity is already registered.');
  }

  // Always starts in PENDING_VERIFICATION — never trusted automatically!
  return prisma.registeredSystem.create({
    data: {
      systemCode,
      displayName: input.displayName.trim(),
      productCategory: input.productCategory.trim().toUpperCase(),
      serviceIdentity,
      apiBaseUrl: safeBaseUrl,
      apiVersion: (input.apiVersion || 'v1').trim(),
      healthEndpoint: safeHealthUrl,
      commandEndpoint: safeCommandUrl,
      tenantMappingSchema: input.tenantMappingSchema as object,
      supportedCommands: cleanCommands,
      capabilitiesJson: input.capabilities as object,
      adapterPublicKeyPem: input.adapterPublicKeyPem || null,
      verificationStatus: 'PENDING_VERIFICATION',
      technicalCheckPassed: false,
      securityCheckPassed: false,
      registeredById: input.actorId
    }
  });
}

/**
 * Technical & Security Verification Gate required BEFORE any product can be approved for production connection.
 */
export async function runSystemVerificationChecks(input: {
  systemId: string;
  actorId: string;
  securityReviewNotes: string;
}) {
  const prisma = getPrisma();
  const sys = await prisma.registeredSystem.findUnique({ where: { id: input.systemId } });
  if (!sys) throw new AppError(404, 'SYSTEM_NOT_FOUND', 'Registered GBS system not found.');

  const caps = (sys.capabilitiesJson || {}) as Record<string, unknown>;
  const requiredCaps = ['healthChecks', 'securityReporting', 'auditIntegration', 'licenseIntegration', 'pricingIntegration'];
  const missingCapabilities = requiredCaps.filter((c) => caps[c] !== true);
  const hasTenantMapping = Boolean(sys.tenantMappingSchema && Object.keys(sys.tenantMappingSchema as object).length > 0);
  const hasCommands = sys.supportedCommands.length > 0;
  const technicalCheckPassed = missingCapabilities.length === 0 && hasTenantMapping && hasCommands;

  const validKey = validateOptionalEd25519PublicKey(sys.adapterPublicKeyPem);
  const securityCheckPassed = validKey && Boolean(sys.serviceIdentity) && input.securityReviewNotes.trim().length >= 8;

  const report = {
    checkedById: input.actorId,
    checkedAt: new Date().toISOString(),
    technicalCheckPassed,
    securityCheckPassed,
    missingCapabilities,
    hasTenantMapping,
    supportedCommandsCount: sys.supportedCommands.length,
    securityReviewNotes: input.securityReviewNotes.trim()
  };

  const updated = await prisma.registeredSystem.update({
    where: { id: sys.id },
    data: {
      technicalCheckPassed,
      securityCheckPassed,
      verificationReportJson: report as object
    }
  });

  return { system: updated, verificationReport: report };
}

async function mintSystemCredential(systemId: string, actorId: string, scopes: string[], expiresDays = 180) {
  const prisma = getPrisma();
  const keyId = `gbsk_${crypto.randomBytes(8).toString('hex')}`;
  const rawSecret = generateOpaqueToken(48);
  const enc = encryptSecretAtRest(rawSecret, `sys_cred:${keyId}`);
  const fingerprint = crypto.createHash('sha256').update(rawSecret).digest('hex').slice(0, 16);
  const expiresAt = new Date(Date.now() + expiresDays * 24 * 60 * 60 * 1000);

  const cred = await prisma.systemCredential.create({
    data: {
      systemId,
      keyId,
      encryptedSecret: enc.ciphertext,
      iv: enc.iv,
      authTag: enc.authTag,
      fingerprint,
      scopes,
      status: 'ACTIVE',
      expiresAt,
      createdById: actorId
    }
  });

  return {
    credentialId: cred.id,
    keyId: cred.keyId,
    rawSecret, // Returned ONCE at issuance!
    fingerprint,
    scopes: cred.scopes,
    expiresAt: cred.expiresAt
  };
}

/**
 * DEVELOPER_OWNER approves a verified system -> transitions to VERIFIED and issues its independent service credentials.
 */
export async function approveRegisteredSystem(input: {
  systemId: string;
  approverId: string;
  scopes?: string[];
}) {
  const prisma = getPrisma();
  const sys = await prisma.registeredSystem.findUnique({ where: { id: input.systemId } });
  if (!sys) throw new AppError(404, 'SYSTEM_NOT_FOUND', 'Registered GBS system not found.');

  if (!sys.technicalCheckPassed || !sys.securityCheckPassed) {
    throw new AppError(
      409,
      'VERIFICATION_INCOMPLETE',
      'System must pass both technical and security verification checks before Developer approval.'
    );
  }
  if (sys.verificationStatus === 'VERIFIED') {
    throw new AppError(409, 'SYSTEM_ALREADY_VERIFIED', 'System is already verified and active.');
  }

  const now = new Date();
  const updated = await prisma.registeredSystem.update({
    where: { id: sys.id },
    data: {
      verificationStatus: 'VERIFIED',
      approvedById: input.approverId,
      approvedAt: now,
      suspendedAt: null
    }
  });

  const issuedCredential = await mintSystemCredential(
    sys.id,
    input.approverId,
    input.scopes && input.scopes.length > 0 ? input.scopes : DEFAULT_SYSTEM_SCOPES
  );

  return {
    system: updated,
    initialCredential: issuedCredential,
    notice: 'Store rawSecret in the target GBS product runtime vault. It will never be displayed again.'
  };
}

export async function rotateSystemCredential(input: {
  systemId: string;
  actorId: string;
  revokePreviousImmediately?: boolean;
}) {
  const prisma = getPrisma();
  const sys = await prisma.registeredSystem.findUnique({ where: { id: input.systemId } });
  if (!sys || sys.verificationStatus !== 'VERIFIED') {
    throw new AppError(404, 'VERIFIED_SYSTEM_NOT_FOUND', 'Verified GBS system not found.');
  }

  const now = new Date();
  if (input.revokePreviousImmediately) {
    await prisma.systemCredential.updateMany({
      where: { systemId: sys.id, status: { in: ['ACTIVE', 'ROTATING'] } },
      data: { status: 'REVOKED', revokedAt: now }
    });
  } else {
    await prisma.systemCredential.updateMany({
      where: { systemId: sys.id, status: 'ACTIVE' },
      data: { status: 'ROTATING' }
    });
  }

  return mintSystemCredential(sys.id, input.actorId, DEFAULT_SYSTEM_SCOPES);
}

export async function revokeSystemCredential(systemId: string, keyId: string) {
  const prisma = getPrisma();
  const cred = await prisma.systemCredential.findUnique({ where: { keyId } });
  if (!cred || cred.systemId !== systemId || cred.status === 'REVOKED') {
    throw new AppError(404, 'CREDENTIAL_NOT_FOUND', 'Active credential not found for this system.');
  }
  await prisma.systemCredential.update({
    where: { id: cred.id },
    data: { status: 'REVOKED', revokedAt: new Date() }
  });
  return { revokedKeyId: keyId };
}

export async function updateSystemVerificationStatus(systemId: string, status: 'SUSPENDED' | 'REVOKED' | 'VERIFIED') {
  const prisma = getPrisma();
  const sys = await prisma.registeredSystem.findUnique({ where: { id: systemId } });
  if (!sys) throw new AppError(404, 'SYSTEM_NOT_FOUND', 'Registered GBS system not found.');
  if (status === 'VERIFIED' && (!sys.technicalCheckPassed || !sys.securityCheckPassed)) {
    throw new AppError(409, 'VERIFICATION_INCOMPLETE', 'Cannot reactivate system without passed technical and security checks.');
  }

  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const updated = await tx.registeredSystem.update({
      where: { id: sys.id },
      data: {
        verificationStatus: status,
        suspendedAt: status === 'SUSPENDED' ? now : null
      }
    });
    if (status === 'REVOKED') {
      await tx.systemCredential.updateMany({
        where: { systemId: sys.id, status: { not: 'REVOKED' } },
        data: { status: 'REVOKED', revokedAt: now }
      });
    }
    return updated;
  });
}

export async function listRegisteredSystems() {
  const prisma = getPrisma();
  const rows = await prisma.registeredSystem.findMany({
    orderBy: { createdAt: 'asc' },
    include: {
      credentials: {
        select: {
          id: true,
          keyId: true,
          fingerprint: true,
          scopes: true,
          status: true,
          expiresAt: true,
          lastUsedAt: true,
          revokedAt: true,
          createdAt: true
        }
      }
    }
  });
  return rows;
}

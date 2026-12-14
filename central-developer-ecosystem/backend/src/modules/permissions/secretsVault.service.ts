import crypto from 'crypto';
import { getPrisma } from '../../core/database/prisma';
import { decryptSecretAtRest, encryptSecretAtRest } from '../../core/crypto/encryption';
import { AppError } from '../../core/errors/AppError';
import { verifyAndConsumeApproval } from './approvals.service';

export const ALLOWED_SECRET_SCOPES = new Set(['GLOBAL', 'SYSTEM', 'PAYMENT', 'BACKUP', 'MAPS', 'COMMS', 'OAUTH']);
const CRITICAL_APPROVAL_SCOPES = new Set(['GLOBAL', 'BACKUP']);

function computeFingerprint(plaintext: string): string {
  return crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex').slice(0, 16);
}

function toSafeMetadata(row: {
  id: string;
  secretKey: string;
  scope: string;
  description: string;
  version: number;
  fingerprintSha256: string;
  rotatedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    secretKey: row.secretKey,
    scope: row.scope,
    description: row.description,
    version: row.version,
    fingerprintSha256: row.fingerprintSha256,
    maskedValue: `******** (sha256:${row.fingerprintSha256.slice(0, 8)}...)`,
    status: row.revokedAt ? 'REVOKED' : row.expiresAt && row.expiresAt <= new Date() ? 'EXPIRED' : 'ACTIVE',
    rotatedAt: row.rotatedAt,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export async function createManagedSecret(input: {
  actorId: string;
  secretKey: string;
  scope: string;
  plaintextValue: string;
  description?: string;
  expiresAt?: Date | null;
}) {
  const cleanKey = input.secretKey.trim().toUpperCase();
  if (!/^[A-Z0-9_.-]{3,96}$/.test(cleanKey)) {
    throw new AppError(400, 'INVALID_SECRET_KEY', 'Secret key must be 3-96 uppercase alphanumeric, underscore, dot, or dash characters.');
  }
  const cleanScope = input.scope.trim().toUpperCase();
  if (!ALLOWED_SECRET_SCOPES.has(cleanScope)) {
    throw new AppError(400, 'INVALID_SECRET_SCOPE', `Unsupported secret scope '${cleanScope}'.`);
  }
  if (!input.plaintextValue || input.plaintextValue.length < 8) {
    throw new AppError(400, 'WEAK_SECRET_VALUE', 'Managed secret value must be at least 8 characters.');
  }

  const prisma = getPrisma();
  const exists = await prisma.managedSecret.findUnique({ where: { secretKey: cleanKey } });
  if (exists) {
    throw new AppError(409, 'SECRET_KEY_EXISTS', `Managed secret '${cleanKey}' already exists. Use rotation instead.`);
  }

  const enc = encryptSecretAtRest(input.plaintextValue, `secret:${cleanKey}:v1`);
  const fingerprintSha256 = computeFingerprint(input.plaintextValue);

  const saved = await prisma.$transaction(async (tx) => {
    const sec = await tx.managedSecret.create({
      data: {
        secretKey: cleanKey,
        scope: cleanScope,
        description: (input.description || '').trim().slice(0, 256),
        version: 1,
        encryptedValue: enc.ciphertext,
        iv: enc.iv,
        authTag: enc.authTag,
        fingerprintSha256,
        createdById: input.actorId,
        expiresAt: input.expiresAt || null
      }
    });
    await tx.managedSecretRotationLog.create({
      data: {
        secretId: sec.id,
        secretKey: sec.secretKey,
        previousVersion: 0,
        newVersion: 1,
        action: 'CREATED',
        actorId: input.actorId,
        fingerprintSha256
      }
    });
    return sec;
  });

  return toSafeMetadata(saved);
}

export async function rotateManagedSecret(input: {
  actorId: string;
  secretKey: string;
  newPlaintextValue: string;
  approvalRequestId?: string;
  expiresAt?: Date | null;
}) {
  const cleanKey = input.secretKey.trim().toUpperCase();
  if (!input.newPlaintextValue || input.newPlaintextValue.length < 8) {
    throw new AppError(400, 'WEAK_SECRET_VALUE', 'Replacement secret value must be at least 8 characters.');
  }

  const prisma = getPrisma();
  const existing = await prisma.managedSecret.findUnique({ where: { secretKey: cleanKey } });
  if (!existing || existing.revokedAt) {
    throw new AppError(404, 'SECRET_NOT_FOUND', `Active managed secret '${cleanKey}' not found.`);
  }

  let approvalRef: string | null = null;
  if (CRITICAL_APPROVAL_SCOPES.has(existing.scope)) {
    if (!input.approvalRequestId) {
      throw new AppError(
        403,
        'DUAL_APPROVAL_REQUIRED',
        `Rotating critical '${existing.scope}' secret '${cleanKey}' requires an approved dual-approval reference.`
      );
    }
    const consumed = await verifyAndConsumeApproval({
      approvalRequestId: input.approvalRequestId,
      expectedActionType: 'ROTATE_CRITICAL_SECRET',
      expectedTargetEntityId: cleanKey,
      expectedPayload: { secretKey: cleanKey, scope: existing.scope },
      executorId: input.actorId
    });
    approvalRef = consumed.approvalId;
  }

  const nextVersion = existing.version + 1;
  const enc = encryptSecretAtRest(input.newPlaintextValue, `secret:${cleanKey}:v${nextVersion}`);
  const fingerprintSha256 = computeFingerprint(input.newPlaintextValue);
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const sec = await tx.managedSecret.update({
      where: { id: existing.id },
      data: {
        version: nextVersion,
        encryptedValue: enc.ciphertext,
        iv: enc.iv,
        authTag: enc.authTag,
        fingerprintSha256,
        rotatedById: input.actorId,
        rotatedAt: now,
        ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {})
      }
    });
    await tx.managedSecretRotationLog.create({
      data: {
        secretId: sec.id,
        secretKey: sec.secretKey,
        previousVersion: existing.version,
        newVersion: nextVersion,
        action: 'ROTATED',
        actorId: input.actorId,
        approvalRequestId: approvalRef,
        fingerprintSha256
      }
    });
    return sec;
  });

  return { ...toSafeMetadata(updated), approvalReference: approvalRef };
}

export async function revokeManagedSecret(input: {
  actorId: string;
  secretKey: string;
  approvalRequestId?: string;
}) {
  const cleanKey = input.secretKey.trim().toUpperCase();
  const prisma = getPrisma();
  const existing = await prisma.managedSecret.findUnique({ where: { secretKey: cleanKey } });
  if (!existing || existing.revokedAt) {
    throw new AppError(404, 'SECRET_NOT_FOUND', `Active managed secret '${cleanKey}' not found.`);
  }

  let approvalRef: string | null = null;
  if (CRITICAL_APPROVAL_SCOPES.has(existing.scope)) {
    if (!input.approvalRequestId) {
      throw new AppError(
        403,
        'DUAL_APPROVAL_REQUIRED',
        `Revoking critical '${existing.scope}' secret '${cleanKey}' requires an approved dual-approval reference.`
      );
    }
    const consumed = await verifyAndConsumeApproval({
      approvalRequestId: input.approvalRequestId,
      expectedActionType: 'REVOKE_CRITICAL_SECRET',
      expectedTargetEntityId: cleanKey,
      expectedPayload: { secretKey: cleanKey, scope: existing.scope },
      executorId: input.actorId
    });
    approvalRef = consumed.approvalId;
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const sec = await tx.managedSecret.update({
      where: { id: existing.id },
      data: { revokedAt: now }
    });
    await tx.managedSecretRotationLog.create({
      data: {
        secretId: sec.id,
        secretKey: sec.secretKey,
        previousVersion: existing.version,
        newVersion: existing.version,
        action: 'REVOKED',
        actorId: input.actorId,
        approvalRequestId: approvalRef,
        fingerprintSha256: existing.fingerprintSha256
      }
    });
    return sec;
  });

  return { ...toSafeMetadata(updated), approvalReference: approvalRef };
}

export async function listSecretsMetadata(scope?: string) {
  const prisma = getPrisma();
  const rows = await prisma.managedSecret.findMany({
    where: scope ? { scope: scope.toUpperCase() } : undefined,
    orderBy: { secretKey: 'asc' }
  });
  return rows.map(toSafeMetadata);
}

export async function listSecretRotationLogs(secretKey?: string) {
  const prisma = getPrisma();
  return prisma.managedSecretRotationLog.findMany({
    where: secretKey ? { secretKey: secretKey.trim().toUpperCase() } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 100
  });
}

/**
 * Strictly internal server-side resolver — NEVER exposed on any HTTP endpoint!
 */
export async function resolveRuntimeSecretForInternalService(secretKey: string): Promise<{
  value: string;
  version: number;
  scope: string;
} | null> {
  const cleanKey = secretKey.trim().toUpperCase();
  const prisma = getPrisma();
  const row = await prisma.managedSecret.findUnique({ where: { secretKey: cleanKey } });
  if (!row || row.revokedAt || (row.expiresAt && row.expiresAt <= new Date())) {
    return null;
  }
  const value = decryptSecretAtRest(
    { ciphertext: row.encryptedValue, iv: row.iv, authTag: row.authTag },
    `secret:${cleanKey}:v${row.version}`
  );
  return { value, version: row.version, scope: row.scope };
}

import crypto from 'crypto';
import { getPrisma } from '../../core/database/prisma';
import { decryptSecretAtRest, encryptSecretAtRest } from '../../core/crypto/encryption';
import { AppError } from '../../core/errors/AppError';

export type SigningKeyPurpose = 'COMMAND_SIGNING' | 'LICENSE_SIGNING';

export interface ActiveSigningKeyMaterial {
  keyId: string;
  purpose: SigningKeyPurpose;
  publicKeyPem: string;
  privateKeyPem: string;
  fingerprintSha256: string;
}

function generateEd25519KeyPairMaterial(purpose: SigningKeyPurpose) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const prefix = purpose === 'COMMAND_SIGNING' ? 'cp_cmd' : 'cp_lic';
  const keyId = `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
  const fingerprintSha256 = crypto.createHash('sha256').update(publicKeyPem, 'utf8').digest('hex');
  return { keyId, publicKeyPem, privateKeyPem, fingerprintSha256 };
}

/**
 * Returns the current active Ed25519 signing keypair for the specified purpose.
 * If none exists yet in PostgreSQL, generates and stores an AES-256-GCM encrypted Ed25519 keypair.
 */
export async function getOrCreateActiveSigningKey(
  purpose: SigningKeyPurpose,
  actorId?: string
): Promise<ActiveSigningKeyMaterial> {
  const prisma = getPrisma();
  const existing = await prisma.controlPlaneSigningKey.findFirst({
    where: { purpose, status: 'ACTIVE' },
    orderBy: { createdAt: 'desc' }
  });

  if (existing) {
    const privateKeyPem = decryptSecretAtRest(
      { ciphertext: existing.encryptedPrivateKey, iv: existing.iv, authTag: existing.authTag },
      `cp_signing_key:${existing.keyId}`
    );
    return {
      keyId: existing.keyId,
      purpose,
      publicKeyPem: existing.publicKeyPem,
      privateKeyPem,
      fingerprintSha256: existing.fingerprintSha256
    };
  }

  const fresh = generateEd25519KeyPairMaterial(purpose);
  const enc = encryptSecretAtRest(fresh.privateKeyPem, `cp_signing_key:${fresh.keyId}`);

  await prisma.controlPlaneSigningKey.create({
    data: {
      keyId: fresh.keyId,
      purpose,
      algorithm: 'Ed25519',
      publicKeyPem: fresh.publicKeyPem,
      encryptedPrivateKey: enc.ciphertext,
      iv: enc.iv,
      authTag: enc.authTag,
      fingerprintSha256: fresh.fingerprintSha256,
      status: 'ACTIVE',
      createdById: actorId || null
    }
  });

  return {
    keyId: fresh.keyId,
    purpose,
    publicKeyPem: fresh.publicKeyPem,
    privateKeyPem: fresh.privateKeyPem,
    fingerprintSha256: fresh.fingerprintSha256
  };
}

/**
 * Rotates an Ed25519 Control Plane signing keypair safely.
 * Never returns private key material — only public metadata.
 */
export async function rotateSigningKey(input: {
  purpose: SigningKeyPurpose;
  actorId: string;
  revokePreviousImmediately?: boolean;
}) {
  const prisma = getPrisma();
  const now = new Date();
  const fresh = generateEd25519KeyPairMaterial(input.purpose);
  const enc = encryptSecretAtRest(fresh.privateKeyPem, `cp_signing_key:${fresh.keyId}`);

  const created = await prisma.$transaction(async (tx) => {
    if (input.revokePreviousImmediately) {
      await tx.controlPlaneSigningKey.updateMany({
        where: { purpose: input.purpose, status: { in: ['ACTIVE', 'ROTATING'] } },
        data: { status: 'REVOKED', revokedAt: now }
      });
    } else {
      await tx.controlPlaneSigningKey.updateMany({
        where: { purpose: input.purpose, status: 'ACTIVE' },
        data: { status: 'ROTATING', rotatedAt: now }
      });
    }

    return tx.controlPlaneSigningKey.create({
      data: {
        keyId: fresh.keyId,
        purpose: input.purpose,
        algorithm: 'Ed25519',
        publicKeyPem: fresh.publicKeyPem,
        encryptedPrivateKey: enc.ciphertext,
        iv: enc.iv,
        authTag: enc.authTag,
        fingerprintSha256: fresh.fingerprintSha256,
        status: 'ACTIVE',
        createdById: input.actorId
      },
      select: {
        keyId: true,
        purpose: true,
        algorithm: true,
        publicKeyPem: true,
        fingerprintSha256: true,
        status: true,
        createdAt: true
      }
    });
  });

  return created;
}

/**
 * Lists non-revoked public Ed25519 verification keys so Layer B GBS products can independently verify signatures.
 * Strictly excludes encryptedPrivateKey, iv, and authTag.
 */
export async function listPublicSigningKeys(purpose?: SigningKeyPurpose) {
  const prisma = getPrisma();
  if (purpose) {
    // Ensure at least one active key exists for seamless public key discovery
    await getOrCreateActiveSigningKey(purpose);
  }
  const keys = await prisma.controlPlaneSigningKey.findMany({
    where: {
      ...(purpose ? { purpose } : {}),
      status: { in: ['ACTIVE', 'ROTATING'] }
    },
    orderBy: { createdAt: 'desc' },
    select: {
      keyId: true,
      purpose: true,
      algorithm: true,
      publicKeyPem: true,
      fingerprintSha256: true,
      status: true,
      rotatedAt: true,
      createdAt: true
    }
  });
  return { keys };
}

export async function revokeSigningKey(keyId: string) {
  const prisma = getPrisma();
  const row = await prisma.controlPlaneSigningKey.findUnique({ where: { keyId } });
  if (!row || row.status === 'REVOKED') {
    throw new AppError(404, 'SIGNING_KEY_NOT_FOUND', 'Active or rotating signing key not found.');
  }
  await prisma.controlPlaneSigningKey.update({
    where: { id: row.id },
    data: { status: 'REVOKED', revokedAt: new Date() }
  });
  return { revokedKeyId: keyId };
}

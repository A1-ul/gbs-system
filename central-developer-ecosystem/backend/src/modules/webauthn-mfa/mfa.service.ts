import { getPrisma } from '../../core/database/prisma';
import { decryptSecretAtRest, encryptSecretAtRest } from '../../core/crypto/encryption';
import { hashPreAuthChallenge } from '../../core/crypto/tokens';
import { AppError } from '../../core/errors/AppError';
import { buildTotpOtpAuthUri, generateTotpSecretBase32, verifyTotpCode } from './totp.util';

/**
 * Initiates TOTP MFA enrollment for an authenticated developer (stores secret AES-256-GCM encrypted at rest).
 */
export async function startTotpEnrollment(developerId: string, email: string) {
  const prisma = getPrisma();
  const secretBase32 = generateTotpSecretBase32();
  const aad = `totp:${developerId}`;
  const enc = encryptSecretAtRest(secretBase32, aad);

  // Revoke any prior unverified pending TOTP setup
  await prisma.developerMfaMethod.updateMany({
    where: { developerId, type: 'TOTP', verifiedAt: null, revokedAt: null },
    data: { revokedAt: new Date() }
  });

  const method = await prisma.developerMfaMethod.create({
    data: {
      developerId,
      type: 'TOTP',
      encryptedSecret: enc.ciphertext,
      iv: enc.iv,
      authTag: enc.authTag
    }
  });

  return {
    mfaMethodId: method.id,
    secretBase32,
    otpauthUri: buildTotpOtpAuthUri(email, secretBase32),
    notice: 'Scan the QR code in your authenticator app and confirm with a live 6-digit code.'
  };
}

/**
 * Confirms TOTP enrollment with a real 6-digit code and activates developer.enrolledMfa = true.
 */
export async function confirmTotpEnrollment(developerId: string, mfaMethodId: string, code: string) {
  const prisma = getPrisma();
  const method = await prisma.developerMfaMethod.findUnique({ where: { id: mfaMethodId } });
  if (!method || method.developerId !== developerId || method.revokedAt || method.verifiedAt) {
    throw new AppError(404, 'MFA_ENROLLMENT_NOT_FOUND', 'Pending TOTP enrollment not found.');
  }

  const secretBase32 = decryptSecretAtRest(
    { ciphertext: method.encryptedSecret, iv: method.iv, authTag: method.authTag },
    `totp:${developerId}`
  );
  const check = verifyTotpCode(secretBase32, code, null);
  if (!check.valid || check.matchedCounter === undefined) {
    throw new AppError(401, 'INVALID_TOTP_CODE', 'Submitted 6-digit MFA code is invalid.');
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    // Revoke any previously active TOTP method once the new one is confirmed
    await tx.developerMfaMethod.updateMany({
      where: { developerId, type: 'TOTP', id: { not: method.id }, revokedAt: null },
      data: { revokedAt: now }
    });
    await tx.developerMfaMethod.update({
      where: { id: method.id },
      data: { verifiedAt: now, lastUsedAt: now, lastUsedCounter: check.matchedCounter }
    });
    await tx.developerUser.update({
      where: { id: developerId },
      data: { enrolledMfa: true }
    });
  });

  return { enrolled: true, mfaMethodId: method.id, verifiedAt: now.toISOString() };
}

/**
 * Verifies TOTP MFA on a PreAuthChallenge (Step 5) and prevents replay of used 30-second codes.
 */
export async function verifyTotpForPreAuthChallenge(input: {
  challengeToken: string;
  code: string;
  ipAddress: string;
  userAgent: string;
}) {
  const prisma = getPrisma();
  const challenge = await prisma.preAuthChallenge.findUnique({
    where: { challengeTokenHash: hashPreAuthChallenge(input.challengeToken) },
    include: { developer: true }
  });
  const now = new Date();
  if (!challenge || challenge.consumedAt || challenge.expiresAt <= now) {
    throw new AppError(401, 'INVALID_OR_EXPIRED_CHALLENGE', 'Pre-authentication challenge is invalid or expired.');
  }

  const method = await prisma.developerMfaMethod.findFirst({
    where: { developerId: challenge.developerId, type: 'TOTP', verifiedAt: { not: null }, revokedAt: null },
    orderBy: { verifiedAt: 'desc' }
  });
  if (!method) {
    throw new AppError(403, 'MFA_NOT_ENROLLED', 'TOTP MFA is not enrolled on this developer account.');
  }

  const secretBase32 = decryptSecretAtRest(
    { ciphertext: method.encryptedSecret, iv: method.iv, authTag: method.authTag },
    `totp:${challenge.developerId}`
  );
  const check = verifyTotpCode(secretBase32, input.code, method.lastUsedCounter);
  if (!check.valid || check.matchedCounter === undefined) {
    await prisma.authSecurityEvent.create({
      data: {
        developerId: challenge.developerId,
        attemptedEmail: challenge.developer.email,
        eventType: 'MFA_TOTP_VERIFICATION_FAILED',
        severity: 'HIGH',
        riskScore: 55,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent.slice(0, 512)
      }
    });
    throw new AppError(401, 'INVALID_OR_REPLAYED_TOTP_CODE', 'MFA code is invalid, expired, or already used.');
  }

  await prisma.$transaction(async (tx) => {
    await tx.developerMfaMethod.update({
      where: { id: method.id },
      data: { lastUsedAt: now, lastUsedCounter: check.matchedCounter }
    });
    await tx.preAuthChallenge.update({
      where: { id: challenge.id },
      data: { mfaVerifiedAt: now }
    });
  });

  return { mfaVerified: true, verifiedAt: now.toISOString() };
}

/**
 * Step-up TOTP reauthentication for sensitive operations inside an active session.
 */
export async function reauthenticateSessionWithTotp(developerId: string, sessionId: string, code: string) {
  const prisma = getPrisma();
  const method = await prisma.developerMfaMethod.findFirst({
    where: { developerId, type: 'TOTP', verifiedAt: { not: null }, revokedAt: null },
    orderBy: { verifiedAt: 'desc' }
  });
  if (!method) {
    throw new AppError(403, 'MFA_NOT_ENROLLED', 'No verified TOTP MFA method found.');
  }

  const secretBase32 = decryptSecretAtRest(
    { ciphertext: method.encryptedSecret, iv: method.iv, authTag: method.authTag },
    `totp:${developerId}`
  );
  const check = verifyTotpCode(secretBase32, code, method.lastUsedCounter);
  if (!check.valid || check.matchedCounter === undefined) {
    throw new AppError(401, 'INVALID_OR_REPLAYED_TOTP_CODE', 'Step-up MFA verification failed.');
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.developerMfaMethod.update({
      where: { id: method.id },
      data: { lastUsedAt: now, lastUsedCounter: check.matchedCounter }
    });
    await tx.developerSession.update({
      where: { id: sessionId },
      data: { lastReauthAt: now }
    });
  });

  return { reauthenticatedAt: now.toISOString(), method: 'TOTP' };
}

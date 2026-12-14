import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON
} from '@simplewebauthn/server';
import { getEnv } from '../../config/env';
import { getPrisma } from '../../core/database/prisma';
import { hashPreAuthChallenge } from '../../core/crypto/tokens';
import { AppError } from '../../core/errors/AppError';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export async function startPasskeyRegistration(developerId: string, email: string, fullName: string) {
  const env = getEnv();
  const prisma = getPrisma();
  const existingKeys = await prisma.developerPasskey.findMany({
    where: { developerId, revokedAt: null },
    select: { credentialId: true, transports: true }
  });

  const options = await generateRegistrationOptions({
    rpName: env.WEBAUTHN_RP_NAME,
    rpID: env.WEBAUTHN_RP_ID,
    userID: Buffer.from(developerId, 'utf8'),
    userName: email,
    userDisplayName: fullName,
    attestationType: 'none',
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'required'
    },
    excludeCredentials: existingKeys.map((k) => ({
      id: k.credentialId,
      transports: k.transports as AuthenticatorTransport[]
    }))
  });

  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
  const ceremony = await prisma.webAuthnCeremonyChallenge.create({
    data: {
      developerId,
      ceremonyType: 'REGISTRATION',
      challenge: options.challenge,
      expiresAt
    }
  });

  return { ceremonyId: ceremony.id, options };
}

export async function finishPasskeyRegistration(input: {
  developerId: string;
  ceremonyId: string;
  deviceLabel?: string;
  response: RegistrationResponseJSON;
}) {
  const env = getEnv();
  const prisma = getPrisma();

  const ceremony = await prisma.webAuthnCeremonyChallenge.findUnique({ where: { id: input.ceremonyId } });
  const now = new Date();
  if (
    !ceremony ||
    ceremony.developerId !== input.developerId ||
    ceremony.ceremonyType !== 'REGISTRATION' ||
    ceremony.consumedAt ||
    ceremony.expiresAt <= now
  ) {
    throw new AppError(400, 'INVALID_WEBAUTHN_CEREMONY', 'WebAuthn registration ceremony is invalid or expired.');
  }

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: input.response,
      expectedChallenge: ceremony.challenge,
      expectedOrigin: env.WEBAUTHN_ORIGIN,
      expectedRPID: env.WEBAUTHN_RP_ID,
      requireUserPresence: true,
      requireUserVerification: true
    });
  } catch (err) {
    throw new AppError(
      400,
      'WEBAUTHN_REGISTRATION_FAILED',
      err instanceof Error ? err.message : 'Passkey registration cryptographic verification failed.'
    );
  }

  if (!verification.verified || !verification.registrationInfo) {
    throw new AppError(400, 'WEBAUTHN_REGISTRATION_FAILED', 'Passkey registration could not be verified.');
  }

  const { credential, aaguid, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;

  const saved = await prisma.$transaction(async (tx) => {
    await tx.webAuthnCeremonyChallenge.update({
      where: { id: ceremony.id },
      data: { consumedAt: now }
    });

    const passkey = await tx.developerPasskey.create({
      data: {
        developerId: input.developerId,
        credentialId: credential.id,
        publicKey: Buffer.from(credential.publicKey),
        counter: BigInt(credential.counter),
        transports: (credential.transports || []) as string[],
        aaguid: aaguid || null,
        deviceLabel: (input.deviceLabel || 'Developer Passkey / Hardware Key').trim().slice(0, 120),
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp
      }
    });

    const activeCount = await tx.developerPasskey.count({
      where: { developerId: input.developerId, revokedAt: null }
    });
    await tx.developerUser.update({
      where: { id: input.developerId },
      data: { enrolledPasskeys: activeCount }
    });

    return passkey;
  });

  return {
    id: saved.id,
    credentialId: saved.credentialId,
    deviceLabel: saved.deviceLabel,
    deviceType: saved.deviceType,
    backedUp: saved.backedUp,
    createdAt: saved.createdAt
  };
}

export async function startPasskeyPreAuthAuthentication(challengeToken: string) {
  const env = getEnv();
  const prisma = getPrisma();

  const preAuth = await prisma.preAuthChallenge.findUnique({
    where: { challengeTokenHash: hashPreAuthChallenge(challengeToken) }
  });
  const now = new Date();
  if (!preAuth || preAuth.consumedAt || preAuth.expiresAt <= now) {
    throw new AppError(401, 'INVALID_OR_EXPIRED_CHALLENGE', 'Pre-authentication challenge is invalid or expired.');
  }

  const keys = await prisma.developerPasskey.findMany({
    where: { developerId: preAuth.developerId, revokedAt: null }
  });
  if (keys.length === 0) {
    throw new AppError(403, 'PASSKEY_NOT_ENROLLED', 'No active WebAuthn passkey or hardware key is registered on this account.');
  }

  const options = await generateAuthenticationOptions({
    rpID: env.WEBAUTHN_RP_ID,
    userVerification: 'required',
    allowCredentials: keys.map((k) => ({
      id: k.credentialId,
      transports: k.transports as AuthenticatorTransport[]
    }))
  });

  const ceremony = await prisma.webAuthnCeremonyChallenge.create({
    data: {
      developerId: preAuth.developerId,
      preAuthChallengeId: preAuth.id,
      ceremonyType: 'AUTHENTICATION',
      challenge: options.challenge,
      expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS)
    }
  });

  return { ceremonyId: ceremony.id, options };
}

export async function finishPasskeyPreAuthAuthentication(input: {
  challengeToken: string;
  ceremonyId: string;
  response: AuthenticationResponseJSON;
  ipAddress: string;
  userAgent: string;
}) {
  const env = getEnv();
  const prisma = getPrisma();

  const preAuth = await prisma.preAuthChallenge.findUnique({
    where: { challengeTokenHash: hashPreAuthChallenge(input.challengeToken) },
    include: { developer: true }
  });
  const now = new Date();
  if (!preAuth || preAuth.consumedAt || preAuth.expiresAt <= now) {
    throw new AppError(401, 'INVALID_OR_EXPIRED_CHALLENGE', 'Pre-authentication challenge is invalid or expired.');
  }

  const ceremony = await prisma.webAuthnCeremonyChallenge.findUnique({ where: { id: input.ceremonyId } });
  if (
    !ceremony ||
    ceremony.developerId !== preAuth.developerId ||
    ceremony.preAuthChallengeId !== preAuth.id ||
    ceremony.ceremonyType !== 'AUTHENTICATION' ||
    ceremony.consumedAt ||
    ceremony.expiresAt <= now
  ) {
    throw new AppError(400, 'INVALID_WEBAUTHN_CEREMONY', 'WebAuthn authentication ceremony is invalid or expired.');
  }

  const passkey = await prisma.developerPasskey.findUnique({
    where: { credentialId: input.response.id }
  });
  if (!passkey || passkey.developerId !== preAuth.developerId || passkey.revokedAt) {
    throw new AppError(401, 'PASSKEY_NOT_RECOGNIZED', 'Presented passkey is not active for this developer account.');
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: input.response,
      expectedChallenge: ceremony.challenge,
      expectedOrigin: env.WEBAUTHN_ORIGIN,
      expectedRPID: env.WEBAUTHN_RP_ID,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: new Uint8Array(passkey.publicKey),
        counter: Number(passkey.counter),
        transports: passkey.transports as AuthenticatorTransport[]
      }
    });
  } catch (err) {
    await prisma.authSecurityEvent.create({
      data: {
        developerId: preAuth.developerId,
        attemptedEmail: preAuth.developer.email,
        eventType: 'WEBAUTHN_ASSERTION_FAILED',
        severity: 'HIGH',
        riskScore: 65,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent.slice(0, 512),
        detailsJson: { reason: err instanceof Error ? err.message : 'verification_error' }
      }
    });
    throw new AppError(401, 'WEBAUTHN_VERIFICATION_FAILED', 'Passkey cryptographic assertion verification failed.');
  }

  if (!verification.verified) {
    throw new AppError(401, 'WEBAUTHN_VERIFICATION_FAILED', 'Passkey assertion was not verified.');
  }

  await prisma.$transaction(async (tx) => {
    await tx.webAuthnCeremonyChallenge.update({
      where: { id: ceremony.id },
      data: { consumedAt: now }
    });
    await tx.developerPasskey.update({
      where: { id: passkey.id },
      data: { counter: BigInt(verification.authenticationInfo.newCounter), lastUsedAt: now }
    });
    await tx.preAuthChallenge.update({
      where: { id: preAuth.id },
      data: { passkeyVerifiedAt: now }
    });
  });

  return {
    passkeyVerified: true,
    passkeyId: passkey.id,
    newCounter: verification.authenticationInfo.newCounter,
    verifiedAt: now.toISOString()
  };
}

export async function listDeveloperPasskeys(developerId: string) {
  const prisma = getPrisma();
  const rows = await prisma.developerPasskey.findMany({
    where: { developerId, revokedAt: null },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      credentialId: true,
      deviceLabel: true,
      deviceType: true,
      backedUp: true,
      counter: true,
      lastUsedAt: true,
      createdAt: true
    }
  });
  return rows.map((r) => ({ ...r, counter: Number(r.counter) }));
}

export async function revokeDeveloperPasskey(developerId: string, passkeyId: string) {
  const prisma = getPrisma();
  const existing = await prisma.developerPasskey.findUnique({ where: { id: passkeyId } });
  if (!existing || existing.developerId !== developerId || existing.revokedAt) {
    throw new AppError(404, 'PASSKEY_NOT_FOUND', 'Active passkey not found.');
  }
  await prisma.$transaction(async (tx) => {
    await tx.developerPasskey.update({ where: { id: passkeyId }, data: { revokedAt: new Date() } });
    const remaining = await tx.developerPasskey.count({ where: { developerId, revokedAt: null } });
    await tx.developerUser.update({ where: { id: developerId }, data: { enrolledPasskeys: remaining } });
  });
  return { revokedPasskeyId: passkeyId };
}

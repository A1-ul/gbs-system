import crypto from 'crypto';
import type { DeveloperRole } from '@prisma/client';
import { getPrisma } from '../../core/database/prisma';
import { getEnv } from '../../config/env';
import { AppError } from '../../core/errors/AppError';
import { isIpTemporarilyBlocked, recordAndEvaluateSecurityIncident } from '../soc/soc.service';
import type { SocEventType } from '../soc/soc.schemas';
import {
  dummyArgon2idVerify,
  hashPasswordArgon2id,
  validateDeveloperPasswordStrength,
  verifyPasswordArgon2id
} from '../../core/crypto/argon2';
import {
  computeDeviceFingerprintHash,
  generateOpaqueToken,
  generateRecoveryCodes,
  hashPreAuthChallenge,
  hashRecoveryCode,
  hashRefreshToken,
  signAccessToken,
  timingSafeEqualString
} from '../../core/crypto/tokens';

export interface RequestMeta {
  ipAddress: string;
  userAgent: string;
  deviceHint?: string;
}

const AUTH_TO_SOC_MAP: Record<string, SocEventType> = {
  FAILED_LOGIN_2X_EARLY_ALERT: 'FAILED_LOGIN_2X',
  DEVELOPER_ACCOUNT_LOCKED_FAILED_ATTEMPTS: 'FAILED_LOGIN_LOCKOUT',
  REFRESH_TOKEN_REUSE_DETECTED: 'SESSION_HIJACK',
  PASSWORD_ONLY_BYPASS_BLOCKED: 'UNAUTHORIZED_ADMIN_OP',
  INVALID_BOOTSTRAP_TOKEN_ATTEMPT: 'PRIVILEGE_ESCALATION',
  EMERGENCY_RECOVERY_FAILED: 'CREDENTIAL_MISUSE',
  LOGIN_ATTEMPT_WHILE_LOCKED: 'CREDENTIAL_STUFFING'
};

async function recordAuthSecurityEvent(params: {
  developerId?: string | null;
  attemptedEmail: string;
  eventType: string;
  severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  riskScore?: number;
  meta: RequestMeta;
  details?: Record<string, unknown>;
}): Promise<void> {
  const prisma = getPrisma();
  await prisma.authSecurityEvent.create({
    data: {
      developerId: params.developerId || null,
      attemptedEmail: params.attemptedEmail.toLowerCase(),
      eventType: params.eventType,
      severity: params.severity || 'MEDIUM',
      riskScore: params.riskScore ?? 20,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent.slice(0, 512),
      detailsJson: (params.details || {}) as object
    }
  });

  const mappedSoc = AUTH_TO_SOC_MAP[params.eventType];
  if (mappedSoc) {
    const monitoringNotice =
      mappedSoc === 'FAILED_LOGIN_2X'
        ? `Early security alert after ${String(params.details?.failedLoginCount ?? params.details?.consecutiveFailures15m ?? 2)} failed login attempts for ${params.attemptedEmail.toLowerCase()} (monitoring event; does not assume criminal intent).`
        : `Control Plane security event '${params.eventType}' triggered for ${params.attemptedEmail.toLowerCase()}.`;

    await recordAndEvaluateSecurityIncident({
      systemId: null,
      tenantId: null,
      protectedAccountRef: params.attemptedEmail.toLowerCase(),
      eventType: mappedSoc,
      requestedSeverity: params.severity,
      ipAddress: params.meta.ipAddress,
      deviceSummary: params.meta.userAgent.slice(0, 250) || 'Unknown client',
      detectionReason: monitoringNotice,
      metadata: {
        authEventType: params.eventType,
        developerId: params.developerId || null,
        ...(params.details || {})
      }
    }).catch(() => { });
  }
}

/**
 * One-time secure bootstrap of the very first DEVELOPER_OWNER.
 * Zero hardcoded credentials: requires runtime INITIAL_BOOTSTRAP_TOKEN and fails 409 forever once an owner exists.
 */
export async function bootstrapInitialDeveloperOwner(input: {
  bootstrapToken: string;
  email: string;
  fullName: string;
  password: string;
  allowedGoogleEmail?: string;
  meta: RequestMeta;
}) {
  const env = getEnv();
  if (!env.INITIAL_BOOTSTRAP_TOKEN) {
    throw new AppError(403, 'BOOTSTRAP_DISABLED', 'Initial developer bootstrap token is not enabled in this environment.');
  }
  if (!timingSafeEqualString(input.bootstrapToken, env.INITIAL_BOOTSTRAP_TOKEN)) {
    await recordAuthSecurityEvent({
      attemptedEmail: input.email,
      eventType: 'INVALID_BOOTSTRAP_TOKEN_ATTEMPT',
      severity: 'HIGH',
      riskScore: 80,
      meta: input.meta
    });
    throw new AppError(403, 'INVALID_BOOTSTRAP_TOKEN', 'Provided bootstrap token is invalid.');
  }

  const email = input.email.trim().toLowerCase();
  const strength = validateDeveloperPasswordStrength(input.password, email);
  if (!strength.valid) {
    throw new AppError(400, 'WEAK_PASSWORD', strength.reason || 'Password does not meet security policy.');
  }

  const prisma = getPrisma();
  const existingCount = await prisma.developerUser.count();
  if (existingCount > 0) {
    throw new AppError(
      409,
      'BOOTSTRAP_ALREADY_COMPLETED',
      'Initial Developer Owner has already been provisioned. Bootstrap endpoint is permanently closed.'
    );
  }

  const passwordHash = await hashPasswordArgon2id(input.password);
  const rawRecoveryCodes = generateRecoveryCodes(10);

  const created = await prisma.$transaction(async (tx) => {
    const owner = await tx.developerUser.create({
      data: {
        email,
        fullName: input.fullName.trim(),
        role: 'DEVELOPER_OWNER',
        passwordHash,
        status: 'ACTIVE',
        allowedGoogleEmail: input.allowedGoogleEmail ? input.allowedGoogleEmail.trim().toLowerCase() : email,
        mfaRequired: true,
        passkeyRequired: true,
        cameraRequired: true
      }
    });

    await tx.developerRecoveryCode.createMany({
      data: rawRecoveryCodes.map((code) => ({
        developerId: owner.id,
        codeHash: hashRecoveryCode(code)
      }))
    });

    await tx.authSecurityEvent.create({
      data: {
        developerId: owner.id,
        attemptedEmail: email,
        eventType: 'INITIAL_DEVELOPER_OWNER_BOOTSTRAPPED',
        severity: 'MEDIUM',
        riskScore: 0,
        ipAddress: input.meta.ipAddress,
        userAgent: input.meta.userAgent.slice(0, 512),
        detailsJson: { recoveryCodesIssued: rawRecoveryCodes.length }
      }
    });

    return owner;
  });

  return {
    developer: {
      id: created.id,
      email: created.email,
      fullName: created.fullName,
      role: created.role,
      status: created.status,
      mfaRequired: created.mfaRequired,
      passkeyRequired: created.passkeyRequired,
      cameraRequired: created.cameraRequired
    },
    emergencyRecoveryCodes: rawRecoveryCodes,
    notice: 'Store these 10 single-use emergency recovery codes in an offline vault. They will never be shown again.'
  };
}

/**
 * DEVELOPER_OWNER provisions an individual developer account (no shared passwords).
 */
export async function createDeveloperIdentity(input: {
  actorId: string;
  email: string;
  fullName: string;
  role: DeveloperRole;
  password: string;
  allowedGoogleEmail?: string;
  mfaRequired?: boolean;
  passkeyRequired?: boolean;
  cameraRequired?: boolean;
  meta: RequestMeta;
}) {
  const email = input.email.trim().toLowerCase();
  const strength = validateDeveloperPasswordStrength(input.password, email);
  if (!strength.valid) {
    throw new AppError(400, 'WEAK_PASSWORD', strength.reason || 'Password does not meet security policy.');
  }

  const prisma = getPrisma();
  const existing = await prisma.developerUser.findUnique({ where: { email } });
  if (existing) {
    throw new AppError(409, 'DEVELOPER_EMAIL_EXISTS', 'A developer identity with this email already exists.');
  }

  const passwordHash = await hashPasswordArgon2id(input.password);
  const rawRecoveryCodes = generateRecoveryCodes(10);

  const created = await prisma.$transaction(async (tx) => {
    const dev = await tx.developerUser.create({
      data: {
        email,
        fullName: input.fullName.trim(),
        role: input.role,
        passwordHash,
        status: 'ACTIVE',
        allowedGoogleEmail: input.allowedGoogleEmail ? input.allowedGoogleEmail.trim().toLowerCase() : email,
        mfaRequired: input.mfaRequired ?? true,
        passkeyRequired: input.passkeyRequired ?? true,
        cameraRequired: input.cameraRequired ?? true,
        createdById: input.actorId
      }
    });

    await tx.developerRecoveryCode.createMany({
      data: rawRecoveryCodes.map((code) => ({
        developerId: dev.id,
        codeHash: hashRecoveryCode(code)
      }))
    });

    await tx.authSecurityEvent.create({
      data: {
        developerId: dev.id,
        attemptedEmail: email,
        eventType: 'DEVELOPER_IDENTITY_PROVISIONED',
        severity: 'MEDIUM',
        riskScore: 0,
        ipAddress: input.meta.ipAddress,
        userAgent: input.meta.userAgent.slice(0, 512),
        detailsJson: { createdById: input.actorId, role: input.role }
      }
    });

    return dev;
  });

  return {
    developer: {
      id: created.id,
      email: created.email,
      fullName: created.fullName,
      role: created.role,
      status: created.status,
      mfaRequired: created.mfaRequired,
      passkeyRequired: created.passkeyRequired,
      cameraRequired: created.cameraRequired,
      createdAt: created.createdAt
    },
    emergencyRecoveryCodes: rawRecoveryCodes
  };
}

/**
 * Step 1: Developer Account Identification + Argon2id Password Verification.
 * - Never creates a full session by password alone!
 * - Generates an early security monitoring event after 2 failed attempts (without assuming criminal intent or using stealth cameras).
 * - Locks account cleanly after LOCKOUT_FAILED_ATTEMPTS.
 */
export async function identifyDeveloperAndCreateChallenge(input: {
  email: string;
  password: string;
  meta: RequestMeta;
}) {
  const ipCheck = await isIpTemporarilyBlocked(input.meta.ipAddress);
  if (ipCheck.blocked) {
    throw new AppError(
      403,
      'IP_TEMPORARILY_BLOCKED',
      `Access temporarily blocked by Security Operations (${ipCheck.reason}).`
    );
  }

  const env = getEnv();
  const prisma = getPrisma();
  const email = input.email.trim().toLowerCase();
  const dev = await prisma.developerUser.findUnique({ where: { email } });

  if (!dev) {
    // Timing-equal Argon2id check so unknown emails cannot be distinguished by timing
    await dummyArgon2idVerify(input.password);
    const recentUnknownFails = await prisma.authSecurityEvent.count({
      where: {
        attemptedEmail: email,
        eventType: { in: ['FAILED_LOGIN_UNKNOWN_ACCOUNT', 'FAILED_LOGIN_2X_EARLY_ALERT'] },
        createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) }
      }
    });
    const nextCount = recentUnknownFails + 1;
    await recordAuthSecurityEvent({
      attemptedEmail: email,
      eventType: nextCount >= env.EARLY_ALERT_FAILED_ATTEMPTS ? 'FAILED_LOGIN_2X_EARLY_ALERT' : 'FAILED_LOGIN_UNKNOWN_ACCOUNT',
      severity: nextCount >= env.EARLY_ALERT_FAILED_ATTEMPTS ? 'HIGH' : 'LOW',
      riskScore: Math.min(90, nextCount * 25),
      meta: input.meta,
      details: { consecutiveFailures15m: nextCount, accountExists: false }
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid developer credentials.');
  }

  const now = new Date();
  if (dev.status === 'SUSPENDED' || dev.status === 'REVOKED') {
    await recordAuthSecurityEvent({
      developerId: dev.id,
      attemptedEmail: email,
      eventType: 'LOGIN_BLOCKED_ACCOUNT_STATUS',
      severity: 'HIGH',
      riskScore: 60,
      meta: input.meta,
      details: { status: dev.status }
    });
    throw new AppError(403, 'DEVELOPER_ACCOUNT_INACTIVE', 'Developer account is suspended or revoked.');
  }

  if (dev.status === 'LOCKED' || (dev.lockedUntil && dev.lockedUntil > now)) {
    await recordAuthSecurityEvent({
      developerId: dev.id,
      attemptedEmail: email,
      eventType: 'LOGIN_ATTEMPT_WHILE_LOCKED',
      severity: 'HIGH',
      riskScore: 70,
      meta: input.meta,
      details: { lockedUntil: dev.lockedUntil?.toISOString() || null }
    });
    throw new AppError(423, 'DEVELOPER_ACCOUNT_LOCKED', 'Developer account is temporarily locked due to repeated failed login attempts.');
  }

  const valid = await verifyPasswordArgon2id(input.password, dev.passwordHash);
  if (!valid) {
    const nextFailed = dev.failedLoginCount + 1;
    const shouldLock = nextFailed >= env.LOCKOUT_FAILED_ATTEMPTS;
    const lockedUntil = shouldLock ? new Date(Date.now() + env.LOCKOUT_DURATION_MINUTES * 60 * 1000) : null;

    await prisma.developerUser.update({
      where: { id: dev.id },
      data: {
        failedLoginCount: nextFailed,
        ...(shouldLock ? { status: 'LOCKED', lockedUntil } : {})
      }
    });

    const isEarlyAlert = nextFailed >= env.EARLY_ALERT_FAILED_ATTEMPTS;
    await recordAuthSecurityEvent({
      developerId: dev.id,
      attemptedEmail: email,
      eventType: shouldLock
        ? 'DEVELOPER_ACCOUNT_LOCKED_FAILED_ATTEMPTS'
        : isEarlyAlert
          ? 'FAILED_LOGIN_2X_EARLY_ALERT'
          : 'FAILED_LOGIN_ATTEMPT',
      severity: shouldLock ? 'CRITICAL' : isEarlyAlert ? 'HIGH' : 'LOW',
      riskScore: shouldLock ? 85 : isEarlyAlert ? 55 : 20,
      meta: input.meta,
      details: {
        failedLoginCount: nextFailed,
        earlyAlertThreshold: env.EARLY_ALERT_FAILED_ATTEMPTS,
        lockoutThreshold: env.LOCKOUT_FAILED_ATTEMPTS,
        monitoringNotice: isEarlyAlert
          ? 'Early security monitoring notification triggered after 2+ failed attempts (informational risk event; does not assume criminal intent).'
          : undefined
      }
    });

    if (shouldLock) {
      throw new AppError(423, 'DEVELOPER_ACCOUNT_LOCKED', 'Developer account locked after repeated failed verification attempts.');
    }
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid developer credentials.');
  }

  // Password matched — reset failure counters & issue short-lived PreAuthChallenge (NOT a session!)
  await prisma.developerUser.update({
    where: { id: dev.id },
    data: { failedLoginCount: 0, lockedUntil: null }
  });

  const rawChallengeToken = generateOpaqueToken(36);
  const expiresAt = new Date(Date.now() + env.PRE_AUTH_CHALLENGE_TTL_SECONDS * 1000);
  const deviceFingerprintHash = computeDeviceFingerprintHash(
    input.meta.ipAddress,
    input.meta.userAgent,
    input.meta.deviceHint
  );

  const challenge = await prisma.preAuthChallenge.create({
    data: {
      developerId: dev.id,
      challengeTokenHash: hashPreAuthChallenge(rawChallengeToken),
      ipAddress: input.meta.ipAddress,
      userAgent: input.meta.userAgent.slice(0, 512),
      deviceFingerprintHash,
      passwordVerifiedAt: now,
      expiresAt
    }
  });

  const requiredNextStages: string[] = [];
  if (dev.cameraRequired) requiredNextStages.push('CAMERA_QUALITY_VERIFICATION');
  if (dev.passkeyRequired) requiredNextStages.push('WEBAUTHN_PASSKEY');
  if (dev.mfaRequired) requiredNextStages.push('TOTP_MFA');

  const needsInitialEnrollment =
    (dev.passkeyRequired && dev.enrolledPasskeys === 0) ||
    (dev.mfaRequired && !dev.enrolledMfa);

  return {
    challengeId: challenge.id,
    challengeToken: rawChallengeToken,
    expiresAt: challenge.expiresAt.toISOString(),
    developer: {
      id: dev.id,
      email: dev.email,
      fullName: dev.fullName,
      role: dev.role
    },
    requiredNextStages,
    needsInitialEnrollment,
    passwordOnlyLoginPermitted: false
  };
}

/**
 * Step 6: Complete Multi-Stage Challenge and Issue Short-Lived Access Token + Rotating Refresh Token.
 * Strictly blocks password-only FULL_CONTROL sessions when camera/passkey/MFA stages are required!
 */
export async function completeChallengeAndCreateSession(input: {
  challengeToken: string;
  allowEnrollmentRestrictedSession?: boolean;
  meta: RequestMeta;
}) {
  const env = getEnv();
  const prisma = getPrisma();
  const tokenHash = hashPreAuthChallenge(input.challengeToken);

  const challenge = await prisma.preAuthChallenge.findUnique({
    where: { challengeTokenHash: tokenHash },
    include: { developer: true }
  });

  const now = new Date();
  if (!challenge || challenge.consumedAt || challenge.expiresAt <= now) {
    throw new AppError(401, 'INVALID_OR_EXPIRED_CHALLENGE', 'Pre-authentication challenge is invalid, expired, or already used.');
  }

  const dev = challenge.developer;
  if (!dev || dev.status !== 'ACTIVE') {
    throw new AppError(403, 'DEVELOPER_ACCOUNT_INACTIVE', 'Developer account is not active.');
  }

  const missingStages: string[] = [];
  if (!challenge.passwordVerifiedAt && !challenge.oidcVerifiedAt) missingStages.push('PRIMARY_AUTH');
  if (dev.cameraRequired && !challenge.cameraVerifiedAt) missingStages.push('CAMERA_QUALITY_VERIFICATION');
  if (dev.passkeyRequired && !challenge.passkeyVerifiedAt) missingStages.push('WEBAUTHN_PASSKEY');
  if (dev.mfaRequired && !challenge.mfaVerifiedAt) missingStages.push('TOTP_MFA');

  const needsInitialEnrollment =
    (dev.passkeyRequired && dev.enrolledPasskeys === 0) ||
    (dev.mfaRequired && !dev.enrolledMfa);

  let sessionScope: 'FULL_CONTROL' | 'ENROLLMENT_ONLY' = 'FULL_CONTROL';

  if (missingStages.length > 0) {
    if (input.allowEnrollmentRestrictedSession && needsInitialEnrollment && (challenge.passwordVerifiedAt || challenge.oidcVerifiedAt)) {
      sessionScope = 'ENROLLMENT_ONLY';
    } else {
      await recordAuthSecurityEvent({
        developerId: dev.id,
        attemptedEmail: dev.email,
        eventType: 'PASSWORD_ONLY_BYPASS_BLOCKED',
        severity: 'HIGH',
        riskScore: 65,
        meta: input.meta,
        details: { missingStages }
      });
      throw new AppError(
        403,
        'ADDITIONAL_VERIFICATION_REQUIRED',
        'Developer cannot access the central control plane through password-only authentication. Complete all required verification stages.',
        { missingStages, needsInitialEnrollment }
      );
    }
  }

  const rawRefreshToken = generateOpaqueToken(48);
  const refreshTokenHash = hashRefreshToken(rawRefreshToken);
  const tokenFamilyId = crypto.randomUUID();
  const refreshExpiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  const session = await prisma.$transaction(async (tx) => {
    await tx.preAuthChallenge.update({
      where: { id: challenge.id },
      data: { consumedAt: now }
    });

    await tx.developerUser.update({
      where: { id: dev.id },
      data: { lastLoginAt: now }
    });

    return tx.developerSession.create({
      data: {
        developerId: dev.id,
        tokenFamilyId,
        refreshTokenHash,
        deviceFingerprintHash: challenge.deviceFingerprintHash,
        ipAddress: input.meta.ipAddress,
        userAgent: input.meta.userAgent.slice(0, 512),
        riskScore: 0,
        sessionScope,
        cameraVerifiedAt: challenge.cameraVerifiedAt,
        passkeyVerifiedAt: challenge.passkeyVerifiedAt,
        mfaVerifiedAt: challenge.mfaVerifiedAt,
        lastReauthAt: now,
        expiresAt: refreshExpiresAt
      }
    });
  });

  const amr: string[] = [];
  if (challenge.passwordVerifiedAt) amr.push('pwd');
  if (challenge.oidcVerifiedAt) amr.push('oidc');
  if (challenge.cameraVerifiedAt) amr.push('camera_quality');
  if (challenge.passkeyVerifiedAt) amr.push('webauthn');
  if (challenge.mfaVerifiedAt) amr.push('totp');
  if (sessionScope === 'ENROLLMENT_ONLY') amr.push('enrollment_restricted');

  const accessToken = signAccessToken({
    sub: dev.id,
    sid: session.id,
    email: dev.email,
    role: dev.role,
    scope: sessionScope,
    amr
  });

  return {
    accessToken,
    refreshToken: rawRefreshToken,
    expiresInSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    sessionScope,
    sessionId: session.id,
    developer: {
      id: dev.id,
      email: dev.email,
      fullName: dev.fullName,
      role: dev.role,
      status: dev.status
    }
  };
}

/**
 * Refresh Token Rotation with Reuse Detection.
 * If an already-rotated/revoked refresh token is presented, revokes the ENTIRE token family immediately!
 */
export async function rotateRefreshSession(rawRefreshToken: string, meta: RequestMeta) {
  if (!rawRefreshToken) {
    throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Refresh token cookie is required.');
  }

  const env = getEnv();
  const prisma = getPrisma();
  const digest = hashRefreshToken(rawRefreshToken);

  const existing = await prisma.developerSession.findUnique({
    where: { refreshTokenHash: digest },
    include: { developer: true }
  });

  if (!existing) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid.');
  }

  const now = new Date();
  // REUSE ATTACK DETECTION: presenting a token that was ALREADY rotated or revoked compromises the whole family!
  if (existing.revokedAt || existing.rotatedToSessionId) {
    await prisma.developerSession.updateMany({
      where: { tokenFamilyId: existing.tokenFamilyId, revokedAt: null },
      data: { revokedAt: now, revokedReason: 'REFRESH_TOKEN_REUSE_DETECTED' }
    });
    await recordAuthSecurityEvent({
      developerId: existing.developerId,
      attemptedEmail: existing.developer.email,
      eventType: 'REFRESH_TOKEN_REUSE_DETECTED',
      severity: 'CRITICAL',
      riskScore: 95,
      meta,
      details: { tokenFamilyId: existing.tokenFamilyId, replayedSessionId: existing.id }
    });
    throw new AppError(
      401,
      'SESSION_COMPROMISED_FAMILY_REVOKED',
      'Refresh token replay detected. All sessions in this token family have been immediately revoked.'
    );
  }

  if (existing.expiresAt <= now) {
    throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Developer session has expired. Please authenticate again.');
  }

  if (existing.developer.status !== 'ACTIVE') {
    throw new AppError(403, 'DEVELOPER_ACCOUNT_INACTIVE', 'Developer account is not active.');
  }

  const nextRawRefresh = generateOpaqueToken(48);
  const nextRefreshHash = hashRefreshToken(nextRawRefresh);
  const nextExpiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  const rotated = await prisma.$transaction(async (tx) => {
    const nextSession = await tx.developerSession.create({
      data: {
        developerId: existing.developerId,
        tokenFamilyId: existing.tokenFamilyId,
        refreshTokenHash: nextRefreshHash,
        deviceFingerprintHash: existing.deviceFingerprintHash,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent.slice(0, 512),
        riskScore: existing.riskScore,
        sessionScope: existing.sessionScope,
        cameraVerifiedAt: existing.cameraVerifiedAt,
        passkeyVerifiedAt: existing.passkeyVerifiedAt,
        mfaVerifiedAt: existing.mfaVerifiedAt,
        lastReauthAt: existing.lastReauthAt,
        expiresAt: nextExpiresAt
      }
    });

    await tx.developerSession.update({
      where: { id: existing.id },
      data: {
        revokedAt: now,
        revokedReason: 'ROTATED',
        rotatedToSessionId: nextSession.id
      }
    });

    return nextSession;
  });

  const scope = rotated.sessionScope === 'ENROLLMENT_ONLY' ? 'ENROLLMENT_ONLY' : 'FULL_CONTROL';
  const accessToken = signAccessToken({
    sub: existing.developer.id,
    sid: rotated.id,
    email: existing.developer.email,
    role: existing.developer.role,
    scope,
    amr: scope === 'ENROLLMENT_ONLY' ? ['pwd', 'enrollment_restricted'] : ['pwd', 'camera_quality', 'webauthn', 'totp']
  });

  return {
    accessToken,
    refreshToken: nextRawRefresh,
    expiresInSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    sessionScope: scope,
    sessionId: rotated.id
  };
}

export async function listDeveloperSessions(developerId: string) {
  const prisma = getPrisma();
  return prisma.developerSession.findMany({
    where: { developerId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      tokenFamilyId: true,
      ipAddress: true,
      userAgent: true,
      sessionScope: true,
      riskScore: true,
      lastReauthAt: true,
      expiresAt: true,
      createdAt: true
    }
  });
}

export async function revokeDeveloperSession(input: {
  developerId: string;
  targetSessionId: string;
  reason: string;
}) {
  const prisma = getPrisma();
  const target = await prisma.developerSession.findUnique({ where: { id: input.targetSessionId } });
  if (!target || target.developerId !== input.developerId) {
    throw new AppError(404, 'SESSION_NOT_FOUND', 'Session not found for this developer.');
  }
  await prisma.developerSession.update({
    where: { id: target.id },
    data: { revokedAt: new Date(), revokedReason: input.reason }
  });
  return { revokedSessionId: target.id };
}

export async function revokeAllDeveloperSessions(developerId: string, reason: string, exceptSessionId?: string) {
  const prisma = getPrisma();
  const res = await prisma.developerSession.updateMany({
    where: {
      developerId,
      revokedAt: null,
      ...(exceptSessionId ? { id: { not: exceptSessionId } } : {})
    },
    data: { revokedAt: new Date(), revokedReason: reason }
  });
  return { revokedCount: res.count };
}

export async function changeDeveloperPassword(input: {
  developerId: string;
  currentSessionId: string;
  currentPassword: string;
  newPassword: string;
  meta: RequestMeta;
}) {
  const prisma = getPrisma();
  const dev = await prisma.developerUser.findUnique({ where: { id: input.developerId } });
  if (!dev) throw new AppError(404, 'DEVELOPER_NOT_FOUND', 'Developer account not found.');

  const currentValid = await verifyPasswordArgon2id(input.currentPassword, dev.passwordHash);
  if (!currentValid) {
    throw new AppError(401, 'INVALID_CURRENT_PASSWORD', 'Current password verification failed.');
  }

  const strength = validateDeveloperPasswordStrength(input.newPassword, dev.email);
  if (!strength.valid) {
    throw new AppError(400, 'WEAK_PASSWORD', strength.reason || 'New password does not meet strength requirements.');
  }

  const nextHash = await hashPasswordArgon2id(input.newPassword);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.developerUser.update({
      where: { id: dev.id },
      data: { passwordHash: nextHash, passwordChangedAt: now }
    });
    await tx.developerSession.updateMany({
      where: { developerId: dev.id, id: { not: input.currentSessionId }, revokedAt: null },
      data: { revokedAt: now, revokedReason: 'PASSWORD_CHANGED' }
    });
    await tx.authSecurityEvent.create({
      data: {
        developerId: dev.id,
        attemptedEmail: dev.email,
        eventType: 'DEVELOPER_PASSWORD_CHANGED',
        severity: 'MEDIUM',
        riskScore: 0,
        ipAddress: input.meta.ipAddress,
        userAgent: input.meta.userAgent.slice(0, 512)
      }
    });
  });

  return { passwordChangedAt: now.toISOString(), otherSessionsRevoked: true };
}

export async function reauthenticateSessionWithPassword(input: {
  developerId: string;
  sessionId: string;
  password: string;
}) {
  const prisma = getPrisma();
  const dev = await prisma.developerUser.findUnique({ where: { id: input.developerId } });
  if (!dev) throw new AppError(404, 'DEVELOPER_NOT_FOUND', 'Developer not found.');
  const ok = await verifyPasswordArgon2id(input.password, dev.passwordHash);
  if (!ok) {
    throw new AppError(401, 'REAUTH_FAILED', 'Reauthentication failed.');
  }
  const now = new Date();
  await prisma.developerSession.update({
    where: { id: input.sessionId },
    data: { lastReauthAt: now }
  });
  return { reauthenticatedAt: now.toISOString() };
}

/**
 * Single-use Emergency Recovery Procedure:
 * Consumes one unused recovery code, unlocks a locked developer identity, rotates password,
 * and revokes all active sessions so attacker sessions cannot persist.
 */
export async function executeEmergencyRecovery(input: {
  email: string;
  recoveryCode: string;
  newPassword: string;
  meta: RequestMeta;
}) {
  const prisma = getPrisma();
  const email = input.email.trim().toLowerCase();
  const dev = await prisma.developerUser.findUnique({ where: { email } });
  if (!dev || dev.status === 'REVOKED' || dev.status === 'SUSPENDED') {
    await dummyArgon2idVerify(input.recoveryCode);
    throw new AppError(401, 'INVALID_RECOVERY_CREDENTIAL', 'Emergency recovery verification failed.');
  }

  const strength = validateDeveloperPasswordStrength(input.newPassword, email);
  if (!strength.valid) {
    throw new AppError(400, 'WEAK_PASSWORD', strength.reason || 'Replacement password does not meet policy.');
  }

  const candidateHash = hashRecoveryCode(input.recoveryCode);
  const unusedCodes = await prisma.developerRecoveryCode.findMany({
    where: { developerId: dev.id, usedAt: null }
  });

  const matched = unusedCodes.find((c) => timingSafeEqualString(c.codeHash, candidateHash));
  if (!matched) {
    await recordAuthSecurityEvent({
      developerId: dev.id,
      attemptedEmail: email,
      eventType: 'EMERGENCY_RECOVERY_FAILED',
      severity: 'CRITICAL',
      riskScore: 85,
      meta: input.meta
    });
    throw new AppError(401, 'INVALID_RECOVERY_CREDENTIAL', 'Emergency recovery verification failed.');
  }

  const nextHash = await hashPasswordArgon2id(input.newPassword);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.developerRecoveryCode.update({
      where: { id: matched.id },
      data: { usedAt: now }
    });
    await tx.developerUser.update({
      where: { id: dev.id },
      data: {
        passwordHash: nextHash,
        passwordChangedAt: now,
        status: 'ACTIVE',
        failedLoginCount: 0,
        lockedUntil: null
      }
    });
    await tx.developerSession.updateMany({
      where: { developerId: dev.id, revokedAt: null },
      data: { revokedAt: now, revokedReason: 'EMERGENCY_RECOVERY_EXECUTED' }
    });
    await tx.authSecurityEvent.create({
      data: {
        developerId: dev.id,
        attemptedEmail: email,
        eventType: 'EMERGENCY_RECOVERY_COMPLETED',
        severity: 'CRITICAL',
        riskScore: 40,
        ipAddress: input.meta.ipAddress,
        userAgent: input.meta.userAgent.slice(0, 512),
        detailsJson: { remainingUnusedCodes: Math.max(0, unusedCodes.length - 1) }
      }
    });
  });

  return {
    recovered: true,
    allPriorSessionsRevoked: true,
    remainingRecoveryCodes: Math.max(0, unusedCodes.length - 1)
  };
}

export async function listDeveloperIdentities() {
  const prisma = getPrisma();
  return prisma.developerUser.findMany({
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      status: true,
      mfaRequired: true,
      passkeyRequired: true,
      cameraRequired: true,
      enrolledPasskeys: true,
      enrolledMfa: true,
      lastLoginAt: true,
      createdAt: true
    }
  });
}

export async function listAuthSecurityEvents(limit = 50) {
  const prisma = getPrisma();
  return prisma.authSecurityEvent.findMany({
    orderBy: { createdAt: 'desc' },
    take: Math.min(200, Math.max(1, limit))
  });
}

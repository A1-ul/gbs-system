import type { Request, Response, NextFunction } from 'express';
import type { DeveloperRole } from '@prisma/client';
import { verifyAccessToken, type AccessTokenClaims } from '../core/crypto/tokens';
import { getPrisma } from '../core/database/prisma';
import { AppError } from '../core/errors/AppError';
import { getEnv } from '../config/env';

export interface AuthenticatedDeveloperContext {
  id: string;
  email: string;
  fullName: string;
  role: DeveloperRole;
  sessionId: string;
  tokenFamilyId: string;
  sessionScope: 'FULL_CONTROL' | 'ENROLLMENT_ONLY';
  lastReauthAt: Date;
  claims: AccessTokenClaims;
}

declare global {
  namespace Express {
    interface Request {
      developer?: AuthenticatedDeveloperContext;
    }
  }
}

export async function requireDeveloperAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = String(req.headers.authorization || '');
    if (!authHeader.startsWith('Bearer ')) {
      throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'Developer access token is required.');
    }
    const rawJwt = authHeader.slice(7).trim();
    const claims = verifyAccessToken(rawJwt);
    if (!claims) {
      throw new AppError(401, 'INVALID_OR_EXPIRED_TOKEN', 'Developer access token is invalid or expired.');
    }

    const prisma = getPrisma();
    const session = await prisma.developerSession.findUnique({
      where: { id: claims.sid },
      include: {
        developer: {
          select: { id: true, email: true, fullName: true, role: true, status: true }
        }
      }
    });

    const now = new Date();
    if (!session || session.revokedAt || session.expiresAt <= now) {
      throw new AppError(401, 'SESSION_REVOKED_OR_EXPIRED', 'Developer session has been revoked or expired.');
    }
    if (!session.developer || session.developer.id !== claims.sub || session.developer.status !== 'ACTIVE') {
      throw new AppError(403, 'DEVELOPER_ACCOUNT_INACTIVE', 'Developer identity is locked, suspended, or revoked.');
    }

    req.developer = {
      id: session.developer.id,
      email: session.developer.email,
      fullName: session.developer.fullName,
      role: session.developer.role,
      sessionId: session.id,
      tokenFamilyId: session.tokenFamilyId,
      sessionScope: session.sessionScope === 'ENROLLMENT_ONLY' ? 'ENROLLMENT_ONLY' : 'FULL_CONTROL',
      lastReauthAt: session.lastReauthAt,
      claims
    };

    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireFullControlSession(req: Request, _res: Response, next: NextFunction): void {
  if (!req.developer) {
    return next(new AppError(401, 'AUTHENTICATION_REQUIRED', 'Authentication required.'));
  }
  if (req.developer.sessionScope !== 'FULL_CONTROL') {
    return next(
      new AppError(
        403,
        'ENROLLMENT_COMPLETION_REQUIRED',
        'Session is restricted to security enrollment only. Complete camera, passkey, and MFA verification first.'
      )
    );
  }
  return next();
}

export function requireDeveloperRoles(...allowedRoles: DeveloperRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.developer) {
      return next(new AppError(401, 'AUTHENTICATION_REQUIRED', 'Authentication required.'));
    }
    if (!allowedRoles.includes(req.developer.role)) {
      return next(
        new AppError(
          403,
          'INSUFFICIENT_DEVELOPER_PRIVILEGES',
          `Role '${req.developer.role}' is not authorised for this operation.`
        )
      );
    }
    return next();
  };
}

export function requireFreshReauth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.developer) {
    return next(new AppError(401, 'AUTHENTICATION_REQUIRED', 'Authentication required.'));
  }
  const env = getEnv();
  const ageMs = Date.now() - req.developer.lastReauthAt.getTime();
  if (ageMs > env.REAUTH_WINDOW_SECONDS * 1000) {
    return next(
      new AppError(
        403,
        'FRESH_REAUTHENTICATION_REQUIRED',
        'This sensitive operation requires fresh reauthentication within the last 5 minutes.'
      )
    );
  }
  return next();
}

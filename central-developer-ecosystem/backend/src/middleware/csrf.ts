import type { Request, Response, NextFunction } from 'express';
import { generateOpaqueToken, timingSafeEqualString } from '../core/crypto/tokens';
import { getEnv } from '../config/env';
import { AppError } from '../core/errors/AppError';

export const CSRF_COOKIE_NAME = 'gbs_central_csrf';
export const REFRESH_COOKIE_NAME = 'gbs_central_refresh';

export function setAuthCookies(res: Response, refreshToken: string): string {
  const env = getEnv();
  const csrfToken = generateOpaqueToken(32);
  const maxAgeMs = env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/api/v1/identity',
    maxAge: maxAgeMs
  });

  // Double-submit CSRF cookie (readable by same-origin frontend to echo via X-CSRF-Token header)
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/',
    maxAge: maxAgeMs
  });

  return csrfToken;
}

export function clearAuthCookies(res: Response): void {
  const env = getEnv();
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/api/v1/identity'
  });
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/'
  });
}

/**
 * Enforces double-submit CSRF verification on cookie-authenticated mutations.
 */
export function requireCsrfToken(req: Request, _res: Response, next: NextFunction): void {
  const cookieToken = String(req.cookies?.[CSRF_COOKIE_NAME] || '');
  const headerToken = String(req.headers['x-csrf-token'] || '');
  if (!cookieToken || !headerToken || !timingSafeEqualString(cookieToken, headerToken)) {
    return next(new AppError(403, 'CSRF_VALIDATION_FAILED', 'Invalid or missing CSRF verification token.'));
  }
  return next();
}

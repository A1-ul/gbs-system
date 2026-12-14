import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { getEnv } from '../../config/env';
import type { DeveloperRole } from '@prisma/client';

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  email: string;
  role: DeveloperRole;
  scope: 'FULL_CONTROL' | 'ENROLLMENT_ONLY';
  amr: string[];
  iat?: number;
  exp?: number;
  iss?: string;
  aud?: string;
}

const ISSUER = 'gbs-central-control-plane';
const AUDIENCE = 'gbs-central-api';

export function signAccessToken(claims: Omit<AccessTokenClaims, 'iat' | 'exp' | 'iss' | 'aud'>): string {
  const env = getEnv();
  return jwt.sign(claims, env.SESSION_JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    issuer: ISSUER,
    audience: AUDIENCE
  });
}

export function verifyAccessToken(token: string): AccessTokenClaims | null {
  try {
    const env = getEnv();
    const decoded = jwt.verify(token, env.SESSION_JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE
    });
    if (typeof decoded === 'string' || !decoded || typeof decoded !== 'object') return null;
    const obj = decoded as Record<string, unknown>;
    if (!obj.sub || !obj.sid || !obj.role) return null;
    return obj as unknown as AccessTokenClaims;
  } catch {
    return null;
  }
}

export function generateOpaqueToken(bytes = 48): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashRefreshToken(rawToken: string): string {
  const env = getEnv();
  return crypto.createHmac('sha256', env.REFRESH_TOKEN_PEPPER).update(rawToken).digest('hex');
}

export function hashPreAuthChallenge(rawToken: string): string {
  const env = getEnv();
  return crypto.createHmac('sha256', env.SESSION_JWT_SECRET).update(`preauth:${rawToken}`).digest('hex');
}

export function hashRecoveryCode(rawCode: string): string {
  const env = getEnv();
  const normalized = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHmac('sha256', env.RECOVERY_CODE_PEPPER).update(normalized).digest('hex');
}

export function generateRecoveryCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const hex = crypto.randomBytes(8).toString('hex').toUpperCase();
    codes.push(`${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`);
  }
  return codes;
}

export function computeDeviceFingerprintHash(ip: string, userAgent: string, clientDeviceHint = ''): string {
  return crypto
    .createHash('sha256')
    .update(`${String(userAgent || '').slice(0, 256)}|${String(clientDeviceHint || '').slice(0, 128)}|${String(ip || '').slice(0, 64)}`)
    .digest('hex');
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

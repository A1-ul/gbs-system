import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { getPrisma } from '../core/database/prisma';
import { decryptSecretAtRest } from '../core/crypto/encryption';
import { timingSafeEqualString } from '../core/crypto/tokens';
import { AppError } from '../core/errors/AppError';
import { recordAndEvaluateSecurityIncident } from '../modules/soc/soc.service';

export interface AuthenticatedSystemContext {
  systemId: string;
  systemCode: string;
  serviceIdentity: string;
  keyId: string;
  scopes: string[];
}

declare global {
  namespace Express {
    interface Request {
      registeredSystem?: AuthenticatedSystemContext;
    }
  }
}

const MAX_CLOCK_SKEW_MS = 120 * 1000;

export function buildServiceCanonicalString(params: {
  method: string;
  path: string;
  timestamp: string;
  nonce: string;
  bodyRaw: string;
}): string {
  const bodyHash = crypto.createHash('sha256').update(params.bodyRaw, 'utf8').digest('hex');
  return `${params.method.toUpperCase()}\n${params.path}\n${params.timestamp}\n${params.nonce}\n${bodyHash}`;
}

/**
 * Independent service-to-service zero-trust authenticator for Layer B -> Layer A calls.
 * Never trusts an API request merely because it claims to originate from another GBS product!
 */
export function requireAuthenticatedSystem(requiredScope?: string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const systemCode = String(req.headers['x-gbs-system-code'] || '').trim().toUpperCase();
      const keyId = String(req.headers['x-gbs-key-id'] || '').trim();
      const timestamp = String(req.headers['x-gbs-timestamp'] || '').trim();
      const nonce = String(req.headers['x-gbs-nonce'] || '').trim();
      const signature = String(req.headers['x-gbs-signature'] || '').trim();

      if (!systemCode || !keyId || !timestamp || !nonce || !signature) {
        throw new AppError(401, 'SYSTEM_AUTH_HEADERS_REQUIRED', 'Signed GBS system authentication headers are required.');
      }

      const tsMs = Number(timestamp);
      if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > MAX_CLOCK_SKEW_MS) {
        throw new AppError(401, 'SYSTEM_SIGNATURE_TIMESTAMP_EXPIRED', 'Request timestamp is outside the allowed 120-second window.');
      }

      if (nonce.length < 16 || nonce.length > 128) {
        throw new AppError(401, 'INVALID_SYSTEM_NONCE', 'Request nonce must be 16-128 characters.');
      }

      const prisma = getPrisma();
      const cred = await prisma.systemCredential.findUnique({
        where: { keyId },
        include: { system: true }
      });

      const now = new Date();
      if (!cred || cred.status === 'REVOKED' || cred.revokedAt || (cred.expiresAt && cred.expiresAt <= now)) {
        throw new AppError(401, 'SYSTEM_CREDENTIAL_INVALID', 'Service credential is invalid, expired, or revoked.');
      }

      if (!cred.system || cred.system.systemCode !== systemCode) {
        await recordAndEvaluateSecurityIncident({
          systemId: cred.system?.id || null,
          protectedAccountRef: `service_key:${keyId}`,
          eventType: 'CREDENTIAL_MISUSE',
          requestedSeverity: 'CRITICAL',
          ipAddress: req.ip || 'unknown',
          deviceSummary: String(req.headers['user-agent'] || 'Unknown service client'),
          detectionReason: `Service credential '${keyId}' claimed spoofed systemCode '${systemCode}'.`,
          metadata: { claimedSystemCode: systemCode, keyId }
        }).catch(() => { });
        throw new AppError(403, 'SYSTEM_IDENTITY_MISMATCH', 'Service credential does not match claimed systemCode.');
      }

      if (cred.system.verificationStatus !== 'VERIFIED') {
        throw new AppError(
          403,
          'SYSTEM_NOT_VERIFIED',
          `System '${systemCode}' status is '${cred.system.verificationStatus}'. Only VERIFIED systems may connect.`
        );
      }

      if (requiredScope && !cred.scopes.includes(requiredScope) && !cred.scopes.includes('*')) {
        throw new AppError(403, 'SYSTEM_SCOPE_DENIED', `Service credential lacks required scope '${requiredScope}'.`);
      }

      const signingSecret = decryptSecretAtRest(
        { ciphertext: cred.encryptedSecret, iv: cred.iv, authTag: cred.authTag },
        `sys_cred:${cred.keyId}`
      );

      const bodyRaw = req.body && Object.keys(req.body).length > 0 ? JSON.stringify(req.body) : '';
      const canonical = buildServiceCanonicalString({
        method: req.method,
        path: req.originalUrl.split('?')[0],
        timestamp,
        nonce,
        bodyRaw
      });
      const expectedSig = crypto.createHmac('sha256', signingSecret).update(canonical, 'utf8').digest('hex');

      if (!timingSafeEqualString(signature, expectedSig)) {
        await recordAndEvaluateSecurityIncident({
          systemId: cred.system.id,
          protectedAccountRef: `service_key:${keyId}`,
          eventType: 'CREDENTIAL_MISUSE',
          requestedSeverity: 'HIGH',
          ipAddress: req.ip || 'unknown',
          deviceSummary: String(req.headers['user-agent'] || 'Unknown service client'),
          detectionReason: `HMAC-SHA256 service request signature mismatch for ${systemCode}.`,
          metadata: { systemCode, path: req.originalUrl.split('?')[0] }
        }).catch(() => { });
        throw new AppError(401, 'SYSTEM_SIGNATURE_INVALID', 'HMAC service request signature verification failed.');
      }

      // Single-use nonce replay guard
      const nonceHash = crypto.createHash('sha256').update(`${cred.systemId}:${nonce}`).digest('hex');
      try {
        await prisma.systemSignedRequestNonce.create({
          data: {
            systemId: cred.systemId,
            nonceHash,
            expiresAt: new Date(Date.now() + MAX_CLOCK_SKEW_MS * 2)
          }
        });
      } catch {
        await recordAndEvaluateSecurityIncident({
          systemId: cred.system.id,
          protectedAccountRef: `service_key:${keyId}`,
          eventType: 'COMMAND_FORGERY',
          requestedSeverity: 'CRITICAL',
          ipAddress: req.ip || 'unknown',
          deviceSummary: String(req.headers['user-agent'] || 'Unknown service client'),
          detectionReason: `Replayed service-to-service signed request nonce intercepted for ${systemCode}.`,
          metadata: { systemCode, path: req.originalUrl.split('?')[0] }
        }).catch(() => { });
        throw new AppError(409, 'SYSTEM_REQUEST_REPLAY_DETECTED', 'Duplicate request nonce rejected (replay protection).');
      }

      await prisma.systemCredential.update({
        where: { id: cred.id },
        data: { lastUsedAt: now }
      }).catch(() => { });

      req.registeredSystem = {
        systemId: cred.system.id,
        systemCode: cred.system.systemCode,
        serviceIdentity: cred.system.serviceIdentity,
        keyId: cred.keyId,
        scopes: cred.scopes
      };
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

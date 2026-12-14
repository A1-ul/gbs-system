import crypto from 'crypto';
import { canonicalJsonStringify } from './canonical';

export type GbsLicenseStatus = 'ACTIVE' | 'GRACE_PERIOD' | 'SUSPENDED' | 'REVOKED' | 'EXPIRED';

export interface GbsLicenseCertificatePayload {
  licenseId: string;
  licenseSerial: string;
  systemCode: string;
  tenantId: string;
  tenantUid?: string;
  tenantLegalName: string;
  approvedLogoUrl?: string | null;
  countryCode?: string;
  licenseType?: string;
  subscriptionRef?: string;
  gbsAttribution?: string;
  tierCode: string;
  currency: string;
  maxUsers?: number | null;
  maxStudents?: number | null;
  modulesEnabled: string[];
  status: GbsLicenseStatus;
  issuedAt: string; // ISO-8601 UTC
  validFrom: string; // ISO-8601 UTC
  expiresAt: string; // ISO-8601 UTC
  graceEndsAt?: string | null; // ISO-8601 UTC
}

export interface SignedGbsLicenseEnvelope {
  algorithm: 'Ed25519';
  keyId: string;
  payload: GbsLicenseCertificatePayload;
  signatureBase64: string;
}

export interface VerifyLicenseOptions {
  controlPlanePublicKeyPem: string;
  expectedSystemCode: string;
  expectedTenantId: string;
  revokedLicenseIds?: ReadonlySet<string> | readonly string[];
  nowMs?: number;
}

export type VerifyLicenseResult =
  | {
      valid: true;
      inGracePeriod: boolean;
      daysRemaining: number;
      payload: GbsLicenseCertificatePayload;
    }
  | {
      valid: false;
      code: string;
      message: string;
    };

/**
 * Signs a GBS tenant license certificate with the Layer A Ed25519 license signing key.
 */
export function signGbsLicenseCertificate(
  payload: GbsLicenseCertificatePayload,
  privateKeyPem: string,
  keyId: string
): SignedGbsLicenseEnvelope {
  const canonical = canonicalJsonStringify(payload);
  const sig = crypto.sign(null, Buffer.from(canonical, 'utf8'), crypto.createPrivateKey(privateKeyPem));
  return {
    algorithm: 'Ed25519',
    keyId,
    payload,
    signatureBase64: sig.toString('base64')
  };
}

/**
 * Offline-capable cryptographic license certificate verifier for Layer B GBS operational systems.
 * Allows operational systems (School, Hospital, Exam, Loan, Police, etc.) to keep serving active
 * verified tenants seamlessly even if the Central Control Plane is temporarily unreachable.
 */
export function verifySignedGbsLicense(
  envelope: SignedGbsLicenseEnvelope,
  options: VerifyLicenseOptions
): VerifyLicenseResult {
  if (!envelope || envelope.algorithm !== 'Ed25519' || !envelope.payload || !envelope.signatureBase64) {
    return { valid: false, code: 'MALFORMED_LICENSE_ENVELOPE', message: 'License certificate must use Ed25519 with payload and signatureBase64.' };
  }

  const p = envelope.payload;
  let publicKey: crypto.KeyObject;
  try {
    publicKey = crypto.createPublicKey(options.controlPlanePublicKeyPem);
    if (publicKey.asymmetricKeyType !== 'ed25519') {
      return { valid: false, code: 'INVALID_LICENSE_KEY_TYPE', message: 'License verification public key must be Ed25519.' };
    }
  } catch {
    return { valid: false, code: 'INVALID_LICENSE_KEY', message: 'Invalid Ed25519 license public key PEM.' };
  }

  const canonical = canonicalJsonStringify(p);
  let sigValid = false;
  try {
    sigValid = crypto.verify(
      null,
      Buffer.from(canonical, 'utf8'),
      publicKey,
      Buffer.from(envelope.signatureBase64, 'base64')
    );
  } catch {
    sigValid = false;
  }

  if (!sigValid) {
    return { valid: false, code: 'LICENSE_SIGNATURE_INVALID', message: 'Cryptographic license signature verification failed.' };
  }

  // Scope binding checks
  if (p.systemCode.trim().toUpperCase() !== options.expectedSystemCode.trim().toUpperCase()) {
    return { valid: false, code: 'LICENSE_SYSTEM_MISMATCH', message: 'License was not issued for this GBS product.' };
  }
  if (p.tenantId !== options.expectedTenantId) {
    return { valid: false, code: 'LICENSE_TENANT_MISMATCH', message: 'License was not issued for this tenant.' };
  }

  // Local cached revocation list check
  if (options.revokedLicenseIds) {
    const revoked = Array.isArray(options.revokedLicenseIds)
      ? options.revokedLicenseIds.includes(p.licenseId)
      : (options.revokedLicenseIds as ReadonlySet<string>).has(p.licenseId);
    if (revoked) {
      return { valid: false, code: 'LICENSE_REVOKED_LOCALLY', message: 'License has been revoked.' };
    }
  }

  if (p.status === 'REVOKED' || p.status === 'SUSPENDED' || p.status === 'EXPIRED') {
    return { valid: false, code: `LICENSE_${p.status}`, message: `License status is ${p.status}.` };
  }

  const nowMs = options.nowMs ?? Date.now();
  const validFromMs = Date.parse(p.validFrom);
  const expiresAtMs = Date.parse(p.expiresAt);
  const graceEndsMs = p.graceEndsAt ? Date.parse(p.graceEndsAt) : expiresAtMs;

  if (!Number.isFinite(validFromMs) || !Number.isFinite(expiresAtMs)) {
    return { valid: false, code: 'INVALID_LICENSE_DATES', message: 'License validity dates are malformed.' };
  }
  if (nowMs < validFromMs) {
    return { valid: false, code: 'LICENSE_NOT_YET_VALID', message: 'License validity window has not yet started.' };
  }

  if (nowMs > expiresAtMs) {
    if (Number.isFinite(graceEndsMs) && nowMs <= graceEndsMs) {
      const daysRemaining = Math.max(0, Math.ceil((graceEndsMs - nowMs) / (24 * 60 * 60 * 1000)));
      return { valid: true, inGracePeriod: true, daysRemaining, payload: p };
    }
    return { valid: false, code: 'LICENSE_EXPIRED', message: 'License certificate has expired.' };
  }

  const daysRemaining = Math.max(0, Math.ceil((expiresAtMs - nowMs) / (24 * 60 * 60 * 1000)));
  return { valid: true, inGracePeriod: p.status === 'GRACE_PERIOD', daysRemaining, payload: p };
}

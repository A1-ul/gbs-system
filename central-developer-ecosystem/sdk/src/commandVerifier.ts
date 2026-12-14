import crypto from 'crypto';
import { canonicalJsonStringify } from './canonical';

/**
 * Exhaustive allowlist of permitted Layer A -> Layer B tenant/product lifecycle operations.
 * Arbitrary SQL, ad-hoc schema queries, and unrestricted shell commands are strictly forbidden.
 */
export const ALLOWED_GBS_LIFECYCLE_COMMANDS = [
  'LOCK',
  'UNLOCK',
  'SUSPEND',
  'REACTIVATE',
  'RENEW',
  'CHANGE_LICENSE',
  'REVOKE_LICENSE',
  'APPROVE',
  'REJECT',
  'REQUEST_CORRECTIONS',
  'REQUEST_MAINTENANCE',
  'REVOKE_SESSION',
  'REVOKE_INTEGRATION_CREDENTIAL',
  'INITIATE_CONTROLLED_DELETION'
] as const;

export type GbsLifecycleCommandOperation = (typeof ALLOWED_GBS_LIFECYCLE_COMMANDS)[number];

const ALLOWED_COMMAND_SET = new Set<string>(ALLOWED_GBS_LIFECYCLE_COMMANDS);

export interface SignedCentralCommandPayload {
  commandId: string;
  systemId?: string;
  systemCode: string;
  tenantId: string;
  tenantUid?: string;
  operation: GbsLifecycleCommandOperation;
  permissionScope?: string;
  idempotencyKey: string;
  nonce: string;
  issuedAt: string; // ISO-8601 UTC
  expiresAt: string; // ISO-8601 UTC
  actorId: string;
  approvalRef?: string | null;
  reason?: string | null;
  parameters: Record<string, unknown>;
}

export interface SignedCentralCommandEnvelope {
  algorithm: 'Ed25519';
  keyId: string;
  payload: SignedCentralCommandPayload;
  signatureBase64: string;
}

export interface CommandNonceStore {
  /**
   * Atomically records a command nonce if unseen.
   * Returns true if newly recorded (valid first use), or false if already seen (replay).
   */
  consumeOnce(nonceKey: string, expiresAtMs: number): Promise<boolean> | boolean;
}

export class InMemoryCommandNonceStore implements CommandNonceStore {
  private readonly seen = new Map<string, number>();

  consumeOnce(nonceKey: string, expiresAtMs: number): boolean {
    const now = Date.now();
    // Opportunistic expired cleanup
    if (this.seen.size > 5000) {
      for (const [k, exp] of this.seen.entries()) {
        if (exp <= now) this.seen.delete(k);
      }
    }
    const existing = this.seen.get(nonceKey);
    if (existing !== undefined && existing > now) {
      return false;
    }
    this.seen.set(nonceKey, expiresAtMs);
    return true;
  }
}

export interface VerifyCentralCommandOptions {
  controlPlanePublicKeyPem: string;
  expectedSystemCode: string;
  expectedTenantId?: string;
  nonceStore: CommandNonceStore;
  nowMs?: number;
  maxClockSkewMs?: number;
  maxCommandTtlMs?: number;
}

export type VerifyCentralCommandResult =
  | { valid: true; payload: SignedCentralCommandPayload }
  | { valid: false; code: string; message: string };

/**
 * Signs a structured GBS lifecycle command envelope with the Control Plane Ed25519 private key.
 */
export function signCentralCommand(
  payload: SignedCentralCommandPayload,
  privateKeyPem: string,
  keyId: string
): SignedCentralCommandEnvelope {
  if (!ALLOWED_COMMAND_SET.has(payload.operation)) {
    throw new Error(`Disallowed lifecycle command operation: ${String(payload.operation)}`);
  }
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
 * Verifies an incoming Layer A -> Layer B signed command before a GBS product executes any tenant state change.
 * Enforces Ed25519 authenticity, strict operation allowlist, system & tenant scope, TTL, and single-use nonce replay guard.
 */
export async function verifySignedCentralCommand(
  envelope: SignedCentralCommandEnvelope,
  options: VerifyCentralCommandOptions
): Promise<VerifyCentralCommandResult> {
  if (!envelope || envelope.algorithm !== 'Ed25519' || !envelope.payload || !envelope.signatureBase64) {
    return { valid: false, code: 'MALFORMED_COMMAND_ENVELOPE', message: 'Command envelope must specify Ed25519, payload, and signatureBase64.' };
  }

  const p = envelope.payload;
  if (!p.commandId || !p.systemCode || !p.tenantId || !p.operation || !p.idempotencyKey || !p.nonce || !p.issuedAt || !p.expiresAt || !p.actorId) {
    return { valid: false, code: 'MISSING_COMMAND_FIELDS', message: 'Required signed command fields are missing.' };
  }

  if (p.nonce.length < 16 || p.nonce.length > 128) {
    return { valid: false, code: 'INVALID_COMMAND_NONCE', message: 'Command nonce must be between 16 and 128 characters.' };
  }

  // 1. Strict Operation Allowlist (blocks arbitrary SQL or unapproved commands)
  if (!ALLOWED_COMMAND_SET.has(p.operation)) {
    return {
      valid: false,
      code: 'DISALLOWED_COMMAND_OPERATION',
      message: `Operation '${String(p.operation)}' is outside the approved GBS lifecycle command allowlist.`
    };
  }

  // 2. Scope Verification (systemCode & optional tenantId)
  const expectedSystem = options.expectedSystemCode.trim().toUpperCase();
  if (p.systemCode.trim().toUpperCase() !== expectedSystem) {
    return {
      valid: false,
      code: 'COMMAND_SYSTEM_MISMATCH',
      message: `Command targets system '${p.systemCode}', not '${expectedSystem}'.`
    };
  }

  if (options.expectedTenantId && p.tenantId !== options.expectedTenantId) {
    return {
      valid: false,
      code: 'COMMAND_TENANT_MISMATCH',
      message: 'Command tenantId does not match the scoped tenant target.'
    };
  }

  // 3. Temporal & TTL Validation
  const nowMs = options.nowMs ?? Date.now();
  const maxSkewMs = options.maxClockSkewMs ?? 60_000;
  const maxTtlMs = options.maxCommandTtlMs ?? 15 * 60_000;
  const issuedMs = Date.parse(p.issuedAt);
  const expiresMs = Date.parse(p.expiresAt);

  if (!Number.isFinite(issuedMs) || !Number.isFinite(expiresMs) || expiresMs <= issuedMs) {
    return { valid: false, code: 'INVALID_COMMAND_TIMESTAMPS', message: 'Command timestamps are invalid.' };
  }
  if (issuedMs > nowMs + maxSkewMs) {
    return { valid: false, code: 'COMMAND_FUTURE_ISSUED', message: 'Command issuedAt timestamp is too far in the future.' };
  }
  if (expiresMs <= nowMs) {
    return { valid: false, code: 'COMMAND_EXPIRED', message: 'Signed command TTL has expired.' };
  }
  if (expiresMs - issuedMs > maxTtlMs) {
    return { valid: false, code: 'COMMAND_TTL_EXCESSIVE', message: 'Command TTL exceeds the maximum allowed security window.' };
  }

  // 4. Cryptographic Ed25519 Signature Verification (before mutating nonce store so unsigned spam cannot exhaust nonces)
  let publicKey: crypto.KeyObject;
  try {
    publicKey = crypto.createPublicKey(options.controlPlanePublicKeyPem);
    if (publicKey.asymmetricKeyType !== 'ed25519') {
      return { valid: false, code: 'INVALID_PUBLIC_KEY_TYPE', message: 'Control plane public key must be Ed25519.' };
    }
  } catch {
    return { valid: false, code: 'INVALID_PUBLIC_KEY', message: 'Unable to parse control plane Ed25519 public key PEM.' };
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
    return { valid: false, code: 'INVALID_COMMAND_SIGNATURE', message: 'Ed25519 signature verification failed; payload may be tampered.' };
  }

  // 5. Single-Use Nonce Replay Protection
  const nonceKey = `${expectedSystem}:${p.commandId}:${p.nonce}`;
  const accepted = await options.nonceStore.consumeOnce(nonceKey, expiresMs + maxSkewMs);
  if (!accepted) {
    return { valid: false, code: 'COMMAND_REPLAY_DETECTED', message: 'Duplicate signed command nonce rejected.' };
  }

  return { valid: true, payload: p };
}

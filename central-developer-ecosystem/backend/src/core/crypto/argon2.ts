import crypto from 'crypto';

// RFC 9106 Argon2id parameters: 64 MiB memory, 3 iterations, 1 lane, 32-byte tag
const ARGON2_MEMORY_KIB = 65536;
const ARGON2_PASSES = 3;
const ARGON2_PARALLELISM = 1;
const ARGON2_TAG_LENGTH = 32;
const ARGON2_SALT_BYTES = 16;

type Argon2Fn = (
  algorithm: 'argon2id' | 'argon2i' | 'argon2d',
  params: {
    message: string | Buffer;
    nonce: Buffer;
    parallelism: number;
    tagLength: number;
    memory: number;
    passes: number;
  },
  cb: (err: Error | null, derivedKey: Buffer) => void
) => void;

function getNativeArgon2(): Argon2Fn {
  const fn = (crypto as unknown as { argon2?: Argon2Fn }).argon2;
  if (typeof fn !== 'function') {
    throw new Error('RUNTIME_ARGON2ID_UNAVAILABLE: Node.js >= 24.7 OpenSSL Argon2id support is required.');
  }
  return fn;
}

function deriveArgon2idAsync(
  password: string,
  salt: Buffer,
  memory: number,
  passes: number,
  parallelism: number,
  tagLength: number
): Promise<Buffer> {
  const argon2Fn = getNativeArgon2();
  return new Promise((resolve, reject) => {
    argon2Fn(
      'argon2id',
      {
        message: Buffer.from(password, 'utf8'),
        nonce: salt,
        memory,
        passes,
        parallelism,
        tagLength
      },
      (err, key) => {
        if (err) return reject(err);
        resolve(key);
      }
    );
  });
}

/**
 * Validates enterprise developer password strength before Argon2id hashing.
 */
export function validateDeveloperPasswordStrength(password: string, email?: string): { valid: boolean; reason?: string } {
  if (typeof password !== 'string' || password.length < 14) {
    return { valid: false, reason: 'Developer password must be at least 14 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, reason: 'Developer password must not exceed 128 characters.' };
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return {
      valid: false,
      reason: 'Developer password must include uppercase, lowercase, digit, and special symbol characters.'
    };
  }
  if (email) {
    const localPart = email.split('@')[0]?.toLowerCase() || '';
    if (localPart.length >= 4 && password.toLowerCase().includes(localPart)) {
      return { valid: false, reason: 'Developer password must not contain your email identifier.' };
    }
  }
  const weakFragments = ['password', '123456', 'qwerty', 'admin123', 'gbsadmin', 'masterpass'];
  const lower = password.toLowerCase();
  for (const frag of weakFragments) {
    if (lower.includes(frag)) {
      return { valid: false, reason: 'Developer password contains a prohibited weak pattern.' };
    }
  }
  return { valid: true };
}

/**
 * Produces standard PHC-formatted Argon2id hash:
 * $argon2id$v=19$m=65536,t=3,p=1$<base64-no-pad-salt>$<base64-no-pad-hash>
 */
export async function hashPasswordArgon2id(password: string): Promise<string> {
  const salt = crypto.randomBytes(ARGON2_SALT_BYTES);
  const derived = await deriveArgon2idAsync(
    password,
    salt,
    ARGON2_MEMORY_KIB,
    ARGON2_PASSES,
    ARGON2_PARALLELISM,
    ARGON2_TAG_LENGTH
  );
  const saltB64 = salt.toString('base64').replace(/=+$/g, '');
  const hashB64 = derived.toString('base64').replace(/=+$/g, '');
  return `$argon2id$v=19$m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${saltB64}$${hashB64}`;
}

/**
 * Constant-time Argon2id PHC verification.
 */
export async function verifyPasswordArgon2id(password: string, storedPhcHash: string): Promise<boolean> {
  try {
    const parts = storedPhcHash.split('$');
    // ['', 'argon2id', 'v=19', 'm=...,t=...,p=...', saltB64, hashB64]
    if (parts.length !== 6 || parts[1] !== 'argon2id') return false;
    const paramPairs = Object.fromEntries(
      parts[3].split(',').map((kv) => {
        const [k, v] = kv.split('=');
        return [k, Number(v)];
      })
    );
    const memory = paramPairs.m;
    const passes = paramPairs.t;
    const parallelism = paramPairs.p;
    if (!Number.isInteger(memory) || !Number.isInteger(passes) || !Number.isInteger(parallelism)) {
      return false;
    }
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    if (salt.length < 8 || expected.length < 16) return false;

    const derived = await deriveArgon2idAsync(password, salt, memory, passes, parallelism, expected.length);
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// Constant-time timing-equal dummy check used when an email is unknown
let cachedDummyHash: string | null = null;
export async function dummyArgon2idVerify(password: string): Promise<void> {
  if (!cachedDummyHash) {
    cachedDummyHash = await hashPasswordArgon2id(crypto.randomBytes(24).toString('hex'));
  }
  await verifyPasswordArgon2id(password, cachedDummyHash).catch(() => false);
}

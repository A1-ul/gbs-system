import crypto from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(str: string): Buffer {
  const clean = str.toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('INVALID_BASE32_CHARACTER');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecretBase32(): string {
  return base32Encode(crypto.randomBytes(20)); // 160-bit RFC 4226 recommended secret
}

export function buildTotpOtpAuthUri(email: string, secretBase32: string): string {
  const issuer = 'GBS Central Control Plane';
  const label = encodeURIComponent(`${issuer}:${email}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_STEP_SECONDS}`;
}

export function generateTotpCodeForCounter(secretBase32: string, counter: number): string {
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter), 0);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

export function generateCurrentTotpCode(secretBase32: string, nowMs = Date.now()): string {
  const counter = Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
  return generateTotpCodeForCounter(secretBase32, counter);
}

/**
 * Verifies a 6-digit RFC 6238 TOTP code within +/- 1 time step window (30s)
 * and rejects any counter <= lastUsedCounter to prevent replay attacks.
 */
export function verifyTotpCode(
  secretBase32: string,
  submittedCode: string,
  lastUsedCounter: bigint | null = null,
  nowMs = Date.now()
): { valid: boolean; matchedCounter?: bigint } {
  const clean = String(submittedCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return { valid: false };

  const currentCounter = Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
  for (const drift of [-1, 0, 1]) {
    const candidateCounter = currentCounter + drift;
    if (candidateCounter < 0) continue;
    const candidateBig = BigInt(candidateCounter);
    if (lastUsedCounter !== null && candidateBig <= lastUsedCounter) {
      continue; // Block code replay within the same or older 30s step!
    }
    const expected = generateTotpCodeForCounter(secretBase32, candidateCounter);
    if (crypto.timingSafeEqual(Buffer.from(clean, 'utf8'), Buffer.from(expected, 'utf8'))) {
      return { valid: true, matchedCounter: candidateBig };
    }
  }
  return { valid: false };
}

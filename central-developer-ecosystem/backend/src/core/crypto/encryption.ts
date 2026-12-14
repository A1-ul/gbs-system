import crypto from 'crypto';
import { getEnv } from '../../config/env';

export interface EncryptedBlob {
  ciphertext: string; // base64
  iv: string;         // base64 (12-byte GCM nonce)
  authTag: string;    // base64 (16-byte GCM authentication tag)
}

function getMasterKey(): Buffer {
  const env = getEnv();
  return Buffer.from(env.SECRETS_MASTER_KEK_HEX, 'hex');
}

/**
 * Authenticated AES-256-GCM encryption at rest with optional Associated Authenticated Data (AAD)
 * binding ciphertext to its record purpose/owner so ciphertexts cannot be swapped across rows.
 */
export function encryptSecretAtRest(plaintext: string, aadContext = ''): EncryptedBlob {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aadContext) {
    cipher.setAAD(Buffer.from(aadContext, 'utf8'));
  }
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64')
  };
}

export function decryptSecretAtRest(blob: EncryptedBlob, aadContext = ''): string {
  const key = getMasterKey();
  const iv = Buffer.from(blob.iv, 'base64');
  const authTag = Buffer.from(blob.authTag, 'base64');
  const ciphertext = Buffer.from(blob.ciphertext, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  if (aadContext) {
    decipher.setAAD(Buffer.from(aadContext, 'utf8'));
  }
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

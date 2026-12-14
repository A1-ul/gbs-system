import { z } from 'zod';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  CENTRAL_PORT: z.coerce.number().int().min(1024).max(65535).default(5200),
  CENTRAL_HOST: z.string().min(1).default('127.0.0.1'),
  CENTRAL_CORS_ORIGINS: z.string().default('http://localhost:5201,http://127.0.0.1:5201'),
  CENTRAL_DATABASE_URL: z.string().url(),
  SESSION_JWT_SECRET: z.string().min(32, 'SESSION_JWT_SECRET must be at least 32 characters'),
  REFRESH_TOKEN_PEPPER: z.string().min(32, 'REFRESH_TOKEN_PEPPER must be at least 32 characters'),
  RECOVERY_CODE_PEPPER: z.string().min(32, 'RECOVERY_CODE_PEPPER must be at least 32 characters'),
  SECRETS_MASTER_KEK_HEX: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'SECRETS_MASTER_KEK_HEX must be a 64-character hex string (32-byte AES-256 key)'),
  INITIAL_BOOTSTRAP_TOKEN: z.string().min(24).optional(),
  WEBAUTHN_RP_ID: z.string().min(1).default('localhost'),
  WEBAUTHN_RP_NAME: z.string().min(1).default('GBS Central Developer Ecosystem'),
  WEBAUTHN_ORIGIN: z.string().url().default('http://localhost:5201'),
  GOOGLE_OAUTH_CLIENT_ID: z.string().optional(),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().optional(),
  GOOGLE_OAUTH_REDIRECT_URI: z.string().url().optional(),
  BIOMETRIC_PROVIDER_URL: z.string().url().optional(),
  BIOMETRIC_PROVIDER_API_KEY: z.string().optional(),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(600),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  PRE_AUTH_CHALLENGE_TTL_SECONDS: z.coerce.number().int().min(60).max(600).default(300),
  REAUTH_WINDOW_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
  EARLY_ALERT_FAILED_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(2),
  LOCKOUT_FAILED_ATTEMPTS: z.coerce.number().int().min(3).max(15).default(5),
  LOCKOUT_DURATION_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('strict')
});

export type CentralEnv = z.infer<typeof EnvSchema>;

let cachedEnv: CentralEnv | null = null;

export function getEnv(): CentralEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`CENTRAL_ENV_VALIDATION_FAILED: ${details}`);
  }
  if (
    (parsed.data.NODE_ENV === 'production' || parsed.data.NODE_ENV === 'staging') &&
    !parsed.data.COOKIE_SECURE
  ) {
    throw new Error('CENTRAL_ENV_VALIDATION_FAILED: COOKIE_SECURE must be true in staging/production.');
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function resetEnvCacheForTest(): void {
  cachedEnv = null;
}

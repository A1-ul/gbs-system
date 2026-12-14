import crypto from 'crypto';
import { getEnv } from '../../config/env';
import { getPrisma } from '../../core/database/prisma';
import { decryptSecretAtRest, encryptSecretAtRest } from '../../core/crypto/encryption';
import {
  computeDeviceFingerprintHash,
  generateOpaqueToken,
  hashPreAuthChallenge
} from '../../core/crypto/tokens';
import { AppError } from '../../core/errors/AppError';

export interface VerifiedGoogleIdentityClaims {
  sub: string;
  email: string;
  emailVerified: boolean;
  aud: string;
  iss: string;
  nonce?: string;
}

export type GoogleCodeExchangeFn = (params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
}) => Promise<{
  claims: VerifiedGoogleIdentityClaims;
  accessToken?: string;
  refreshToken?: string;
  expiresInSeconds?: number;
}>;

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_TOKENINFO_ENDPOINT = 'https://oauth2.googleapis.com/tokeninfo';

export function getGoogleOidcStatus() {
  const env = getEnv();
  const configured = Boolean(
    env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET && env.GOOGLE_OAUTH_REDIRECT_URI
  );
  return {
    configured,
    mode: configured ? 'LIVE_GOOGLE_OIDC' : 'NOT_CONFIGURED',
    requiredEnvVars: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_OAUTH_REDIRECT_URI']
  };
}

function hashOAuthState(state: string): string {
  return crypto.createHash('sha256').update(state).digest('hex');
}

function createPkceChallengeS256(verifier: string): string {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

/**
 * Initiates official Google OAuth 2.0 / OIDC Sign-In with PKCE S256 + state + OIDC nonce.
 * Never simulates when credentials are unconfigured (returns explicit 503 INTEGRATION_NOT_CONFIGURED).
 */
export async function startGoogleOidcSignIn() {
  const env = getEnv();
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET || !env.GOOGLE_OAUTH_REDIRECT_URI) {
    throw new AppError(
      503,
      'INTEGRATION_NOT_CONFIGURED',
      'Official Google OAuth 2.0 / OIDC credentials are not configured in runtime environment.'
    );
  }

  const state = generateOpaqueToken(32);
  const nonce = generateOpaqueToken(24);
  const pkceVerifier = generateOpaqueToken(48);
  const codeChallenge = createPkceChallengeS256(pkceVerifier);
  const encPkce = encryptSecretAtRest(pkceVerifier, `oauth_pkce:${hashOAuthState(state)}`);

  const prisma = getPrisma();
  await prisma.oAuthStateNonce.create({
    data: {
      stateHash: hashOAuthState(state),
      pkceVerifierEncrypted: encPkce.ciphertext,
      pkceIv: encPkce.iv,
      pkceAuthTag: encPkce.authTag,
      nonce,
      purpose: 'GOOGLE_SIGN_IN',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000)
    }
  });

  const url = new URL(GOOGLE_AUTH_ENDPOINT);
  url.searchParams.set('client_id', env.GOOGLE_OAUTH_CLIENT_ID);
  url.searchParams.set('redirect_uri', env.GOOGLE_OAUTH_REDIRECT_URI);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', state);
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('prompt', 'select_account');

  return {
    authorizationUrl: url.toString(),
    state,
    expiresInSeconds: 600
  };
}

const defaultGoogleCodeExchange: GoogleCodeExchangeFn = async (params) => {
  const tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: params.code,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: params.codeVerifier
    })
  });
  if (!tokenRes.ok) {
    throw new AppError(401, 'GOOGLE_OIDC_EXCHANGE_FAILED', 'Google OAuth authorization code exchange failed.');
  }
  const tokJson = (await tokenRes.json()) as {
    id_token?: string;
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!tokJson.id_token) {
    throw new AppError(401, 'GOOGLE_OIDC_MISSING_ID_TOKEN', 'Google OAuth response did not include an OIDC id_token.');
  }

  const infoRes = await fetch(`${GOOGLE_TOKENINFO_ENDPOINT}?id_token=${encodeURIComponent(tokJson.id_token)}`);
  if (!infoRes.ok) {
    throw new AppError(401, 'GOOGLE_OIDC_TOKEN_INVALID', 'Google OIDC ID token verification failed.');
  }
  const info = (await infoRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: string | boolean;
    aud?: string;
    iss?: string;
    nonce?: string;
  };

  return {
    claims: {
      sub: String(info.sub || ''),
      email: String(info.email || '').toLowerCase(),
      emailVerified: info.email_verified === true || info.email_verified === 'true',
      aud: String(info.aud || ''),
      iss: String(info.iss || ''),
      nonce: info.nonce ? String(info.nonce) : undefined
    },
    accessToken: tokJson.access_token,
    refreshToken: tokJson.refresh_token,
    expiresInSeconds: tokJson.expires_in
  };
};

/**
 * Completes Google OIDC callback: validates state, PKCE, nonce, audience, issuer, email_verified,
 * and strict developer account allowlist — then issues a PreAuthChallenge (NOT a direct session;
 * Camera Quality + Passkey + MFA still enforced!).
 */
export async function completeGoogleOidcCallback(
  input: {
    code: string;
    state: string;
    ipAddress: string;
    userAgent: string;
    deviceHint?: string;
  },
  exchangeFn: GoogleCodeExchangeFn = defaultGoogleCodeExchange
) {
  const env = getEnv();
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET || !env.GOOGLE_OAUTH_REDIRECT_URI) {
    throw new AppError(503, 'INTEGRATION_NOT_CONFIGURED', 'Google OAuth 2.0 / OIDC is not configured.');
  }

  const prisma = getPrisma();
  const stateHash = hashOAuthState(input.state);
  const stateRow = await prisma.oAuthStateNonce.findUnique({ where: { stateHash } });
  const now = new Date();
  if (
    !stateRow ||
    stateRow.purpose !== 'GOOGLE_SIGN_IN' ||
    stateRow.consumedAt ||
    stateRow.expiresAt <= now
  ) {
    throw new AppError(401, 'INVALID_OR_EXPIRED_OAUTH_STATE', 'Google OAuth state parameter is invalid or expired.');
  }

  await prisma.oAuthStateNonce.update({
    where: { id: stateRow.id },
    data: { consumedAt: now }
  });

  const pkceVerifier = decryptSecretAtRest(
    {
      ciphertext: stateRow.pkceVerifierEncrypted,
      iv: stateRow.pkceIv,
      authTag: stateRow.pkceAuthTag
    },
    `oauth_pkce:${stateHash}`
  );

  const exchanged = await exchangeFn({
    code: input.code,
    codeVerifier: pkceVerifier,
    redirectUri: env.GOOGLE_OAUTH_REDIRECT_URI,
    clientId: env.GOOGLE_OAUTH_CLIENT_ID,
    clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET
  });

  const { claims } = exchanged;
  const validIssuer = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  if (
    !claims.sub ||
    !claims.email ||
    !claims.emailVerified ||
    claims.aud !== env.GOOGLE_OAUTH_CLIENT_ID ||
    !validIssuer ||
    (claims.nonce && claims.nonce !== stateRow.nonce)
  ) {
    throw new AppError(401, 'GOOGLE_OIDC_CLAIMS_INVALID', 'Google OIDC identity claims failed strict verification.');
  }

  // Strict allowlisting: ONLY specifically authorised developer accounts may authenticate via Google Sign-In
  const dev = await prisma.developerUser.findFirst({
    where: {
      OR: [{ googleSub: claims.sub }, { allowedGoogleEmail: claims.email.toLowerCase() }]
    }
  });

  if (!dev || dev.status !== 'ACTIVE' || dev.allowedGoogleEmail?.toLowerCase() !== claims.email.toLowerCase()) {
    await prisma.authSecurityEvent.create({
      data: {
        developerId: dev?.id || null,
        attemptedEmail: claims.email,
        eventType: 'GOOGLE_OIDC_ALLOWLIST_REJECTED',
        severity: 'HIGH',
        riskScore: 75,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent.slice(0, 512),
        detailsJson: { googleSub: claims.sub }
      }
    });
    throw new AppError(403, 'GOOGLE_ACCOUNT_NOT_ALLOWLISTED', 'This Google account is not authorised for GBS Central Developer access.');
  }

  // Encrypt OAuth tokens at rest if returned (never store plaintext!)
  const encAccess = exchanged.accessToken
    ? encryptSecretAtRest(exchanged.accessToken, `oauth_tok:${dev.id}:GOOGLE_OIDC`)
    : null;
  const encRefresh = exchanged.refreshToken
    ? encryptSecretAtRest(exchanged.refreshToken, `oauth_tok:${dev.id}:GOOGLE_OIDC`)
    : null;

  await prisma.$transaction(async (tx) => {
    if (!dev.googleSub) {
      await tx.developerUser.update({ where: { id: dev.id }, data: { googleSub: claims.sub } });
    }
    await tx.developerOAuthConnection.upsert({
      where: { developerId_provider: { developerId: dev.id, provider: 'GOOGLE_OIDC' } },
      create: {
        developerId: dev.id,
        provider: 'GOOGLE_OIDC',
        providerSub: claims.sub,
        providerAccountEmail: claims.email,
        scopes: ['openid', 'email', 'profile'],
        encryptedAccessToken: encAccess?.ciphertext || null,
        accessIv: encAccess?.iv || null,
        accessAuthTag: encAccess?.authTag || null,
        encryptedRefreshToken: encRefresh?.ciphertext || null,
        refreshIv: encRefresh?.iv || null,
        refreshAuthTag: encRefresh?.authTag || null,
        tokenExpiresAt: exchanged.expiresInSeconds ? new Date(Date.now() + exchanged.expiresInSeconds * 1000) : null,
        revokedAt: null
      },
      update: {
        providerSub: claims.sub,
        providerAccountEmail: claims.email,
        encryptedAccessToken: encAccess?.ciphertext || null,
        accessIv: encAccess?.iv || null,
        accessAuthTag: encAccess?.authTag || null,
        ...(encRefresh
          ? {
              encryptedRefreshToken: encRefresh.ciphertext,
              refreshIv: encRefresh.iv,
              refreshAuthTag: encRefresh.authTag
            }
          : {}),
        tokenExpiresAt: exchanged.expiresInSeconds ? new Date(Date.now() + exchanged.expiresInSeconds * 1000) : null,
        revokedAt: null
      }
    });
  });

  // Issue PreAuthChallenge (OIDC satisfies Step 1 ONLY — Camera Quality + Passkey + MFA still required!)
  const rawChallengeToken = generateOpaqueToken(36);
  const expiresAt = new Date(Date.now() + env.PRE_AUTH_CHALLENGE_TTL_SECONDS * 1000);
  const challenge = await prisma.preAuthChallenge.create({
    data: {
      developerId: dev.id,
      challengeTokenHash: hashPreAuthChallenge(rawChallengeToken),
      ipAddress: input.ipAddress,
      userAgent: input.userAgent.slice(0, 512),
      deviceFingerprintHash: computeDeviceFingerprintHash(input.ipAddress, input.userAgent, input.deviceHint),
      oidcVerifiedAt: now,
      expiresAt
    }
  });

  const requiredNextStages: string[] = [];
  if (dev.cameraRequired) requiredNextStages.push('CAMERA_QUALITY_VERIFICATION');
  if (dev.passkeyRequired) requiredNextStages.push('WEBAUTHN_PASSKEY');
  if (dev.mfaRequired) requiredNextStages.push('TOTP_MFA');

  return {
    challengeId: challenge.id,
    challengeToken: rawChallengeToken,
    expiresAt: challenge.expiresAt.toISOString(),
    authMethod: 'GOOGLE_OIDC',
    developer: { id: dev.id, email: dev.email, fullName: dev.fullName, role: dev.role },
    requiredNextStages
  };
}

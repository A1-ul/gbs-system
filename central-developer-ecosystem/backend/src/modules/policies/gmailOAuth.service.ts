import crypto from 'crypto';
import { getEnv } from '../../config/env';
import { getPrisma } from '../../core/database/prisma';
import { decryptSecretAtRest, encryptSecretAtRest } from '../../core/crypto/encryption';
import { generateOpaqueToken } from '../../core/crypto/tokens';
import { AppError } from '../../core/errors/AppError';

export const ALLOWED_GMAIL_LEAST_PRIVILEGE_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/gmail.send'
] as const;

const PROHIBITED_BROAD_GMAIL_SCOPES = new Set([
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.metadata'
]);

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';
const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const GMAIL_SEND_ENDPOINT = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

export type GmailOAuthCodeExchangeFn = (params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
}) => Promise<{
  email: string;
  emailVerified: boolean;
  sub: string;
  scopes: string[];
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds: number;
}>;

export type GmailApiSendFn = (params: {
  accessToken: string;
  rawBase64Url: string;
}) => Promise<{ messageId: string }>;

function hashState(state: string): string {
  return crypto.createHash('sha256').update(state).digest('hex');
}

function createPkceS256(verifier: string): string {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

export function assertNoGmailPasswordAuth(body: unknown): void {
  if (!body || typeof body !== 'object') return;
  const obj = body as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (/password|apppassword|smtp_pass/i.test(key)) {
      throw new AppError(
        400,
        'GMAIL_PASSWORD_AUTH_PROHIBITED',
        'Gmail passwords and app passwords are strictly prohibited. Use official Google OAuth 2.0 least-privilege API linking.'
      );
    }
  }
}

export async function getGmailOAuthStatus(developerId: string) {
  const env = getEnv();
  const configured = Boolean(
    env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET && env.GOOGLE_OAUTH_REDIRECT_URI
  );
  const prisma = getPrisma();
  const conn = await prisma.developerOAuthConnection.findUnique({
    where: { developerId_provider: { developerId, provider: 'GMAIL_API' } },
    select: {
      providerAccountEmail: true,
      scopes: true,
      tokenExpiresAt: true,
      revokedAt: true,
      updatedAt: true
    }
  });

  const linked = Boolean(conn && !conn.revokedAt);
  return {
    configured,
    linked,
    linkedAccountEmail: linked ? conn!.providerAccountEmail : null,
    scopes: linked ? conn!.scopes : [],
    tokenExpiresAt: linked ? conn!.tokenExpiresAt?.toISOString() || null : null,
    revokedAt: conn?.revokedAt?.toISOString() || null,
    passwordStoragePermitted: false,
    leastPrivilegeScopesRequired: ALLOWED_GMAIL_LEAST_PRIVILEGE_SCOPES
  };
}

export async function startGmailOAuthLink(developerId: string) {
  const env = getEnv();
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET || !env.GOOGLE_OAUTH_REDIRECT_URI) {
    throw new AppError(
      503,
      'GMAIL_OAUTH_NOT_CONFIGURED',
      'Official Gmail OAuth 2.0 credentials (GOOGLE_OAUTH_CLIENT_ID / SECRET / REDIRECT_URI) are not configured in runtime environment.'
    );
  }

  const state = generateOpaqueToken(32);
  const nonce = generateOpaqueToken(24);
  const pkceVerifier = generateOpaqueToken(48);
  const sHash = hashState(state);
  const encPkce = encryptSecretAtRest(pkceVerifier, `gmail_oauth_pkce:${sHash}`);

  const prisma = getPrisma();
  await prisma.oAuthStateNonce.create({
    data: {
      stateHash: sHash,
      pkceVerifierEncrypted: encPkce.ciphertext,
      pkceIv: encPkce.iv,
      pkceAuthTag: encPkce.authTag,
      nonce,
      purpose: 'GMAIL_LINK',
      developerId,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000)
    }
  });

  const url = new URL(GOOGLE_AUTH_ENDPOINT);
  url.searchParams.set('client_id', env.GOOGLE_OAUTH_CLIENT_ID);
  url.searchParams.set('redirect_uri', env.GOOGLE_OAUTH_REDIRECT_URI);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', ALLOWED_GMAIL_LEAST_PRIVILEGE_SCOPES.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', createPkceS256(pkceVerifier));
  url.searchParams.set('code_challenge_method', 'S256');

  return {
    authorizationUrl: url.toString(),
    state,
    requestedScopes: ALLOWED_GMAIL_LEAST_PRIVILEGE_SCOPES,
    expiresInSeconds: 600
  };
}

const defaultGmailExchange: GmailOAuthCodeExchangeFn = async (params) => {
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
    throw new AppError(401, 'GMAIL_OAUTH_EXCHANGE_FAILED', 'Gmail OAuth authorization code exchange failed.');
  }
  const tokJson = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!tokJson.access_token) {
    throw new AppError(401, 'GMAIL_OAUTH_MISSING_ACCESS_TOKEN', 'Google OAuth did not return an access_token.');
  }

  const userRes = await fetch(GOOGLE_USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${tokJson.access_token}` }
  });
  if (!userRes.ok) {
    throw new AppError(401, 'GMAIL_OAUTH_USERINFO_FAILED', 'Unable to verify Google account identity.');
  }
  const userInfo = (await userRes.json()) as { sub?: string; email?: string; email_verified?: boolean };

  return {
    sub: String(userInfo.sub || ''),
    email: String(userInfo.email || '').toLowerCase(),
    emailVerified: Boolean(userInfo.email_verified),
    scopes: String(tokJson.scope || '').split(/\s+/).filter(Boolean),
    accessToken: tokJson.access_token,
    refreshToken: tokJson.refresh_token,
    expiresInSeconds: tokJson.expires_in || 3600
  };
};

export async function completeGmailOAuthCallback(
  input: { developerId: string; code: string; state: string },
  exchangeFn: GmailOAuthCodeExchangeFn = defaultGmailExchange
) {
  const env = getEnv();
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET || !env.GOOGLE_OAUTH_REDIRECT_URI) {
    throw new AppError(503, 'GMAIL_OAUTH_NOT_CONFIGURED', 'Gmail OAuth 2.0 is not configured.');
  }

  const prisma = getPrisma();
  const sHash = hashState(input.state);
  const stateRow = await prisma.oAuthStateNonce.findUnique({ where: { stateHash: sHash } });
  const now = new Date();

  if (
    !stateRow ||
    stateRow.purpose !== 'GMAIL_LINK' ||
    stateRow.developerId !== input.developerId ||
    stateRow.consumedAt ||
    stateRow.expiresAt <= now
  ) {
    throw new AppError(401, 'INVALID_OR_EXPIRED_GMAIL_OAUTH_STATE', 'Gmail OAuth state is invalid, expired, or mismatched.');
  }

  await prisma.oAuthStateNonce.update({ where: { id: stateRow.id }, data: { consumedAt: now } });

  const pkceVerifier = decryptSecretAtRest(
    { ciphertext: stateRow.pkceVerifierEncrypted, iv: stateRow.pkceIv, authTag: stateRow.pkceAuthTag },
    `gmail_oauth_pkce:${sHash}`
  );

  const exchanged = await exchangeFn({
    code: input.code,
    codeVerifier: pkceVerifier,
    redirectUri: env.GOOGLE_OAUTH_REDIRECT_URI,
    clientId: env.GOOGLE_OAUTH_CLIENT_ID,
    clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET
  });

  if (!exchanged.email || !exchanged.emailVerified) {
    throw new AppError(401, 'GMAIL_EMAIL_NOT_VERIFIED', 'Google account email must be verified.');
  }

  // Enforce strict least-privilege scopes (never store overly broad full-mailbox read/delete tokens!)
  const hasBroadScope = exchanged.scopes.some((s) => PROHIBITED_BROAD_GMAIL_SCOPES.has(s));
  if (hasBroadScope) {
    throw new AppError(
      403,
      'EXCESSIVE_GMAIL_SCOPES_REJECTED',
      'Overly broad Gmail mailbox read/delete scopes are rejected. Only least-privilege gmail.send is permitted.'
    );
  }
  if (!exchanged.scopes.includes('https://www.googleapis.com/auth/gmail.send')) {
    throw new AppError(403, 'MISSING_GMAIL_SEND_SCOPE', 'Granted OAuth scopes must include gmail.send.');
  }

  const encAccess = encryptSecretAtRest(exchanged.accessToken, `oauth_tok:${input.developerId}:GMAIL_API`);
  const encRefresh = exchanged.refreshToken
    ? encryptSecretAtRest(exchanged.refreshToken, `oauth_tok:${input.developerId}:GMAIL_API`)
    : null;
  const expiresAt = new Date(Date.now() + exchanged.expiresInSeconds * 1000);

  await prisma.developerOAuthConnection.upsert({
    where: { developerId_provider: { developerId: input.developerId, provider: 'GMAIL_API' } },
    create: {
      developerId: input.developerId,
      provider: 'GMAIL_API',
      providerSub: exchanged.sub || null,
      providerAccountEmail: exchanged.email.toLowerCase(),
      scopes: exchanged.scopes,
      encryptedAccessToken: encAccess.ciphertext,
      accessIv: encAccess.iv,
      accessAuthTag: encAccess.authTag,
      encryptedRefreshToken: encRefresh?.ciphertext || null,
      refreshIv: encRefresh?.iv || null,
      refreshAuthTag: encRefresh?.authTag || null,
      tokenExpiresAt: expiresAt,
      revokedAt: null
    },
    update: {
      providerSub: exchanged.sub || null,
      providerAccountEmail: exchanged.email.toLowerCase(),
      scopes: exchanged.scopes,
      encryptedAccessToken: encAccess.ciphertext,
      accessIv: encAccess.iv,
      accessAuthTag: encAccess.authTag,
      ...(encRefresh
        ? {
            encryptedRefreshToken: encRefresh.ciphertext,
            refreshIv: encRefresh.iv,
            refreshAuthTag: encRefresh.authTag
          }
        : {}),
      tokenExpiresAt: expiresAt,
      revokedAt: null
    }
  });

  // Never expose raw or encrypted tokens in API response!
  return {
    linked: true,
    provider: 'GMAIL_API',
    linkedAccountEmail: exchanged.email.toLowerCase(),
    scopes: exchanged.scopes,
    tokenExpiresAt: expiresAt.toISOString(),
    encryptedAtRest: true
  };
}

/**
 * One-click Gmail OAuth revocation: purges stored encrypted tokens immediately and notifies Google revoke endpoint best-effort.
 */
export async function revokeGmailOAuthConnection(developerId: string) {
  const prisma = getPrisma();
  const conn = await prisma.developerOAuthConnection.findUnique({
    where: { developerId_provider: { developerId, provider: 'GMAIL_API' } }
  });
  if (!conn || conn.revokedAt) {
    throw new AppError(404, 'GMAIL_OAUTH_NOT_LINKED', 'No active Gmail OAuth connection found for this developer.');
  }

  let upstreamTokenToRevoke: string | null = null;
  if (conn.encryptedAccessToken && conn.accessIv && conn.accessAuthTag) {
    try {
      upstreamTokenToRevoke = decryptSecretAtRest(
        { ciphertext: conn.encryptedAccessToken, iv: conn.accessIv, authTag: conn.accessAuthTag },
        `oauth_tok:${developerId}:GMAIL_API`
      );
    } catch { }
  }

  const now = new Date();
  await prisma.developerOAuthConnection.update({
    where: { id: conn.id },
    data: {
      encryptedAccessToken: null,
      accessIv: null,
      accessAuthTag: null,
      encryptedRefreshToken: null,
      refreshIv: null,
      refreshAuthTag: null,
      revokedAt: now
    }
  });

  // Best-effort upstream revocation at Google (non-fatal if offline in isolated test env)
  if (upstreamTokenToRevoke) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    await fetch(`${GOOGLE_REVOKE_ENDPOINT}?token=${encodeURIComponent(upstreamTokenToRevoke)}`, {
      method: 'POST',
      signal: controller.signal
    }).catch(() => { });
    clearTimeout(timer);
  }

  return { revoked: true, provider: 'GMAIL_API', revokedAt: now.toISOString() };
}

const defaultGmailApiSend: GmailApiSendFn = async ({ accessToken, rawBase64Url }) => {
  const resp = await fetch(GMAIL_SEND_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ raw: rawBase64Url })
  });
  if (!resp.ok) {
    throw new Error(`Gmail API returned HTTP ${resp.status}`);
  }
  const json = (await resp.json()) as { id?: string };
  return { messageId: String(json.id || '') };
};

export async function sendOfficialPolicyEmailViaGmail(
  developerId: string,
  email: { to: string; subject: string; bodyText: string },
  sendFn: GmailApiSendFn = defaultGmailApiSend
): Promise<{ status: 'DELIVERED'; messageId: string } | { status: 'SKIPPED_NOT_CONFIGURED' | 'FAILED'; reason: string }> {
  const prisma = getPrisma();
  const conn = await prisma.developerOAuthConnection.findUnique({
    where: { developerId_provider: { developerId, provider: 'GMAIL_API' } }
  });
  if (!conn || conn.revokedAt || !conn.encryptedAccessToken || !conn.accessIv || !conn.accessAuthTag) {
    return {
      status: 'SKIPPED_NOT_CONFIGURED',
      reason: 'Issuing developer has not linked an active Official Gmail OAuth 2.0 account.'
    };
  }
  if (conn.tokenExpiresAt && conn.tokenExpiresAt <= new Date()) {
    return {
      status: 'FAILED',
      reason: 'Linked Gmail OAuth access token has expired. Refresh or re-link Gmail OAuth.'
    };
  }

  const accessToken = decryptSecretAtRest(
    { ciphertext: conn.encryptedAccessToken, iv: conn.accessIv, authTag: conn.accessAuthTag },
    `oauth_tok:${developerId}:GMAIL_API`
  );

  const safeSubject = email.subject.replace(/[\r\n]+/g, ' ').trim();
  const safeTo = email.to.replace(/[\r\n]+/g, '').trim();
  const mime = [
    `From: ${conn.providerAccountEmail}`,
    `To: ${safeTo}`,
    `Subject: ${safeSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    email.bodyText
  ].join('\r\n');
  const rawBase64Url = Buffer.from(mime, 'utf8').toString('base64url');

  try {
    const out = await sendFn({ accessToken, rawBase64Url });
    return { status: 'DELIVERED', messageId: out.messageId };
  } catch (err) {
    return { status: 'FAILED', reason: err instanceof Error ? err.message : 'Gmail API dispatch failed.' };
  }
}

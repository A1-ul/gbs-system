import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireDeveloperAuth } from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import * as mfaService from './mfa.service';
import * as webauthnService from './webauthn.service';
import * as googleOidcService from './googleOidc.service';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'fail', code: 'RATE_LIMIT_EXCEEDED', message: 'Too many authentication verification requests.' }
});

// 1. TOTP MFA Router (/api/v1/auth/mfa)
export const mfaRouter = Router();

mfaRouter.post('/totp/enroll/start', requireDeveloperAuth, requireCsrfToken, async (req, res, next) => {
  try {
    const out = await mfaService.startTotpEnrollment(req.developer!.id, req.developer!.email);
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

mfaRouter.post('/totp/enroll/confirm', requireDeveloperAuth, requireCsrfToken, async (req, res, next) => {
  try {
    const body = z.object({ mfaMethodId: z.string().uuid(), code: z.string().min(6).max(10) }).parse(req.body);
    const out = await mfaService.confirmTotpEnrollment(req.developer!.id, body.mfaMethodId, body.code);
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

mfaRouter.post('/totp/verify', limiter, async (req, res, next) => {
  try {
    const body = z.object({ challengeToken: z.string().min(24), code: z.string().min(6).max(10) }).parse(req.body);
    const out = await mfaService.verifyTotpForPreAuthChallenge({
      challengeToken: body.challengeToken,
      code: body.code,
      ipAddress: String(req.ip || req.socket?.remoteAddress || '127.0.0.1'),
      userAgent: String(req.headers['user-agent'] || 'Unknown-Client')
    });
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

mfaRouter.post('/totp/reauth', requireDeveloperAuth, requireCsrfToken, async (req, res, next) => {
  try {
    const body = z.object({ code: z.string().min(6).max(10) }).parse(req.body);
    const out = await mfaService.reauthenticateSessionWithTotp(req.developer!.id, req.developer!.sessionId, body.code);
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

// 2. WebAuthn Passkey Router (/api/v1/auth/webauthn)
export const webauthnRouter = Router();

webauthnRouter.get('/passkeys', requireDeveloperAuth, async (req, res, next) => {
  try {
    const passkeys = await webauthnService.listDeveloperPasskeys(req.developer!.id);
    res.status(200).json({ status: 'success', data: { passkeys } });
  } catch (err) {
    next(err);
  }
});

webauthnRouter.post('/register/options', requireDeveloperAuth, requireCsrfToken, async (req, res, next) => {
  try {
    const out = await webauthnService.startPasskeyRegistration(
      req.developer!.id,
      req.developer!.email,
      req.developer!.fullName
    );
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

webauthnRouter.post('/register/verify', requireDeveloperAuth, requireCsrfToken, async (req, res, next) => {
  try {
    const body = z
      .object({
        ceremonyId: z.string().uuid(),
        deviceLabel: z.string().max(120).optional(),
        response: z.record(z.unknown())
      })
      .parse(req.body);
    const out = await webauthnService.finishPasskeyRegistration({
      developerId: req.developer!.id,
      ceremonyId: body.ceremonyId,
      deviceLabel: body.deviceLabel,
      response: body.response as unknown as RegistrationResponseJSON
    });
    res.status(201).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

webauthnRouter.delete('/passkeys/:passkeyId', requireDeveloperAuth, requireCsrfToken, async (req, res, next) => {
  try {
    const out = await webauthnService.revokeDeveloperPasskey(req.developer!.id, String(req.params.passkeyId || ''));
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

webauthnRouter.post('/authenticate/options', limiter, async (req, res, next) => {
  try {
    const body = z.object({ challengeToken: z.string().min(24) }).parse(req.body);
    const out = await webauthnService.startPasskeyPreAuthAuthentication(body.challengeToken);
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

webauthnRouter.post('/authenticate/verify', limiter, async (req, res, next) => {
  try {
    const body = z
      .object({
        challengeToken: z.string().min(24),
        ceremonyId: z.string().uuid(),
        response: z.record(z.unknown())
      })
      .parse(req.body);
    const out = await webauthnService.finishPasskeyPreAuthAuthentication({
      challengeToken: body.challengeToken,
      ceremonyId: body.ceremonyId,
      response: body.response as unknown as AuthenticationResponseJSON,
      ipAddress: String(req.ip || req.socket?.remoteAddress || '127.0.0.1'),
      userAgent: String(req.headers['user-agent'] || 'Unknown-Client')
    });
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

// 3. Official Google OAuth 2.0 / OIDC Sign-In Router (/api/v1/auth/google)
export const googleOidcRouter = Router();

googleOidcRouter.get('/status', (_req, res) => {
  res.status(200).json({ status: 'success', data: googleOidcService.getGoogleOidcStatus() });
});

googleOidcRouter.post('/start', limiter, async (_req, res, next) => {
  try {
    const out = await googleOidcService.startGoogleOidcSignIn();
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

googleOidcRouter.post('/callback', limiter, async (req, res, next) => {
  try {
    const body = z.object({ code: z.string().min(4), state: z.string().min(16) }).parse(req.body);
    const out = await googleOidcService.completeGoogleOidcCallback({
      code: body.code,
      state: body.state,
      ipAddress: String(req.ip || req.socket?.remoteAddress || '127.0.0.1'),
      userAgent: String(req.headers['user-agent'] || 'Unknown-Client'),
      deviceHint: String(req.headers['x-device-fingerprint'] || '')
    });
    res.status(200).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

import type { Request, Response, NextFunction } from 'express';
import {
  BootstrapOwnerSchema,
  ChangePasswordSchema,
  CompleteChallengeSessionSchema,
  CreateDeveloperSchema,
  EmergencyRecoverSchema,
  IdentifyLoginSchema,
  ReauthPasswordSchema
} from './identity.schemas';
import * as identityService from './identity.service';
import {
  clearAuthCookies,
  REFRESH_COOKIE_NAME,
  setAuthCookies
} from '../../middleware/csrf';

function extractMeta(req: Request): identityService.RequestMeta {
  return {
    ipAddress: String(req.ip || req.socket?.remoteAddress || '127.0.0.1'),
    userAgent: String(req.headers['user-agent'] || 'Unknown-Client'),
    deviceHint: String(req.headers['x-device-fingerprint'] || '')
  };
}

export async function bootstrapOwner(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = BootstrapOwnerSchema.parse(req.body);
    const bootstrapToken = String(req.headers['x-bootstrap-token'] || '');
    const result = await identityService.bootstrapInitialDeveloperOwner({
      ...parsed,
      bootstrapToken,
      meta: extractMeta(req)
    });
    res.status(201).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
}

export async function createDeveloper(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = CreateDeveloperSchema.parse(req.body);
    const result = await identityService.createDeveloperIdentity({
      ...parsed,
      actorId: req.developer!.id,
      meta: extractMeta(req)
    });
    res.status(201).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
}

export async function listDevelopers(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const developers = await identityService.listDeveloperIdentities();
    res.status(200).json({ status: 'success', data: { developers } });
  } catch (err) {
    next(err);
  }
}

export async function identifyStep1(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = IdentifyLoginSchema.parse(req.body);
    const result = await identityService.identifyDeveloperAndCreateChallenge({
      ...parsed,
      meta: extractMeta(req)
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
}

export async function completeChallenge(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = CompleteChallengeSessionSchema.parse(req.body);
    const result = await identityService.completeChallengeAndCreateSession({
      ...parsed,
      meta: extractMeta(req)
    });
    const csrfToken = setAuthCookies(res, result.refreshToken);
    res.status(200).json({
      status: 'success',
      data: {
        accessToken: result.accessToken,
        csrfToken,
        expiresInSeconds: result.expiresInSeconds,
        sessionScope: result.sessionScope,
        sessionId: result.sessionId,
        developer: result.developer
      }
    });
  } catch (err) {
    next(err);
  }
}

export async function refreshSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawCookie = String(req.cookies?.[REFRESH_COOKIE_NAME] || '');
    const result = await identityService.rotateRefreshSession(rawCookie, extractMeta(req));
    const csrfToken = setAuthCookies(res, result.refreshToken);
    res.status(200).json({
      status: 'success',
      data: {
        accessToken: result.accessToken,
        csrfToken,
        expiresInSeconds: result.expiresInSeconds,
        sessionScope: result.sessionScope,
        sessionId: result.sessionId
      }
    });
  } catch (err) {
    clearAuthCookies(res);
    next(err);
  }
}

export async function getMe(req: Request, res: Response): Promise<void> {
  const dev = req.developer!;
  res.status(200).json({
    status: 'success',
    data: {
      id: dev.id,
      email: dev.email,
      fullName: dev.fullName,
      role: dev.role,
      sessionId: dev.sessionId,
      sessionScope: dev.sessionScope,
      lastReauthAt: dev.lastReauthAt.toISOString(),
      amr: dev.claims.amr
    }
  });
}

export async function listSessions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const sessions = await identityService.listDeveloperSessions(req.developer!.id);
    res.status(200).json({ status: 'success', data: { sessions } });
  } catch (err) {
    next(err);
  }
}

export async function revokeSession(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const targetSessionId = String(req.params.sessionId || '');
    const result = await identityService.revokeDeveloperSession({
      developerId: req.developer!.id,
      targetSessionId,
      reason: 'USER_REVOKED'
    });
    if (targetSessionId === req.developer!.sessionId) {
      clearAuthCookies(res);
    }
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
}

export async function logout(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await identityService.revokeDeveloperSession({
      developerId: req.developer!.id,
      targetSessionId: req.developer!.sessionId,
      reason: 'LOGOUT'
    });
    clearAuthCookies(res);
    res.status(200).json({ status: 'success', message: 'Developer session terminated and revoked.' });
  } catch (err) {
    next(err);
  }
}

export async function revokeAllSessions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await identityService.revokeAllDeveloperSessions(req.developer!.id, 'REVOKE_ALL_SESSIONS');
    clearAuthCookies(res);
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
}

export async function changePassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = ChangePasswordSchema.parse(req.body);
    const result = await identityService.changeDeveloperPassword({
      developerId: req.developer!.id,
      currentSessionId: req.developer!.sessionId,
      currentPassword: parsed.currentPassword,
      newPassword: parsed.newPassword,
      meta: extractMeta(req)
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
}

export async function reauthPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = ReauthPasswordSchema.parse(req.body);
    const result = await identityService.reauthenticateSessionWithPassword({
      developerId: req.developer!.id,
      sessionId: req.developer!.sessionId,
      password: parsed.password
    });
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
}

export async function emergencyRecover(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = EmergencyRecoverSchema.parse(req.body);
    const result = await identityService.executeEmergencyRecovery({
      ...parsed,
      meta: extractMeta(req)
    });
    clearAuthCookies(res);
    res.status(200).json({ status: 'success', data: result });
  } catch (err) {
    next(err);
  }
}

export async function getSecurityEvents(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const limit = Number(req.query.limit) || 50;
    const events = await identityService.listAuthSecurityEvents(limit);
    res.status(200).json({ status: 'success', data: { events } });
  } catch (err) {
    next(err);
  }
}

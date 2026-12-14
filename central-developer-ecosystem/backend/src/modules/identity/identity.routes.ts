import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as controller from './identity.controller';
import {
  requireDeveloperAuth,
  requireDeveloperRoles,
  requireFreshReauth,
  requireFullControlSession
} from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';

const router = Router();

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'fail', code: 'RATE_LIMIT_EXCEEDED', message: 'Too many authentication attempts. Please retry later.' }
});

// One-time protected owner bootstrap (zero hardcoded credentials; fails 409 permanently after first owner)
router.post('/bootstrap', authRateLimiter, controller.bootstrapOwner);

// Step 1: Identify developer + verify Argon2id password -> issues short-lived PreAuthChallenge (NOT a session!)
router.post('/login/identify', authRateLimiter, controller.identifyStep1);

// Step 6: Complete verified challenge -> issues short-lived Access Token + HttpOnly Rotating Refresh Cookie + CSRF token
router.post('/login/complete', authRateLimiter, controller.completeChallenge);

// Refresh token rotation (requires HttpOnly refresh cookie + double-submit X-CSRF-Token)
router.post('/session/refresh', requireCsrfToken, controller.refreshSession);

// Single-use emergency recovery (unlocks account, rotates password, revokes all active sessions)
router.post('/recovery/execute', authRateLimiter, controller.emergencyRecover);

// Authenticated developer self-service routes
router.get('/me', requireDeveloperAuth, controller.getMe);
router.get('/sessions', requireDeveloperAuth, controller.listSessions);
router.post('/reauth', requireDeveloperAuth, requireCsrfToken, controller.reauthPassword);
router.post('/logout', requireDeveloperAuth, requireCsrfToken, controller.logout);
router.delete('/sessions/:sessionId', requireDeveloperAuth, requireCsrfToken, controller.revokeSession);
router.post('/sessions/revoke-all', requireDeveloperAuth, requireCsrfToken, controller.revokeAllSessions);
router.post('/password/change', requireDeveloperAuth, requireCsrfToken, requireFreshReauth, controller.changePassword);

// Full-control privileged identity management (strictly requires FULL_CONTROL session + role RBAC)
router.get(
  '/developers',
  requireDeveloperAuth,
  requireFullControlSession,
  requireDeveloperRoles('DEVELOPER_OWNER', 'SECURITY_ADMIN', 'AUDITOR'),
  controller.listDevelopers
);
router.post(
  '/developers',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requireFreshReauth,
  requireDeveloperRoles('DEVELOPER_OWNER'),
  controller.createDeveloper
);
router.get(
  '/security-events',
  requireDeveloperAuth,
  requireFullControlSession,
  requireDeveloperRoles('DEVELOPER_OWNER', 'SECURITY_ADMIN', 'AUDITOR'),
  controller.getSecurityEvents
);

export const identityRouter = router;

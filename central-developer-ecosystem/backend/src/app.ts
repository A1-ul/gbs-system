import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import { applySecurityMiddleware } from './middleware/securityHeaders';
import { centralErrorHandler, notFoundHandler } from './middleware/errorHandler';
import { identityRouter } from './modules/identity/identity.routes';
import { cameraVerifyRouter } from './modules/camera-verify/cameraVerify.routes';
import { googleOidcRouter, mfaRouter, webauthnRouter } from './modules/webauthn-mfa/webauthnMfa.routes';
import { governanceRouter } from './modules/permissions/permissions.routes';
import { systemRegistryRouter } from './modules/system-registry/systemRegistry.routes';
import { tenantsRouter } from './modules/tenants/tenants.routes';
import { commandsRouter } from './modules/commands/commands.routes';
import { socRouter } from './modules/soc/soc.routes';
import { billingRouter } from './modules/billing/billing.routes';
import { licensingRouter } from './modules/licensing/licensing.routes';
import { currencyI18nRouter } from './modules/currency-i18n/currencyI18n.routes';
import { locationsRouter } from './modules/locations/locations.routes';
import { conferencingRouter } from './modules/conferencing/conferencing.routes';
import { policiesRouter } from './modules/policies/policies.routes';
import {
  auditRouter,
  healthTelemetryRouter,
  monitoringRouter
} from './modules/audit-monitoring/auditMonitoring.routes';
import { backupsRouter, deploymentsRouter } from './modules/backup-dr/backupDr.routes';
import { getPrisma } from './core/database/prisma';

export function createCentralApp() {
  const app = express();

  applySecurityMiddleware(app);
  app.use(express.json({ limit: '6mb' }));
  app.use(cookieParser());

  app.get('/api/v1/health', async (_req, res) => {
    try {
      const prisma = getPrisma();
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({
        status: 'success',
        data: {
          service: 'GBS Central Developer Ecosystem — Layer A Control Plane',
          phase: 18,
          database: 'CONNECTED',
          timestamp: new Date().toISOString()
        }
      });
    } catch {
      res.status(503).json({
        status: 'error',
        code: 'DATABASE_UNAVAILABLE',
        message: 'Central Control Plane database health probe failed.'
      });
    }
  });

  // Emergency Lockdown Guard: when a CONTROL_PLANE lockdown is ACTIVE, blocks operational mutations
  // while preserving /api/v1/identity, /api/v1/auth, /api/v1/governance (dual-approval) & /api/v1/soc so responders can lift it!
  app.use(async (req, res, next) => {
    try {
      const p = req.path;
      if (
        req.method === 'GET' ||
        p.startsWith('/api/v1/health') ||
        p.startsWith('/api/v1/identity') ||
        p.startsWith('/api/v1/auth') ||
        p.startsWith('/api/v1/governance') ||
        p.startsWith('/api/v1/soc')
      ) {
        return next();
      }
      const prisma = getPrisma();
      const activeControlLock = await prisma.emergencyLockdown.findFirst({
        where: { scope: 'CONTROL_PLANE', status: 'ACTIVE' }
      });
      if (activeControlLock) {
        return res.status(503).json({
          status: 'error',
          code: 'EMERGENCY_LOCKDOWN_ACTIVE',
          message: `Control Plane is in Emergency Lockdown: ${activeControlLock.reason}`,
          data: { lockdownId: activeControlLock.id, since: activeControlLock.createdAt }
        });
      }
      return next();
    } catch (err) {
      return next(err);
    }
  });

  app.use('/api/v1/identity', identityRouter);
  app.use('/api/v1/auth/camera', cameraVerifyRouter);
  app.use('/api/v1/auth/mfa', mfaRouter);
  app.use('/api/v1/auth/webauthn', webauthnRouter);
  app.use('/api/v1/auth/google', googleOidcRouter);
  app.use('/api/v1/governance', governanceRouter);
  app.use('/api/v1/systems', systemRegistryRouter);
  app.use('/api/v1/tenants', tenantsRouter);
  app.use('/api/v1/commands', commandsRouter);
  app.use('/api/v1/soc', socRouter);
  app.use('/api/v1/billing', billingRouter);
  app.use('/api/v1/licensing', licensingRouter);
  app.use('/api/v1/i18n', currencyI18nRouter);
  app.use('/api/v1/locations', locationsRouter);
  app.use('/api/v1/conferencing', conferencingRouter);
  app.use('/api/v1/policies', policiesRouter);
  app.use('/api/v1/audit', auditRouter);
  app.use('/api/v1/monitoring', monitoringRouter);
  app.use('/api/v1/health-telemetry', healthTelemetryRouter);
  app.use('/api/v1/backups', backupsRouter);
  app.use('/api/v1/deployments', deploymentsRouter);

  // Serve built Layer A Control Plane React SPA for non-API routes when frontend/dist exists
  const spaDistDir = path.resolve(__dirname, '../../frontend/dist');
  const spaIndexHtml = path.join(spaDistDir, 'index.html');
  if (fs.existsSync(spaIndexHtml)) {
    app.use(express.static(spaDistDir, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      return res.sendFile(spaIndexHtml);
    });
  }

  app.use(notFoundHandler);
  app.use(centralErrorHandler);

  return app;
}

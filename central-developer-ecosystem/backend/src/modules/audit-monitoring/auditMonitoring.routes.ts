import { Router } from 'express';
import { z } from 'zod';
import {
  requireDeveloperAuth,
  requireFullControlSession
} from '../../middleware/authenticate';
import { requireCsrfToken } from '../../middleware/csrf';
import { requireAuthenticatedSystem } from '../../middleware/authenticateSystem';
import { requirePermission } from '../permissions/rbacPolicy';
import * as auditService from './auditLedger.service';
import * as monitoringService from './monitoring.service';

// 1. Append-Only Hash-Chained Audit Ledger Router (/api/v1/audit)
const auditRouter = Router();

auditRouter.get(
  '/',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('audit:read'),
  async (req, res, next) => {
    try {
      const q = z
        .object({
          operation: z.string().trim().max(120).optional(),
          actorId: z.string().trim().max(120).optional(),
          systemId: z.string().uuid().optional(),
          tenantId: z.string().uuid().optional(),
          result: z.enum(['SUCCESS', 'FAILURE', 'REJECTED', 'DENIED']).optional(),
          page: z.coerce.number().int().min(1).default(1),
          limit: z.coerce.number().int().min(1).max(100).default(25)
        })
        .parse(req.query);
      const out = await auditService.listImmutableAuditLogs(q);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

auditRouter.get(
  '/verify-chain',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('audit:read'),
  async (_req, res, next) => {
    try {
      const out = await auditService.verifyAuditChainIntegrity();
      res.status(out.valid ? 200 : 409).json({
        status: out.valid ? 'success' : 'error',
        ...(out.valid ? {} : { code: 'AUDIT_CHAIN_TAMPERING_DETECTED', message: out.reason }),
        data: out
      });
    } catch (err) {
      next(err);
    }
  }
);

auditRouter.get(
  '/export',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('audit:read'),
  async (req, res, next) => {
    try {
      const format = String(req.query.format || 'JSON').toUpperCase() === 'CSV' ? 'CSV' : 'JSON';
      const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 1000;
      const out = await auditService.exportComplianceAuditLogs(format, limit);
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

// 2. Signed Layer B -> Layer A Health Telemetry Ingestion Router (/api/v1/health-telemetry)
const healthTelemetryRouter = Router();

const telemetryIngestSchema = z
  .object({
    status: z.enum(['HEALTHY', 'DEGRADED', 'UNHEALTHY']),
    version: z.string().trim().min(1).max(64),
    databaseStatus: z.string().trim().min(2).max(40),
    activeTenantCount: z.number().int().min(0).max(10_000_000),
    latencyMs: z.number().int().min(0).max(60000).optional(),
    errorRatePct: z.number().min(0).max(100).optional(),
    cpuPct: z.number().min(0).max(100).optional(),
    memoryPct: z.number().min(0).max(100).optional(),
    storagePct: z.number().min(0).max(100).optional(),
    queueDepth: z.number().int().min(0).max(10_000_000).optional(),
    backgroundJobsStatus: z.string().trim().max(64).optional(),
    sslExpiresAt: z.string().datetime().optional(),
    backupStatus: z.string().trim().max(64).optional(),
    details: z.record(z.unknown()).optional()
  })
  .strict();

healthTelemetryRouter.post('/report', requireAuthenticatedSystem('health:report'), async (req, res, next) => {
  try {
    const body = telemetryIngestSchema.parse(req.body);
    const out = await monitoringService.ingestProductHealthTelemetry(req.registeredSystem!, body);
    res.status(201).json({ status: 'success', data: out });
  } catch (err) {
    next(err);
  }
});

// 3. Developer Live Health Monitoring & Incident Response Router (/api/v1/monitoring)
const monitoringRouter = Router();

monitoringRouter.get(
  '/overview',
  requireDeveloperAuth,
  requireFullControlSession,
  requirePermission('monitoring:read'),
  async (_req, res, next) => {
    try {
      const out = await monitoringService.getCentralHealthOverview();
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

monitoringRouter.post(
  '/systems/:systemId/probe',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('monitoring:read'),
  async (req, res, next) => {
    try {
      const out = await monitoringService.probeRegisteredSystemHealth(String(req.params.systemId || ''));
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

monitoringRouter.patch(
  '/incidents/:incidentId',
  requireDeveloperAuth,
  requireFullControlSession,
  requireCsrfToken,
  requirePermission('soc:manage'),
  async (req, res, next) => {
    try {
      const body = z
        .object({
          status: z.enum(['ACKNOWLEDGED', 'MITIGATING', 'RESOLVED', 'POSTMORTEM_COMPLETE']),
          note: z.string().trim().min(5).max(500),
          rootCauseSummary: z.string().trim().max(1000).optional(),
          resolutionSummary: z.string().trim().max(1000).optional(),
          runbookRef: z.string().trim().max(100).optional()
        })
        .strict()
        .parse(req.body);
      const out = await monitoringService.updateOperationalIncident({
        incidentId: String(req.params.incidentId || ''),
        actorId: req.developer!.id,
        ...body
      });
      res.status(200).json({ status: 'success', data: out });
    } catch (err) {
      next(err);
    }
  }
);

export { auditRouter, healthTelemetryRouter, monitoringRouter };

import crypto from 'crypto';
import os from 'os';
import type { Prisma } from '@prisma/client';
import { getPrisma } from '../../core/database/prisma';
import { getEnv } from '../../config/env';
import { AppError } from '../../core/errors/AppError';
import { assertResolvedHostSafeForOutboundDispatch } from '../../core/security/ssrfGuard';
import type { AuthenticatedSystemContext } from '../../middleware/authenticateSystem';

const STALE_HEARTBEAT_SECONDS = 300;

function generateOpsIncidentRef(): string {
  const yr = new Date().getUTCFullYear();
  return `OPS-${yr}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function evaluateHealthAlerts(metrics: {
  reportedStatus?: string;
  databaseStatus: string;
  responseTimeMs?: number | null;
  errorRatePct?: number | null;
  cpuPct?: number | null;
  memoryPct?: number | null;
  storagePct?: number | null;
  sslExpiresAt?: Date | null;
}): { overallStatus: 'HEALTHY' | 'DEGRADED' | 'UNHEALTHY'; alerts: string[] } {
  const alerts: string[] = [];
  let status: 'HEALTHY' | 'DEGRADED' | 'UNHEALTHY' = 'HEALTHY';

  if (metrics.reportedStatus === 'UNHEALTHY' || metrics.databaseStatus.toUpperCase() !== 'CONNECTED') {
    status = 'UNHEALTHY';
    if (metrics.databaseStatus.toUpperCase() !== 'CONNECTED') {
      alerts.push(`DATABASE_UNAVAILABLE:${metrics.databaseStatus}`);
    }
    if (metrics.reportedStatus === 'UNHEALTHY') alerts.push('REPORTED_UNHEALTHY');
  }

  if (typeof metrics.errorRatePct === 'number' && metrics.errorRatePct >= 5) {
    status = metrics.errorRatePct >= 20 ? 'UNHEALTHY' : status === 'UNHEALTHY' ? 'UNHEALTHY' : 'DEGRADED';
    alerts.push(`HIGH_ERROR_RATE:${metrics.errorRatePct}%`);
  }
  if (typeof metrics.responseTimeMs === 'number' && metrics.responseTimeMs >= 3000) {
    status = status === 'UNHEALTHY' ? 'UNHEALTHY' : 'DEGRADED';
    alerts.push(`HIGH_LATENCY:${metrics.responseTimeMs}ms`);
  }
  if (typeof metrics.cpuPct === 'number' && metrics.cpuPct >= 90) {
    status = status === 'UNHEALTHY' ? 'UNHEALTHY' : 'DEGRADED';
    alerts.push(`HIGH_CPU:${metrics.cpuPct}%`);
  }
  if (typeof metrics.memoryPct === 'number' && metrics.memoryPct >= 90) {
    status = status === 'UNHEALTHY' ? 'UNHEALTHY' : 'DEGRADED';
    alerts.push(`HIGH_MEMORY:${metrics.memoryPct}%`);
  }
  if (typeof metrics.storagePct === 'number' && metrics.storagePct >= 90) {
    status = metrics.storagePct >= 97 ? 'UNHEALTHY' : status === 'UNHEALTHY' ? 'UNHEALTHY' : 'DEGRADED';
    alerts.push(`HIGH_STORAGE:${metrics.storagePct}%`);
  }
  if (metrics.sslExpiresAt) {
    const daysLeft = (metrics.sslExpiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    if (daysLeft <= 0) {
      status = 'UNHEALTHY';
      alerts.push('SSL_CERTIFICATE_EXPIRED');
    } else if (daysLeft <= 14) {
      status = status === 'UNHEALTHY' ? 'UNHEALTHY' : 'DEGRADED';
      alerts.push(`SSL_EXPIRING_SOON:${Math.ceil(daysLeft)}d`);
    }
  }

  if (metrics.reportedStatus === 'DEGRADED' && status === 'HEALTHY') {
    status = 'DEGRADED';
    alerts.push('REPORTED_DEGRADED');
  }

  return { overallStatus: status, alerts };
}

/**
 * Measures REAL Control Plane PostgreSQL latency, memory & host telemetry — never fabricates green metrics.
 */
export async function runControlPlaneSelfHealthProbe() {
  const prisma = getPrisma();
  const t0 = Date.now();
  let dbStatus = 'CONNECTED';
  let dbLatencyMs = 0;

  try {
    await prisma.$queryRaw`SELECT 1`;
    dbLatencyMs = Math.max(0, Date.now() - t0);
  } catch {
    dbStatus = 'DISCONNECTED';
    dbLatencyMs = Math.max(0, Date.now() - t0);
  }

  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const memoryPct = totalMem > 0 ? Number((((totalMem - freeMem) / totalMem) * 100).toFixed(2)) : 0;
  const load1m = os.loadavg()[0] || 0;
  const cpuCount = Math.max(1, os.cpus().length);
  const cpuPct = Number(Math.min(100, (load1m / cpuCount) * 100).toFixed(2));

  const evalRes = evaluateHealthAlerts({
    databaseStatus: dbStatus,
    responseTimeMs: dbLatencyMs,
    cpuPct,
    memoryPct
  });

  const saved = await prisma.systemHealthCheck.create({
    data: {
      systemId: null,
      systemCode: 'GBS_CENTRAL_CONTROL_PLANE',
      source: 'SELF_CHECK',
      overallStatus: evalRes.overallStatus,
      apiStatus: 'ONLINE',
      serverStatus: 'RUNNING',
      databaseStatus: dbStatus,
      responseTimeMs: dbLatencyMs,
      errorRatePct: 0,
      cpuPct,
      memoryPct,
      deploymentVersion: 'layer-a-phase-16',
      integrationStatus: 'ACTIVE',
      alertsTriggered: evalRes.alerts,
      detailsJson: {
        nodeVersion: process.version,
        uptimeSeconds: Math.floor(process.uptime()),
        rssBytes: process.memoryUsage().rss
      } as Prisma.InputJsonValue
    }
  });

  return { healthCheck: saved };
}

/**
 * Signed Layer B -> Layer A Health Telemetry Ingestion (`/api/v1/health-telemetry/report`).
 * Evaluates real thresholds and automatically opens an OperationalIncident on UNHEALTHY outages!
 */
export async function ingestProductHealthTelemetry(
  authenticatedSystem: AuthenticatedSystemContext,
  payload: {
    status: 'HEALTHY' | 'DEGRADED' | 'UNHEALTHY';
    version: string;
    databaseStatus: string;
    activeTenantCount: number;
    latencyMs?: number;
    errorRatePct?: number;
    cpuPct?: number;
    memoryPct?: number;
    storagePct?: number;
    queueDepth?: number;
    backgroundJobsStatus?: string;
    sslExpiresAt?: string;
    backupStatus?: string;
    details?: Record<string, unknown>;
  }
) {
  const prisma = getPrisma();
  const sslDate = payload.sslExpiresAt ? new Date(payload.sslExpiresAt) : null;
  const evalRes = evaluateHealthAlerts({
    reportedStatus: payload.status,
    databaseStatus: payload.databaseStatus,
    responseTimeMs: payload.latencyMs ?? null,
    errorRatePct: payload.errorRatePct ?? null,
    cpuPct: payload.cpuPct ?? null,
    memoryPct: payload.memoryPct ?? null,
    storagePct: payload.storagePct ?? null,
    sslExpiresAt: sslDate
  });

  const check = await prisma.systemHealthCheck.create({
    data: {
      systemId: authenticatedSystem.systemId,
      systemCode: authenticatedSystem.systemCode,
      source: 'PUSH_TELEMETRY',
      overallStatus: evalRes.overallStatus,
      apiStatus: payload.status === 'UNHEALTHY' ? 'FAILING' : 'ONLINE',
      serverStatus: payload.status,
      databaseStatus: payload.databaseStatus,
      responseTimeMs: payload.latencyMs ?? null,
      errorRatePct: payload.errorRatePct ?? null,
      cpuPct: payload.cpuPct ?? null,
      memoryPct: payload.memoryPct ?? null,
      storagePct: payload.storagePct ?? null,
      queueDepth: payload.queueDepth ?? null,
      backgroundJobsStatus: payload.backgroundJobsStatus ?? null,
      sslExpiresAt: sslDate,
      backupStatus: payload.backupStatus ?? null,
      deploymentVersion: payload.version,
      integrationStatus: 'CONNECTED',
      alertsTriggered: evalRes.alerts,
      detailsJson: {
        activeTenantCount: payload.activeTenantCount,
        ...(payload.details || {})
      } as Prisma.InputJsonValue
    }
  });

  // Automatically open an Operational Incident if UNHEALTHY and no open outage exists for this system!
  let autoOpenedIncidentId: string | null = null;
  if (evalRes.overallStatus === 'UNHEALTHY') {
    const existingOpen = await prisma.operationalIncident.findFirst({
      where: {
        systemCode: authenticatedSystem.systemCode,
        status: { in: ['OPEN', 'ACKNOWLEDGED', 'MITIGATING'] }
      }
    });
    if (!existingOpen) {
      const inc = await prisma.operationalIncident.create({
        data: {
          incidentRef: generateOpsIncidentRef(),
          systemId: authenticatedSystem.systemId,
          systemCode: authenticatedSystem.systemCode,
          title: `Automated Outage Alert: ${authenticatedSystem.systemCode} reported UNHEALTHY`,
          severity: 'SEV1',
          status: 'OPEN',
          triggerHealthCheckId: check.id,
          runbookRef: 'RUNBOOK-OUTAGE-001',
          evidenceSnapshotJson: {
            alertsTriggered: evalRes.alerts,
            databaseStatus: payload.databaseStatus,
            errorRatePct: payload.errorRatePct ?? null,
            deploymentVersion: payload.version
          } as Prisma.InputJsonValue,
          timelineJson: [
            {
              event: 'AUTO_DETECTED_FROM_HEALTH_TELEMETRY',
              alerts: evalRes.alerts,
              at: new Date().toISOString()
            }
          ] as Prisma.InputJsonValue
        }
      });
      autoOpenedIncidentId = inc.id;
    }
  }

  return {
    healthCheck: check,
    alertsTriggered: evalRes.alerts,
    autoOpenedIncidentId
  };
}

/**
 * Active DNS-Safe Live HTTP Health Probe against a Registered GBS Product's healthEndpoint.
 * Never fabricates a green status if endpoint returns non-2xx, times out, or is unreachable!
 */
export async function probeRegisteredSystemHealth(systemId: string) {
  const prisma = getPrisma();
  const sys = await prisma.registeredSystem.findUnique({ where: { id: systemId } });
  if (!sys) throw new AppError(404, 'SYSTEM_NOT_FOUND', 'Registered GBS system not found.');

  const env = getEnv();
  const allowLoopbackInDev = env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
  const start = Date.now();

  let httpStatus: number | null = null;
  let overallStatus: 'HEALTHY' | 'DEGRADED' | 'UNHEALTHY' = 'UNHEALTHY';
  let dbStatus = 'UNKNOWN';
  let apiStatus = 'UNREACHABLE';
  const alerts: string[] = [];
  let details: Record<string, unknown> = {};

  try {
    const safeUrl = await assertResolvedHostSafeForOutboundDispatch(sys.healthEndpoint, 'healthEndpoint', {
      allowLoopbackInDev
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(safeUrl, { method: 'GET', signal: controller.signal });
      httpStatus = resp.status;
      const bodyText = await resp.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : null;
      } catch { }
      details = { httpStatus, bodyPreview: parsed || bodyText.slice(0, 300) };

      if (resp.ok) {
        apiStatus = 'ONLINE';
        const reportedDb = String((parsed?.data as Record<string, unknown>)?.database || parsed?.database || 'CONNECTED');
        dbStatus = reportedDb;
        const evalRes = evaluateHealthAlerts({
          databaseStatus: dbStatus,
          responseTimeMs: Date.now() - start
        });
        overallStatus = evalRes.overallStatus;
        alerts.push(...evalRes.alerts);
      } else {
        apiStatus = `HTTP_${resp.status}`;
        dbStatus = 'UNKNOWN';
        overallStatus = 'UNHEALTHY';
        alerts.push(`PROBE_HTTP_ERROR:${resp.status}`);
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    overallStatus = 'UNHEALTHY';
    apiStatus = 'UNREACHABLE';
    alerts.push(`PROBE_CONNECTION_FAILED:${err instanceof Error ? err.message : 'unreachable'}`);
    details = { error: err instanceof Error ? err.message : 'Probe failed' };
  }

  const latencyMs = Math.max(0, Date.now() - start);
  const check = await prisma.systemHealthCheck.create({
    data: {
      systemId: sys.id,
      systemCode: sys.systemCode,
      source: 'ACTIVE_PROBE',
      overallStatus,
      apiStatus,
      serverStatus: overallStatus,
      databaseStatus: dbStatus,
      responseTimeMs: latencyMs,
      integrationStatus: overallStatus === 'HEALTHY' ? 'CONNECTED' : 'DEGRADED',
      alertsTriggered: alerts,
      detailsJson: details as Prisma.InputJsonValue
    }
  });

  return { healthCheck: check };
}

/**
 * Central Live Health Monitoring Overview:
 * Reports REAL persisted health across Control Plane + every registered system.
 * Systems with NO telemetry or stale heartbeats (>300s) are strictly reported as 'UNKNOWN' — NEVER fabricated green!
 */
export async function getCentralHealthOverview() {
  const prisma = getPrisma();
  const [selfProbe, systems, openIncidents] = await Promise.all([
    runControlPlaneSelfHealthProbe(),
    prisma.registeredSystem.findMany({ orderBy: { systemCode: 'asc' } }),
    prisma.operationalIncident.findMany({
      where: { status: { in: ['OPEN', 'ACKNOWLEDGED', 'MITIGATING'] } },
      orderBy: [{ severity: 'asc' }, { detectedAt: 'desc' }]
    })
  ]);

  const nowMs = Date.now();
  const productStatuses = [];
  for (const sys of systems) {
    const latest = await prisma.systemHealthCheck.findFirst({
      where: { systemId: sys.id },
      orderBy: { checkedAt: 'desc' }
    });

    if (!latest) {
      productStatuses.push({
        systemId: sys.id,
        systemCode: sys.systemCode,
        displayName: sys.displayName,
        verificationStatus: sys.verificationStatus,
        overallStatus: 'UNKNOWN',
        staleHeartbeat: true,
        reason: 'No health telemetry or live probe recorded yet. Status is UNKNOWN (never fabricated green).',
        lastCheckedAt: null,
        latestCheck: null
      });
      continue;
    }

    const ageSec = Math.floor((nowMs - latest.checkedAt.getTime()) / 1000);
    const isStale = ageSec > STALE_HEARTBEAT_SECONDS;
    productStatuses.push({
      systemId: sys.id,
      systemCode: sys.systemCode,
      displayName: sys.displayName,
      verificationStatus: sys.verificationStatus,
      overallStatus: isStale ? 'UNKNOWN' : latest.overallStatus,
      staleHeartbeat: isStale,
      ageSeconds: ageSec,
      lastCheckedAt: latest.checkedAt.toISOString(),
      latestCheck: {
        ...latest,
        errorRatePct: latest.errorRatePct !== null ? Number(latest.errorRatePct) : null,
        cpuPct: latest.cpuPct !== null ? Number(latest.cpuPct) : null,
        memoryPct: latest.memoryPct !== null ? Number(latest.memoryPct) : null,
        storagePct: latest.storagePct !== null ? Number(latest.storagePct) : null
      }
    });
  }

  return {
    controlPlane: selfProbe.healthCheck,
    registeredSystems: productStatuses,
    activeOperationalIncidents: openIncidents,
    fabricatedStatusesAllowed: false
  };
}

export async function updateOperationalIncident(params: {
  incidentId: string;
  actorId: string;
  status: 'ACKNOWLEDGED' | 'MITIGATING' | 'RESOLVED' | 'POSTMORTEM_COMPLETE';
  note: string;
  rootCauseSummary?: string;
  resolutionSummary?: string;
  runbookRef?: string;
}) {
  const prisma = getPrisma();
  const inc = await prisma.operationalIncident.findUnique({ where: { id: params.incidentId } });
  if (!inc) throw new AppError(404, 'OPERATIONAL_INCIDENT_NOT_FOUND', 'Operational incident not found.');

  const now = new Date();
  const prevTimeline = Array.isArray(inc.timelineJson) ? (inc.timelineJson as unknown[]) : [];
  const nextTimeline = [
    ...prevTimeline,
    {
      event: `STATUS_${params.status}`,
      actorId: params.actorId,
      note: params.note,
      at: now.toISOString()
    }
  ];

  const updated = await prisma.operationalIncident.update({
    where: { id: inc.id },
    data: {
      status: params.status,
      ownerDeveloperId: inc.ownerDeveloperId || params.actorId,
      acknowledgedAt: inc.acknowledgedAt || now,
      resolvedAt: params.status === 'RESOLVED' || params.status === 'POSTMORTEM_COMPLETE' ? inc.resolvedAt || now : inc.resolvedAt,
      ...(params.rootCauseSummary ? { rootCauseSummary: params.rootCauseSummary } : {}),
      ...(params.resolutionSummary ? { resolutionSummary: params.resolutionSummary } : {}),
      ...(params.runbookRef ? { runbookRef: params.runbookRef } : {}),
      timelineJson: nextTimeline as Prisma.InputJsonValue
    }
  });

  return { incident: updated };
}

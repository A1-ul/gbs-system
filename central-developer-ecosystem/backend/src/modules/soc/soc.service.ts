import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { getPrisma } from '../../core/database/prisma';
import { AppError } from '../../core/errors/AppError';
import type { AuthenticatedSystemContext } from '../../middleware/authenticateSystem';
import { verifyAndConsumeApproval } from '../permissions/approvals.service';
import { appendImmutableAuditEntry } from '../audit-monitoring/auditLedger.service';
import type { IngestSecurityEventInput, SocEventType } from './soc.schemas';

const COVERT_SURVEILLANCE_KEY_PATTERN =
  /covert|webcam|cameraframe|rawimage|facephoto|microphone|miccapture|audiochunk|biometrictemplate|stealth/i;

export function assertNoCovertSurveillancePayload(payload: unknown): void {
  const walk = (node: unknown, path: string): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((item, idx) => walk(item, `${path}[${idx}]`));
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (COVERT_SURVEILLANCE_KEY_PATTERN.test(k)) {
        throw new AppError(
          400,
          'COVERT_SURVEILLANCE_PROHIBITED',
          `Privacy violation blocked at '${path ? `${path}.` : ''}${k}': covert camera, microphone, or intruder image capture is strictly prohibited.`
        );
      }
      walk(v, path ? `${path}.${k}` : k);
    }
  };
  walk(payload, '');
}

const DEFAULT_RISK_RULES: Array<{
  ruleCode: SocEventType;
  displayName: string;
  description: string;
  thresholdCount: number;
  windowSeconds: number;
  baseRiskPoints: number;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  automatedAction:
    | 'ALERT_ONLY'
    | 'EARLY_MONITORING_NOTIFICATION'
    | 'CHALLENGE_MFA'
    | 'REVOKE_SESSION'
    | 'LOCK_ACCOUNT'
    | 'TEMP_BLOCK_IP'
    | 'EMERGENCY_REVIEW';
}> = [
  {
    ruleCode: 'FAILED_LOGIN_2X',
    displayName: 'Early Alert: Two Failed Login Attempts',
    description: 'Triggers an informational monitoring notification to authorised security personnel after 2 failed login attempts without assuming criminal intent.',
    thresholdCount: 2,
    windowSeconds: 900,
    baseRiskPoints: 35,
    severity: 'MEDIUM',
    automatedAction: 'EARLY_MONITORING_NOTIFICATION'
  },
  {
    ruleCode: 'FAILED_LOGIN_LOCKOUT',
    displayName: 'Account Lockout After Repeated Failures',
    description: 'Locks account after repeated failed login attempts exceeding lockout threshold.',
    thresholdCount: 5,
    windowSeconds: 1800,
    baseRiskPoints: 85,
    severity: 'CRITICAL',
    automatedAction: 'LOCK_ACCOUNT'
  },
  {
    ruleCode: 'PASSWORD_SPRAY',
    displayName: 'Distributed Password Spray Detection',
    description: 'Detects a single source IP failing logins across multiple distinct protected accounts.',
    thresholdCount: 4,
    windowSeconds: 600,
    baseRiskPoints: 80,
    severity: 'HIGH',
    automatedAction: 'TEMP_BLOCK_IP'
  },
  {
    ruleCode: 'CREDENTIAL_STUFFING',
    displayName: 'Credential Stuffing Burst',
    description: 'High-rate automated credential replay across accounts or products.',
    thresholdCount: 6,
    windowSeconds: 300,
    baseRiskPoints: 85,
    severity: 'CRITICAL',
    automatedAction: 'TEMP_BLOCK_IP'
  },
  {
    ruleCode: 'SUSPICIOUS_IP',
    displayName: 'Suspicious IP Activity',
    description: 'Authentication or API calls from flagged high-risk source IPs.',
    thresholdCount: 1,
    windowSeconds: 900,
    baseRiskPoints: 50,
    severity: 'MEDIUM',
    automatedAction: 'CHALLENGE_MFA'
  },
  {
    ruleCode: 'UNUSUAL_DEVICE',
    displayName: 'Unrecognised Device Fingerprint',
    description: 'Login or session activity from a previously unseen client fingerprint.',
    thresholdCount: 1,
    windowSeconds: 900,
    baseRiskPoints: 45,
    severity: 'MEDIUM',
    automatedAction: 'CHALLENGE_MFA'
  },
  {
    ruleCode: 'ABNORMAL_LOGIN_LOCATION',
    displayName: 'Abnormal Network Login Location',
    description: 'Login originating from an unusual country or ASN compared to account baseline (network-derived only).',
    thresholdCount: 1,
    windowSeconds: 900,
    baseRiskPoints: 55,
    severity: 'MEDIUM',
    automatedAction: 'CHALLENGE_MFA'
  },
  {
    ruleCode: 'IMPOSSIBLE_TRAVEL',
    displayName: 'Impossible Travel Velocity Indicator',
    description: 'Two consecutive network-derived locations separated by impossible physical travel speed (>900 km/h).',
    thresholdCount: 1,
    windowSeconds: 3600,
    baseRiskPoints: 90,
    severity: 'CRITICAL',
    automatedAction: 'REVOKE_SESSION'
  },
  {
    ruleCode: 'OTP_FAILURES',
    displayName: 'Repeated OTP / MFA Verification Failures',
    description: 'Repeated invalid TOTP or recovery code verification attempts.',
    thresholdCount: 3,
    windowSeconds: 600,
    baseRiskPoints: 65,
    severity: 'HIGH',
    automatedAction: 'CHALLENGE_MFA'
  },
  {
    ruleCode: 'PASSWORD_RESET_ABUSE',
    displayName: 'Password Reset Endpoint Abuse',
    description: 'Abnormal rate of password reset requests targeting accounts.',
    thresholdCount: 4,
    windowSeconds: 900,
    baseRiskPoints: 60,
    severity: 'HIGH',
    automatedAction: 'TEMP_BLOCK_IP'
  },
  {
    ruleCode: 'PRIVILEGE_ESCALATION',
    displayName: 'Privilege Escalation Attempt',
    description: 'Unauthorized role modification, permission bypass, or self-approval attempt.',
    thresholdCount: 1,
    windowSeconds: 3600,
    baseRiskPoints: 90,
    severity: 'CRITICAL',
    automatedAction: 'REVOKE_SESSION'
  },
  {
    ruleCode: 'CROSS_TENANT_ATTEMPT',
    displayName: 'Cross-Tenant Isolation Probe',
    description: 'Attempt to query, mutate, or hijack resources belonging to a different tenant or GBS product.',
    thresholdCount: 1,
    windowSeconds: 3600,
    baseRiskPoints: 92,
    severity: 'CRITICAL',
    automatedAction: 'EMERGENCY_REVIEW'
  },
  {
    ruleCode: 'SUSPICIOUS_API_TRAFFIC',
    displayName: 'Suspicious API Traffic Pattern',
    description: 'Malformed request floods, fuzzing, or systematic route probing.',
    thresholdCount: 5,
    windowSeconds: 300,
    baseRiskPoints: 60,
    severity: 'HIGH',
    automatedAction: 'TEMP_BLOCK_IP'
  },
  {
    ruleCode: 'SESSION_HIJACK',
    displayName: 'Session Hijack / Token Reuse Indicator',
    description: 'Refresh token family replay or concurrent conflicting session binding.',
    thresholdCount: 1,
    windowSeconds: 3600,
    baseRiskPoints: 95,
    severity: 'CRITICAL',
    automatedAction: 'REVOKE_SESSION'
  },
  {
    ruleCode: 'UNAUTHORIZED_ADMIN_OP',
    displayName: 'Unauthorized Admin Operation Attempt',
    description: 'Unpermitted attempt to execute privileged administrative APIs.',
    thresholdCount: 1,
    windowSeconds: 900,
    baseRiskPoints: 75,
    severity: 'HIGH',
    automatedAction: 'REVOKE_SESSION'
  },
  {
    ruleCode: 'PAYMENT_TAMPERING',
    displayName: 'Payment Webhook / Amount Manipulation',
    description: 'Invalid merchant webhook signature, amount mismatch, or currency spoofing attempt.',
    thresholdCount: 1,
    windowSeconds: 3600,
    baseRiskPoints: 95,
    severity: 'CRITICAL',
    automatedAction: 'EMERGENCY_REVIEW'
  },
  {
    ruleCode: 'LICENSE_TAMPERING',
    displayName: 'Cryptographic License Certificate Tampering',
    description: 'Invalid Ed25519 license signature or forged tenant entitlement payload.',
    thresholdCount: 1,
    windowSeconds: 3600,
    baseRiskPoints: 95,
    severity: 'CRITICAL',
    automatedAction: 'EMERGENCY_REVIEW'
  },
  {
    ruleCode: 'CONFIG_TAMPERING',
    displayName: 'Unauthorized System Configuration Change',
    description: 'Attempted modification of critical system security or pricing configuration outside governance.',
    thresholdCount: 1,
    windowSeconds: 3600,
    baseRiskPoints: 85,
    severity: 'HIGH',
    automatedAction: 'EMERGENCY_REVIEW'
  },
  {
    ruleCode: 'CREDENTIAL_MISUSE',
    displayName: 'Integration Credential Replay / Spoofing',
    description: 'Service-to-service credential replay, wrong systemCode claim, or forged signature.',
    thresholdCount: 1,
    windowSeconds: 900,
    baseRiskPoints: 88,
    severity: 'CRITICAL',
    automatedAction: 'EMERGENCY_REVIEW'
  },
  {
    ruleCode: 'COMMAND_FORGERY',
    displayName: 'Signed Central Command Forgery / Replay',
    description: 'Attempt to deliver tampered, expired, or replayed Layer A command envelope.',
    thresholdCount: 1,
    windowSeconds: 900,
    baseRiskPoints: 95,
    severity: 'CRITICAL',
    automatedAction: 'EMERGENCY_REVIEW'
  }
];

let rulesSeededInProcess = false;

export async function ensureDefaultRiskRules() {
  if (rulesSeededInProcess) return;
  const prisma = getPrisma();
  for (const r of DEFAULT_RISK_RULES) {
    await prisma.securityRiskRule.upsert({
      where: { ruleCode: r.ruleCode },
      create: {
        ruleCode: r.ruleCode,
        displayName: r.displayName,
        description: r.description,
        thresholdCount: r.thresholdCount,
        windowSeconds: r.windowSeconds,
        baseRiskPoints: r.baseRiskPoints,
        severity: r.severity,
        automatedAction: r.automatedAction,
        enabled: true
      },
      update: {}
    });
  }
  rulesSeededInProcess = true;
}

export function resetSocRuleSeedFlagForTest() {
  rulesSeededInProcess = false;
}

function generateIncidentCode(): string {
  const year = new Date().getUTCFullYear();
  return `INC-${year}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

/**
 * Computes Haversine surface distance (km) strictly from approximate network coordinates
 * to evaluate impossible-travel velocity indicators without covert device GPS tracking.
 */
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function maxSeverity(
  a: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL',
  b?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
): 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' {
  if (!b) return a;
  const rank = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
  return rank[a] >= rank[b] ? a : b;
}

/**
 * Core Central Control Plane SOC Incident Recorder & Rule Evaluator.
 * Invoked automatically from both Control Plane Identity/Governance events and signed Layer B product telemetry.
 */
export async function recordAndEvaluateSecurityIncident(params: {
  systemId?: string | null;
  tenantId?: string | null;
  protectedAccountRef: string;
  eventType: SocEventType;
  requestedSeverity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  ipAddress: string;
  deviceSummary: string;
  approxNetworkLocation?: { countryCode?: string; city?: string; lat?: number; lon?: number } | null;
  detectionReason: string;
  metadata?: Record<string, unknown>;
}) {
  assertNoCovertSurveillancePayload(params.metadata || {});
  assertNoCovertSurveillancePayload({ detectionReason: params.detectionReason, deviceSummary: params.deviceSummary });

  await ensureDefaultRiskRules();
  const prisma = getPrisma();
  const rule = await prisma.securityRiskRule.findUnique({ where: { ruleCode: params.eventType } });

  const severity = rule && rule.enabled
    ? maxSeverity(rule.severity as 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL', params.requestedSeverity)
    : params.requestedSeverity || 'MEDIUM';

  const baseRisk = rule && rule.enabled ? rule.baseRiskPoints : 40;
  const riskScore = Math.min(100, Math.max(0, baseRisk));
  const securityAction = rule && rule.enabled ? rule.automatedAction : 'ALERT_ONLY';

  const approxLocString = params.approxNetworkLocation
    ? [
        params.approxNetworkLocation.city,
        params.approxNetworkLocation.countryCode,
        '(network-derived approximate)'
      ]
        .filter(Boolean)
        .join(', ')
    : null;

  const incident = await prisma.securityIncident.create({
    data: {
      incidentCode: generateIncidentCode(),
      systemId: params.systemId || null,
      tenantId: params.tenantId || null,
      protectedAccountRef: params.protectedAccountRef.trim().slice(0, 160),
      eventType: params.eventType,
      severity,
      riskScore,
      ipAddress: params.ipAddress.trim().slice(0, 64),
      deviceSummary: params.deviceSummary.trim().slice(0, 256) || 'Unknown client',
      approxNetworkLocation: approxLocString,
      detectionReason: params.detectionReason.trim().slice(0, 500),
      securityAction,
      investigationStatus: 'OPEN',
      notifiedRoles: ['DEVELOPER_OWNER', 'SECURITY_ADMIN'],
      metadataJson: {
        ...(params.metadata || {}),
        ...(params.approxNetworkLocation ? { approxNetworkCoordinates: params.approxNetworkLocation } : {}),
        privacyGuarantee: 'NO_COVERT_CAMERA_MICROPHONE_OR_EXACT_GPS'
      } as Prisma.InputJsonValue
    }
  });

  // Apply automatic protective response configured by the risk rule (if not loopback self-DoS on developer test loop)
  if (
    securityAction === 'TEMP_BLOCK_IP' &&
    params.ipAddress &&
    params.ipAddress !== 'unknown' &&
    params.ipAddress !== '127.0.0.1' &&
    params.ipAddress !== '::1'
  ) {
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    await prisma.securityIpBlock.upsert({
      where: { ipAddress: params.ipAddress },
      create: {
        ipAddress: params.ipAddress,
        reason: `Automated SOC rule '${params.eventType}' (${incident.incidentCode})`,
        incidentId: incident.id,
        expiresAt
      },
      update: {
        reason: `Automated SOC rule '${params.eventType}' (${incident.incidentCode})`,
        incidentId: incident.id,
        expiresAt,
        revokedAt: null,
        revokedById: null
      }
    });
  }

  return { incident, ruleApplied: rule?.ruleCode || params.eventType };
}

/**
 * Signed Layer B -> Layer A Security Event Ingestion with real-time correlation:
 * - Blocks covert capture telemetry
 * - Verifies tenant ownership strictly under authenticatedSystem.systemId
 * - Evaluates 2-attempt early alerts, password spraying (distinct accounts per IP), and impossible travel!
 */
export async function ingestSystemSecurityEvent(
  authenticatedSystem: AuthenticatedSystemContext,
  input: IngestSecurityEventInput
) {
  assertNoCovertSurveillancePayload(input);
  await ensureDefaultRiskRules();
  const prisma = getPrisma();

  // Strictly scope optional tenantId / tenantUid to the reporting authenticated system!
  let resolvedTenantId: string | null = null;
  if (input.tenantId || input.tenantUid) {
    const tenant = await prisma.globalTenant.findFirst({
      where: {
        systemId: authenticatedSystem.systemId,
        ...(input.tenantId ? { id: input.tenantId } : { tenantUid: input.tenantUid!.trim().toUpperCase() })
      }
    });
    if (!tenant) {
      throw new AppError(
        403,
        'CROSS_SYSTEM_TENANT_FORBIDDEN',
        'System may only report security incidents for tenants registered under its own verified systemId.'
      );
    }
    resolvedTenantId = tenant.id;
  }

  // Detect correlated Impossible Travel if approximate network lat/lon differs drastically from prior recent login
  let effectiveEventType: SocEventType = input.eventType;
  let correlatedNote = '';

  if (
    input.approxNetworkLocation?.lat !== undefined &&
    input.approxNetworkLocation?.lon !== undefined &&
    input.protectedAccountRef !== 'unknown-account'
  ) {
    const prevIncident = await prisma.securityIncident.findFirst({
      where: {
        protectedAccountRef: input.protectedAccountRef,
        occurredAt: { gte: new Date(Date.now() - 2 * 60 * 60 * 1000) }
      },
      orderBy: { occurredAt: 'desc' }
    });
    const prevCoords = (prevIncident?.metadataJson as Record<string, unknown> | null)?.approxNetworkCoordinates as
      | { lat?: number; lon?: number }
      | undefined;
    if (prevIncident && prevCoords?.lat !== undefined && prevCoords?.lon !== undefined) {
      const distKm = haversineKm(
        prevCoords.lat,
        prevCoords.lon,
        input.approxNetworkLocation.lat,
        input.approxNetworkLocation.lon
      );
      const hoursElapsed = Math.max(0.01, (Date.now() - prevIncident.occurredAt.getTime()) / (60 * 60 * 1000));
      const speedKmh = distKm / hoursElapsed;
      if (distKm >= 800 && speedKmh > 900) {
        effectiveEventType = 'IMPOSSIBLE_TRAVEL';
        correlatedNote = ` [Correlated Impossible Travel: ~${Math.round(distKm)} km network shift in ${hoursElapsed.toFixed(2)}h (~${Math.round(speedKmh)} km/h)]`;
      }
    }
  }

  // Record primary incident
  const primary = await recordAndEvaluateSecurityIncident({
    systemId: authenticatedSystem.systemId,
    tenantId: resolvedTenantId,
    protectedAccountRef: input.protectedAccountRef,
    eventType: effectiveEventType,
    requestedSeverity: input.severity,
    ipAddress: input.sourceIp,
    deviceSummary: input.deviceSummary,
    approxNetworkLocation: input.approxNetworkLocation || null,
    detectionReason: `${input.summary}${correlatedNote}`,
    metadata: {
      ...input.metadata,
      reportingSystemCode: authenticatedSystem.systemCode,
      reportingKeyId: authenticatedSystem.keyId
    }
  });

  // Correlate Password Spraying across multiple distinct accounts from the same IP
  let secondarySprayIncidentId: string | null = null;
  if (
    (effectiveEventType === 'FAILED_LOGIN_2X' || effectiveEventType === 'FAILED_LOGIN_LOCKOUT') &&
    input.sourceIp !== 'unknown'
  ) {
    const sprayRule = await prisma.securityRiskRule.findUnique({ where: { ruleCode: 'PASSWORD_SPRAY' } });
    if (sprayRule && sprayRule.enabled) {
      const since = new Date(Date.now() - sprayRule.windowSeconds * 1000);
      const recentFromIp = await prisma.securityIncident.findMany({
        where: {
          ipAddress: input.sourceIp,
          eventType: { in: ['FAILED_LOGIN_2X', 'FAILED_LOGIN_LOCKOUT'] },
          occurredAt: { gte: since }
        },
        select: { protectedAccountRef: true }
      });
      const distinctAccounts = new Set(recentFromIp.map((r) => r.protectedAccountRef));
      if (distinctAccounts.size >= sprayRule.thresholdCount) {
        const alreadyOpenSpray = await prisma.securityIncident.findFirst({
          where: {
            ipAddress: input.sourceIp,
            eventType: 'PASSWORD_SPRAY',
            occurredAt: { gte: since }
          }
        });
        if (!alreadyOpenSpray) {
          const spray = await recordAndEvaluateSecurityIncident({
            systemId: authenticatedSystem.systemId,
            tenantId: resolvedTenantId,
            protectedAccountRef: `multi-account-spray(${distinctAccounts.size})`,
            eventType: 'PASSWORD_SPRAY',
            requestedSeverity: 'HIGH',
            ipAddress: input.sourceIp,
            deviceSummary: input.deviceSummary,
            approxNetworkLocation: input.approxNetworkLocation || null,
            detectionReason: `Automated correlation detected failed login attempts from IP ${input.sourceIp} targeting ${distinctAccounts.size} distinct accounts within ${sprayRule.windowSeconds}s.`,
            metadata: { targetedAccountsCount: distinctAccounts.size, triggerIncidentCode: primary.incident.incidentCode }
          });
          secondarySprayIncidentId = spray.incident.id;
        }
      }
    }
  }

  return {
    incident: primary.incident,
    correlatedSprayIncidentId: secondarySprayIncidentId
  };
}

export async function listRiskRules() {
  await ensureDefaultRiskRules();
  const prisma = getPrisma();
  const rules = await prisma.securityRiskRule.findMany({ orderBy: { ruleCode: 'asc' } });
  return { rules };
}

export async function updateRiskRule(
  ruleCode: string,
  actorId: string,
  patch: {
    thresholdCount?: number;
    windowSeconds?: number;
    baseRiskPoints?: number;
    severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    automatedAction?:
      | 'ALERT_ONLY'
      | 'EARLY_MONITORING_NOTIFICATION'
      | 'CHALLENGE_MFA'
      | 'REVOKE_SESSION'
      | 'LOCK_ACCOUNT'
      | 'TEMP_BLOCK_IP'
      | 'EMERGENCY_REVIEW';
    enabled?: boolean;
  }
) {
  await ensureDefaultRiskRules();
  const prisma = getPrisma();
  const code = ruleCode.trim().toUpperCase();
  const existing = await prisma.securityRiskRule.findUnique({ where: { ruleCode: code } });
  if (!existing) {
    throw new AppError(404, 'RISK_RULE_NOT_FOUND', `Security risk rule '${code}' not found.`);
  }
  const updated = await prisma.securityRiskRule.update({
    where: { ruleCode: code },
    data: {
      ...patch,
      updatedById: actorId
    }
  });
  return { rule: updated };
}

export async function listSecurityIncidents(query: {
  systemCode?: string;
  tenantId?: string;
  eventType?: string;
  severity?: string;
  investigationStatus?: string;
  minRiskScore?: number;
  ipAddress?: string;
  page: number;
  limit: number;
}) {
  const prisma = getPrisma();
  const where: Prisma.SecurityIncidentWhereInput = {};
  if (query.systemCode) where.system = { systemCode: query.systemCode.trim().toUpperCase() };
  if (query.tenantId) where.tenantId = query.tenantId;
  if (query.eventType) where.eventType = query.eventType;
  if (query.severity) where.severity = query.severity;
  if (query.investigationStatus) where.investigationStatus = query.investigationStatus;
  if (query.minRiskScore !== undefined) where.riskScore = { gte: query.minRiskScore };
  if (query.ipAddress) where.ipAddress = query.ipAddress.trim();

  const skip = (query.page - 1) * query.limit;
  const [total, rows, statusGroups] = await Promise.all([
    prisma.securityIncident.count({ where }),
    prisma.securityIncident.findMany({
      where,
      skip,
      take: query.limit,
      orderBy: { occurredAt: 'desc' },
      include: {
        system: { select: { systemCode: true, displayName: true } },
        tenant: { select: { id: true, tenantUid: true, officialName: true } }
      }
    }),
    prisma.securityIncident.groupBy({
      by: ['investigationStatus'],
      _count: { _all: true }
    })
  ]);

  const countsByStatus: Record<string, number> = {};
  for (const g of statusGroups) countsByStatus[g.investigationStatus] = g._count._all;

  return {
    incidents: rows,
    countsByStatus,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit))
    }
  };
}

export async function listSecurityNotificationsForRole(role: string) {
  const prisma = getPrisma();
  const alerts = await prisma.securityIncident.findMany({
    where: {
      notifiedRoles: { has: role },
      investigationStatus: { in: ['OPEN', 'INVESTIGATING'] }
    },
    orderBy: [{ riskScore: 'desc' }, { occurredAt: 'desc' }],
    take: 50,
    include: {
      system: { select: { systemCode: true, displayName: true } },
      tenant: { select: { tenantUid: true, officialName: true } }
    }
  });
  return {
    unacknowledgedCount: alerts.filter((a) => !a.acknowledgedAt).length,
    alerts
  };
}

export async function acknowledgeAndUpdateIncident(params: {
  incidentId: string;
  actorId: string;
  investigationStatus: 'INVESTIGATING' | 'CONTAINED' | 'RESOLVED' | 'FALSE_POSITIVE';
  resolutionNotes: string;
  containmentAction: 'NONE' | 'TEMP_BLOCK_IP' | 'REVOKE_DEVELOPER_SESSIONS';
  blockDurationMinutes: number;
}) {
  const prisma = getPrisma();
  const incident = await prisma.securityIncident.findUnique({ where: { id: params.incidentId } });
  if (!incident) {
    throw new AppError(404, 'INCIDENT_NOT_FOUND', 'Security incident not found.');
  }

  const now = new Date();
  const isClosed = params.investigationStatus === 'RESOLVED' || params.investigationStatus === 'FALSE_POSITIVE';

  let containmentResult: Record<string, unknown> = { action: 'NONE' };

  const updated = await prisma.$transaction(async (tx) => {
    if (params.containmentAction === 'TEMP_BLOCK_IP' && incident.ipAddress && incident.ipAddress !== 'unknown') {
      const expiresAt = new Date(now.getTime() + params.blockDurationMinutes * 60 * 1000);
      await tx.securityIpBlock.upsert({
        where: { ipAddress: incident.ipAddress },
        create: {
          ipAddress: incident.ipAddress,
          reason: `SOC Containment (${incident.incidentCode}): ${params.resolutionNotes}`,
          incidentId: incident.id,
          blockedById: params.actorId,
          expiresAt
        },
        update: {
          reason: `SOC Containment (${incident.incidentCode}): ${params.resolutionNotes}`,
          incidentId: incident.id,
          blockedById: params.actorId,
          expiresAt,
          revokedAt: null,
          revokedById: null
        }
      });
      containmentResult = { action: 'TEMP_BLOCK_IP', ipAddress: incident.ipAddress, expiresAt: expiresAt.toISOString() };
    } else if (params.containmentAction === 'REVOKE_DEVELOPER_SESSIONS') {
      const targetDev = await tx.developerUser.findUnique({ where: { email: incident.protectedAccountRef.toLowerCase() } });
      if (targetDev) {
        const res = await tx.developerSession.updateMany({
          where: { developerId: targetDev.id, revokedAt: null },
          data: { revokedAt: now, revokedReason: `SOC_INCIDENT_${incident.incidentCode}` }
        });
        containmentResult = { action: 'REVOKE_DEVELOPER_SESSIONS', developerId: targetDev.id, revokedCount: res.count };
      }
    }

    return tx.securityIncident.update({
      where: { id: incident.id },
      data: {
        investigationStatus: params.investigationStatus,
        resolutionNotes: params.resolutionNotes,
        acknowledgedAt: incident.acknowledgedAt || now,
        acknowledgedById: incident.acknowledgedById || params.actorId,
        resolvedById: isClosed ? params.actorId : incident.resolvedById,
        resolvedAt: isClosed ? now : null
      }
    });
  });

  return { incident: updated, containment: containmentResult };
}

export async function isIpTemporarilyBlocked(ipAddress: string): Promise<{ blocked: boolean; reason?: string; expiresAt?: Date }> {
  if (!ipAddress || ipAddress === 'unknown') return { blocked: false };
  const prisma = getPrisma();
  const block = await prisma.securityIpBlock.findUnique({ where: { ipAddress } });
  const now = new Date();
  if (!block || block.revokedAt || block.expiresAt <= now) {
    return { blocked: false };
  }
  return { blocked: true, reason: block.reason, expiresAt: block.expiresAt };
}

export async function revokeIpBlock(ipBlockId: string, actorId: string) {
  const prisma = getPrisma();
  const row = await prisma.securityIpBlock.findUnique({ where: { id: ipBlockId } });
  if (!row || row.revokedAt) {
    throw new AppError(404, 'IP_BLOCK_NOT_FOUND', 'Active IP block entry not found.');
  }
  return prisma.securityIpBlock.update({
    where: { id: row.id },
    data: { revokedAt: new Date(), revokedById: actorId }
  });
}

export async function listActiveIpBlocks() {
  const prisma = getPrisma();
  const blocks = await prisma.securityIpBlock.findMany({
    where: { revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' }
  });
  return { blocks };
}

/**
 * Dual-Approved Platform / System / Tenant Emergency Lockdown.
 */
export async function triggerEmergencyLockdown(params: {
  actorId: string;
  scope: 'CONTROL_PLANE' | 'SYSTEM' | 'TENANT';
  targetSystemCode?: string;
  targetTenantId?: string;
  reason: string;
  approvalRequestId: string;
}) {
  const prisma = getPrisma();
  let targetSystemId: string | null = null;
  if (params.targetSystemCode) {
    const sys = await prisma.registeredSystem.findUnique({
      where: { systemCode: params.targetSystemCode.trim().toUpperCase() }
    });
    if (!sys) throw new AppError(404, 'SYSTEM_NOT_FOUND', 'Target system not found.');
    targetSystemId = sys.id;
  }

  const targetEntityId = params.targetTenantId || targetSystemId || 'GLOBAL_CONTROL_PLANE';
  await verifyAndConsumeApproval({
    approvalRequestId: params.approvalRequestId,
    expectedActionType: 'EMERGENCY_LOCKDOWN',
    expectedTargetEntityId: targetEntityId,
    expectedPayload: {
      scope: params.scope,
      ...(params.targetSystemCode ? { targetSystemCode: params.targetSystemCode.trim().toUpperCase() } : {}),
      ...(params.targetTenantId ? { targetTenantId: params.targetTenantId } : {}),
      reason: params.reason
    },
    executorId: params.actorId
  });

  const lockdown = await prisma.emergencyLockdown.create({
    data: {
      scope: params.scope,
      targetSystemId,
      targetTenantId: params.targetTenantId || null,
      reason: params.reason,
      status: 'ACTIVE',
      initiatedById: params.actorId,
      approvalRequestId: params.approvalRequestId
    }
  });

  await appendImmutableAuditEntry({
    actorType: 'DEVELOPER',
    actorId: params.actorId,
    actorIdentity: params.actorId,
    systemId: targetSystemId,
    tenantId: params.targetTenantId || null,
    operation: 'EMERGENCY_LOCKDOWN_ACTIVATED',
    previousState: { lockdownStatus: 'NONE' },
    newState: { lockdownStatus: 'ACTIVE', scope: params.scope, lockdownId: lockdown.id },
    approvalId: params.approvalRequestId,
    result: 'SUCCESS',
    securityContext: { reason: params.reason }
  }).catch(() => { });

  return { lockdown };
}

export async function liftEmergencyLockdown(lockdownId: string, actorId: string, liftedReason: string) {
  const prisma = getPrisma();
  const existing = await prisma.emergencyLockdown.findUnique({ where: { id: lockdownId } });
  if (!existing || existing.status !== 'ACTIVE') {
    throw new AppError(404, 'LOCKDOWN_NOT_FOUND', 'Active emergency lockdown not found.');
  }
  const updated = await prisma.emergencyLockdown.update({
    where: { id: existing.id },
    data: {
      status: 'LIFTED',
      liftedById: actorId,
      liftedReason,
      liftedAt: new Date()
    }
  });
  await appendImmutableAuditEntry({
    actorType: 'DEVELOPER',
    actorId,
    actorIdentity: actorId,
    systemId: existing.targetSystemId,
    tenantId: existing.targetTenantId,
    operation: 'EMERGENCY_LOCKDOWN_LIFTED',
    previousState: { lockdownStatus: 'ACTIVE', lockdownId: existing.id },
    newState: { lockdownStatus: 'LIFTED', liftedReason },
    result: 'SUCCESS',
    securityContext: { scope: existing.scope }
  }).catch(() => { });
  return { lockdown: updated };
}

export async function getActiveEmergencyLockdowns() {
  const prisma = getPrisma();
  const lockdowns = await prisma.emergencyLockdown.findMany({
    where: { status: 'ACTIVE' },
    orderBy: { createdAt: 'desc' }
  });
  return { activeCount: lockdowns.length, lockdowns };
}

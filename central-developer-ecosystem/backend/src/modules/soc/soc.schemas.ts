import { z } from 'zod';

export const SOC_EVENT_TYPES = [
  'FAILED_LOGIN_2X',
  'FAILED_LOGIN_LOCKOUT',
  'PASSWORD_SPRAY',
  'CREDENTIAL_STUFFING',
  'SUSPICIOUS_IP',
  'UNUSUAL_DEVICE',
  'ABNORMAL_LOGIN_LOCATION',
  'IMPOSSIBLE_TRAVEL',
  'OTP_FAILURES',
  'PASSWORD_RESET_ABUSE',
  'PRIVILEGE_ESCALATION',
  'CROSS_TENANT_ATTEMPT',
  'SUSPICIOUS_API_TRAFFIC',
  'SESSION_HIJACK',
  'UNAUTHORIZED_ADMIN_OP',
  'PAYMENT_TAMPERING',
  'LICENSE_TAMPERING',
  'CONFIG_TAMPERING',
  'CREDENTIAL_MISUSE',
  'COMMAND_FORGERY'
] as const;

export type SocEventType = (typeof SOC_EVENT_TYPES)[number];

export const SOC_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export const SOC_AUTOMATED_ACTIONS = [
  'ALERT_ONLY',
  'EARLY_MONITORING_NOTIFICATION',
  'CHALLENGE_MFA',
  'REVOKE_SESSION',
  'LOCK_ACCOUNT',
  'TEMP_BLOCK_IP',
  'EMERGENCY_REVIEW'
] as const;

export const ingestSecurityEventSchema = z
  .object({
    eventType: z.enum(SOC_EVENT_TYPES),
    severity: z.enum(SOC_SEVERITIES).optional(),
    tenantId: z.string().uuid().optional(),
    tenantUid: z.string().trim().min(6).max(64).optional(),
    protectedAccountRef: z.string().trim().min(2).max(160).default('unknown-account'),
    sourceIp: z.string().trim().min(3).max(64).default('unknown'),
    deviceSummary: z.string().trim().min(2).max(256).default('Unknown client'),
    approxNetworkLocation: z
      .object({
        countryCode: z.string().trim().length(2).optional(),
        city: z.string().trim().max(100).optional(),
        lat: z.number().min(-90).max(90).optional(),
        lon: z.number().min(-180).max(180).optional()
      })
      .strict()
      .optional(),
    summary: z.string().trim().min(5).max(500),
    metadata: z.record(z.unknown()).default({})
  })
  .strict();

export const updateRiskRuleSchema = z
  .object({
    thresholdCount: z.number().int().min(1).max(1000).optional(),
    windowSeconds: z.number().int().min(10).max(86400).optional(),
    baseRiskPoints: z.number().int().min(0).max(100).optional(),
    severity: z.enum(SOC_SEVERITIES).optional(),
    automatedAction: z.enum(SOC_AUTOMATED_ACTIONS).optional(),
    enabled: z.boolean().optional()
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, {
    message: 'Provide at least one risk rule field to update.'
  });

export const listIncidentsQuerySchema = z.object({
  systemCode: z.string().trim().max(48).optional(),
  tenantId: z.string().uuid().optional(),
  eventType: z.enum(SOC_EVENT_TYPES).optional(),
  severity: z.enum(SOC_SEVERITIES).optional(),
  investigationStatus: z.enum(['OPEN', 'INVESTIGATING', 'CONTAINED', 'RESOLVED', 'FALSE_POSITIVE']).optional(),
  minRiskScore: z.coerce.number().int().min(0).max(100).optional(),
  ipAddress: z.string().trim().max(64).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});

export const updateIncidentStatusSchema = z
  .object({
    investigationStatus: z.enum(['INVESTIGATING', 'CONTAINED', 'RESOLVED', 'FALSE_POSITIVE']),
    resolutionNotes: z.string().trim().min(5).max(1000),
    containmentAction: z.enum(['NONE', 'TEMP_BLOCK_IP', 'REVOKE_DEVELOPER_SESSIONS']).default('NONE'),
    blockDurationMinutes: z.number().int().min(5).max(10080).default(60)
  })
  .strict();

export const triggerEmergencyLockdownSchema = z
  .object({
    scope: z.enum(['CONTROL_PLANE', 'SYSTEM', 'TENANT']).default('CONTROL_PLANE'),
    targetSystemCode: z.string().trim().min(6).max(48).optional(),
    targetTenantId: z.string().uuid().optional(),
    reason: z.string().trim().min(10).max(500),
    approvalRequestId: z.string().uuid()
  })
  .strict();

export const liftEmergencyLockdownSchema = z
  .object({
    liftedReason: z.string().trim().min(10).max(500)
  })
  .strict();

export type IngestSecurityEventInput = z.infer<typeof ingestSecurityEventSchema>;

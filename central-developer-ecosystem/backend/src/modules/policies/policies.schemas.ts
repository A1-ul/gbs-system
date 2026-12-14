import { z } from 'zod';

export const POLICY_CATEGORIES = [
  'SUBSCRIPTION_POLICY',
  'PAYMENT_REMINDER',
  'OVERDUE_NOTICE',
  'SUSPENSION_NOTICE',
  'LICENSE_EXPIRATION',
  'MAINTENANCE',
  'SECURITY_ANNOUNCEMENT',
  'NEW_FEATURES',
  'REGULATORY_NOTICE'
] as const;

export const POLICY_TARGET_SCOPES = [
  'SINGLE_TENANT',
  'SELECTED_TENANTS',
  'SINGLE_SYSTEM',
  'MULTIPLE_SYSTEMS',
  'ALL_AUTHORIZED_TENANTS'
] as const;

export const createPolicySchema = z
  .object({
    policyCode: z
      .string()
      .trim()
      .min(4)
      .max(64)
      .regex(/^[A-Z0-9_-]+$/, 'policyCode must be uppercase alphanumeric with - or _.'),
    category: z.enum(POLICY_CATEGORIES),
    title: z.string().trim().min(5).max(180),
    summary: z.string().trim().min(10).max(500),
    bodyMarkdown: z.string().trim().min(15).max(30000),
    targetScope: z.enum(POLICY_TARGET_SCOPES),
    targetSystemCodes: z.array(z.string().trim().min(4).max(48)).default([]),
    targetTenantIds: z.array(z.string().uuid()).default([]),
    deliveryChannels: z.array(z.enum(['IN_APP', 'GMAIL_OAUTH'])).min(1).default(['IN_APP']),
    requiresAcknowledgement: z.boolean().default(true),
    effectiveDate: z.string().datetime().optional(),
    reviewDate: z.string().datetime().optional()
  })
  .strict();

export const acknowledgePolicySchema = z
  .object({
    acknowledgedByName: z.string().trim().min(2).max(120),
    acknowledgedByEmail: z.string().trim().email().max(160)
  })
  .strict();

export const gmailOAuthCallbackSchema = z
  .object({
    code: z.string().trim().min(4).max(512),
    state: z.string().trim().min(16).max(256)
  })
  .strict();

export const listPoliciesQuerySchema = z.object({
  category: z.enum(POLICY_CATEGORIES).optional(),
  policyCode: z.string().trim().max(64).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'SUPERSEDED', 'ARCHIVED']).optional(),
  tenantId: z.string().uuid().optional()
});

import { z } from 'zod';

const ALLOWED_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp'
]);

export const documentRefSchema = z.object({
  documentType: z.string().trim().min(2).max(64),
  fileName: z.string().trim().min(3).max(180),
  mimeType: z
    .string()
    .trim()
    .toLowerCase()
    .refine((v) => ALLOWED_DOCUMENT_MIMES.has(v), {
      message: 'Unsupported document MIME type. Allowed: application/pdf, image/png, image/jpeg, image/webp.'
    }),
  sizeBytes: z.number().int().min(100).max(15 * 1024 * 1024),
  sha256Checksum: z.string().regex(/^[a-fA-F0-9]{64}$/, 'Document sha256Checksum must be a valid 64-char hex digest.'),
  storageRef: z.string().trim().min(4).max(300)
});

export const onboardingApplySchema = z
  .object({
    systemCode: z.string().trim().min(6).max(48),
    tenantCode: z
      .string()
      .trim()
      .min(3)
      .max(48)
      .regex(/^[A-Za-z0-9_-]+$/, 'tenantCode may contain only letters, digits, hyphens, and underscores.'),
    externalTenantId: z.string().trim().min(1).max(128).optional(),
    officialName: z.string().trim().min(3).max(160),
    organizationType: z.string().trim().min(2).max(64),
    registrationNumber: z.string().trim().min(2).max(80).optional(),
    countryCode: z
      .string()
      .trim()
      .length(2)
      .regex(/^[A-Za-z]{2}$/, 'countryCode must be an ISO-3166 alpha-2 country code.'),
    region: z.string().trim().min(2).max(100),
    city: z.string().trim().min(2).max(100),
    registeredAddress: z.string().trim().min(5).max(300),
    locationConsentGranted: z.boolean().default(false),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    currencyCode: z
      .string()
      .trim()
      .length(3)
      .regex(/^[A-Za-z]{3}$/, 'currencyCode must be an ISO-4217 3-letter currency code.')
      .default('GHS'),
    languageCode: z.string().trim().min(2).max(16).default('en'),
    adminName: z.string().trim().min(3).max(120),
    adminEmail: z.string().trim().email().max(160),
    adminPhone: z.string().trim().min(7).max(32),
    adminTitle: z.string().trim().min(2).max(80).optional(),
    estimatedUserCount: z.number().int().min(1).max(5_000_000).optional(),
    documentRefs: z.array(documentRefSchema).min(1, 'At least one official registration document is required.').max(20),
    productMetadata: z.record(z.unknown()).optional()
  })
  .strict();

export const onboardingResubmitSchema = z
  .object({
    officialName: z.string().trim().min(3).max(160).optional(),
    organizationType: z.string().trim().min(2).max(64).optional(),
    registrationNumber: z.string().trim().min(2).max(80).optional(),
    region: z.string().trim().min(2).max(100).optional(),
    city: z.string().trim().min(2).max(100).optional(),
    registeredAddress: z.string().trim().min(5).max(300).optional(),
    locationConsentGranted: z.boolean().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    adminName: z.string().trim().min(3).max(120).optional(),
    adminEmail: z.string().trim().email().max(160).optional(),
    adminPhone: z.string().trim().min(7).max(32).optional(),
    adminTitle: z.string().trim().min(2).max(80).optional(),
    documentRefs: z.array(documentRefSchema).min(1).max(20).optional(),
    productMetadata: z.record(z.unknown()).optional(),
    applicantNote: z.string().trim().min(4).max(500)
  })
  .strict();

export const onboardingReviewSchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT', 'REQUEST_CORRECTIONS']),
    reviewNotes: z.string().trim().min(8).max(1000),
    correctionFields: z.array(z.string().trim().min(2).max(64)).max(20).optional()
  })
  .strict();

export const tenantDirectoryQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  systemCode: z.string().trim().max(48).optional(),
  lifecycleStatus: z
    .enum([
      'PENDING_APPROVAL',
      'APPROVED_AWAITING_PAYMENT',
      'ACTIVE',
      'LOCKED',
      'SUSPENDED',
      'EXPIRED',
      'REJECTED',
      'DELETION_PENDING',
      'ARCHIVED'
    ])
    .optional(),
  countryCode: z.string().trim().length(2).optional(),
  region: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});

export const applicationQueueQuerySchema = z.object({
  status: z.enum(['PENDING_APPROVAL', 'CORRECTIONS_REQUESTED', 'APPROVED', 'REJECTED']).optional(),
  systemCode: z.string().trim().max(48).optional(),
  q: z.string().trim().max(120).optional()
});

export const systemTenantCheckSchema = z
  .object({
    tenantCode: z.string().trim().min(2).max(48).optional(),
    externalTenantId: z.string().trim().min(1).max(128).optional(),
    tenantUid: z.string().trim().min(6).max(64).optional()
  })
  .refine((v) => Boolean(v.tenantCode || v.externalTenantId || v.tenantUid), {
    message: 'Provide at least one of tenantCode, externalTenantId, or tenantUid.'
  });

export const systemTenantSyncSchema = z
  .object({
    tenantUid: z.string().trim().min(6).max(64),
    externalTenantId: z.string().trim().min(1).max(128),
    activeUserCount: z.number().int().min(0).max(5_000_000).optional()
  })
  .strict();

export type OnboardingApplyInput = z.infer<typeof onboardingApplySchema>;
export type OnboardingResubmitInput = z.infer<typeof onboardingResubmitSchema>;
export type OnboardingReviewInput = z.infer<typeof onboardingReviewSchema>;

import { z } from 'zod';

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

export const issueLicenseSchema = z
  .object({
    tenantId: z.string().uuid(),
    subscriptionId: z.string().uuid(),
    licenseType: z.enum(['STANDARD', 'PREMIUM', 'ENTERPRISE', 'SOVEREIGN', 'TRIAL']).default('STANDARD'),
    tierCode: z.string().trim().min(2).max(64),
    permittedFeatures: z.array(z.string().trim().min(2).max(64)).min(1).max(64),
    maxUsers: z.number().int().min(1).max(5_000_000).nullable().optional(),
    maxStudents: z.number().int().min(1).max(5_000_000).nullable().optional(),
    validDays: z.number().int().min(1).max(1825).optional(),
    graceDays: z.number().int().min(0).max(90).default(7)
  })
  .strict();

export const revokeLicenseSchema = z
  .object({
    revocationReason: z.string().trim().min(8).max(500),
    approvalRequestId: z.string().uuid()
  })
  .strict();

export const verifyLicenseEnvelopeSchema = z
  .object({
    envelope: z.object({
      algorithm: z.literal('Ed25519'),
      keyId: z.string().min(4).max(128),
      payload: z.record(z.unknown()),
      signatureBase64: z.string().min(16).max(512)
    })
  })
  .strict();

export const submitBrandingSchema = z
  .object({
    tenantId: z.string().uuid(),
    proposedInstitutionName: z.string().trim().min(3).max(160),
    proposedLogoUrl: z.string().trim().url().max(500).nullable().optional(),
    logoSha256: z.string().regex(/^[a-fA-F0-9]{64}$/).nullable().optional(),
    brandColors: z
      .object({
        primaryHex: z.string().regex(HEX_COLOR, 'Must be #RRGGBB hex color.'),
        secondaryHex: z.string().regex(HEX_COLOR, 'Must be #RRGGBB hex color.'),
        accentHex: z.string().regex(HEX_COLOR, 'Must be #RRGGBB hex color.').optional()
      })
      .strict(),
    documentBranding: z
      .object({
        headerTitle: z.string().trim().min(2).max(160).optional(),
        footerNote: z.string().trim().max(300).optional()
      })
      .default({}),
    loginPageBranding: z
      .object({
        headline: z.string().trim().max(160).optional(),
        tagline: z.string().trim().max(200).optional()
      })
      .default({}),
    officialReportBranding: z
      .object({
        watermarkText: z.string().trim().max(120).optional(),
        signatoryLabel: z.string().trim().max(120).optional()
      })
      .default({}),
    gbsAttributionText: z
      .string()
      .trim()
      .min(3)
      .max(180)
      .default('Powered by GBS Company of Management System'),
    gbsAttributionLocked: z.boolean().default(true),
    submittedBy: z.string().trim().min(3).max(160)
  })
  .strict();

export const reviewBrandingSchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT']),
    reviewNotes: z.string().trim().min(6).max(500)
  })
  .strict();

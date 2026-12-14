import { z } from 'zod';

export const createBackupSchema = z
  .object({
    backupType: z.enum(['FULL', 'INCREMENTAL']).default('FULL'),
    parentBackupId: z.string().uuid().optional(),
    rpoTargetMinutes: z.number().int().min(5).max(1440).default(60),
    rtoTargetMinutes: z.number().int().min(1).max(1440).default(30)
  })
  .strict();

export const replicateOffsiteSchema = z
  .object({
    notes: z.string().trim().max(300).optional()
  })
  .strict();

export const restoreTestSchema = z
  .object({
    verifyOffsiteCopyIfAvailable: z.boolean().default(true)
  })
  .strict();

export const executeRestoreSchema = z
  .object({
    approvalRequestId: z.string().uuid(),
    restoreMode: z.enum(['VERIFY_ONLY_STAGING', 'CONTROLLED_RECOVERY_EXECUTION']).default('VERIFY_ONLY_STAGING'),
    recoveryNotes: z.string().trim().min(5).max(500)
  })
  .strict();

export const createDeploymentSchema = z
  .object({
    releaseTag: z
      .string()
      .trim()
      .min(3)
      .max(80)
      .regex(/^[a-zA-Z0-9._-]+$/, 'releaseTag may contain only letters, digits, dots, underscores, and hyphens.'),
    systemCode: z.string().trim().min(2).max(64),
    environment: z.enum(['DEVELOPMENT', 'STAGING', 'PRODUCTION']),
    gitCommitSha: z
      .string()
      .trim()
      .regex(/^[0-9a-fA-F]{7,40}$/, 'gitCommitSha must be a 7-40 hex git commit SHA.'),
    migrationCount: z.number().int().min(0).max(5000).default(0),
    status: z.enum(['PLANNED', 'VERIFIED_STAGING', 'DEPLOYED']).default('PLANNED'),
    preDeployBackupRef: z.string().trim().min(4).max(120).optional(),
    releaseNotes: z.string().trim().min(5).max(2000),
    verificationSummary: z.record(z.unknown()).optional()
  })
  .strict();

export const updateDeploymentStatusSchema = z
  .object({
    status: z.enum(['VERIFIED_STAGING', 'DEPLOYED', 'FAILED']),
    preDeployBackupRef: z.string().trim().min(4).max(120).optional(),
    verificationSummary: z.record(z.unknown()).optional(),
    notes: z.string().trim().max(500).optional()
  })
  .strict();

export const rollbackDeploymentSchema = z
  .object({
    rollbackReleaseTag: z
      .string()
      .trim()
      .min(3)
      .max(80)
      .regex(/^[a-zA-Z0-9._-]+$/),
    targetGitCommitSha: z.string().trim().regex(/^[0-9a-fA-F]{7,40}$/),
    reason: z.string().trim().min(5).max(1000),
    preDeployBackupRef: z.string().trim().min(4).max(120).optional()
  })
  .strict();

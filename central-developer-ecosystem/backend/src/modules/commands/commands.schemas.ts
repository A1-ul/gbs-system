import { z } from 'zod';
import { ALLOWED_LIFECYCLE_COMMANDS } from '../system-registry/systemRegistry.service';

export const dispatchCommandSchema = z
  .object({
    systemCode: z.string().trim().min(6).max(48),
    tenantId: z.string().uuid(),
    operation: z.enum(ALLOWED_LIFECYCLE_COMMANDS),
    idempotencyKey: z
      .string()
      .trim()
      .min(8)
      .max(128)
      .regex(/^[A-Za-z0-9:._-]+$/, 'idempotencyKey must contain safe alphanumeric or delimiter characters.'),
    reason: z.string().trim().min(8).max(500),
    approvalRequestId: z.string().uuid().optional(),
    ttlSeconds: z.number().int().min(30).max(900).default(300),
    parameters: z.record(z.unknown()).default({})
  })
  .strict();

export const listCommandsQuerySchema = z.object({
  systemCode: z.string().trim().max(48).optional(),
  tenantId: z.string().uuid().optional(),
  operation: z.enum(ALLOWED_LIFECYCLE_COMMANDS).optional(),
  executionResult: z.enum(['DISPATCHED', 'SUCCEEDED', 'REJECTED', 'FAILED', 'EXPIRED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});

export const rotateSigningKeySchema = z
  .object({
    purpose: z.enum(['COMMAND_SIGNING', 'LICENSE_SIGNING']).default('COMMAND_SIGNING'),
    revokePreviousImmediately: z.boolean().default(false)
  })
  .strict();

export type DispatchCommandInput = z.infer<typeof dispatchCommandSchema>;

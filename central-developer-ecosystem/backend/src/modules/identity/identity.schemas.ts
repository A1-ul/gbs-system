import { z } from 'zod';

export const DeveloperRoleSchema = z.enum([
  'DEVELOPER_OWNER',
  'SECURITY_ADMIN',
  'SYSTEM_ADMIN',
  'BILLING_ADMIN',
  'AUDITOR'
]);

export const BootstrapOwnerSchema = z.object({
  email: z.string().trim().email().max(180),
  fullName: z.string().trim().min(2).max(120),
  password: z.string().min(14).max(128),
  allowedGoogleEmail: z.string().trim().email().max(180).optional()
});

export const CreateDeveloperSchema = z.object({
  email: z.string().trim().email().max(180),
  fullName: z.string().trim().min(2).max(120),
  role: DeveloperRoleSchema,
  password: z.string().min(14).max(128),
  allowedGoogleEmail: z.string().trim().email().max(180).optional(),
  mfaRequired: z.boolean().optional().default(true),
  passkeyRequired: z.boolean().optional().default(true),
  cameraRequired: z.boolean().optional().default(true)
});

export const IdentifyLoginSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(1).max(128)
});

export const CompleteChallengeSessionSchema = z.object({
  challengeToken: z.string().min(24).max(256),
  allowEnrollmentRestrictedSession: z.boolean().optional().default(false)
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(14).max(128)
});

export const EmergencyRecoverSchema = z.object({
  email: z.string().trim().email().max(180),
  recoveryCode: z.string().trim().min(12).max(64),
  newPassword: z.string().min(14).max(128)
});

export const ReauthPasswordSchema = z.object({
  password: z.string().min(1).max(128)
});

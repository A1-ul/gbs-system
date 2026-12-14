import type { DeveloperRole } from '@prisma/client';
import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../../core/errors/AppError';

export type CentralPermission =
  | 'permissions:read'
  | 'developers:read'
  | 'developers:provision'
  | 'developers:role_change'
  | 'developers:status_manage'
  | 'approvals:read'
  | 'approvals:request'
  | 'approvals:decide'
  | 'secrets:read_metadata'
  | 'secrets:write'
  | 'secrets:rotate'
  | 'secrets:revoke'
  | 'systems:read'
  | 'systems:manage'
  | 'tenants:read'
  | 'tenants:manage'
  | 'commands:dispatch'
  | 'soc:read'
  | 'soc:manage'
  | 'billing:read'
  | 'billing:manage'
  | 'licenses:read'
  | 'licenses:manage'
  | 'audit:read'
  | 'monitoring:read'
  | 'backups:manage'
  | 'emergency:lockdown';

export const ROLE_PERMISSION_MATRIX: Record<DeveloperRole, readonly CentralPermission[]> = {
  DEVELOPER_OWNER: [
    'permissions:read',
    'developers:read',
    'developers:provision',
    'developers:role_change',
    'developers:status_manage',
    'approvals:read',
    'approvals:request',
    'approvals:decide',
    'secrets:read_metadata',
    'secrets:write',
    'secrets:rotate',
    'secrets:revoke',
    'systems:read',
    'systems:manage',
    'tenants:read',
    'tenants:manage',
    'commands:dispatch',
    'soc:read',
    'soc:manage',
    'billing:read',
    'billing:manage',
    'licenses:read',
    'licenses:manage',
    'audit:read',
    'monitoring:read',
    'backups:manage',
    'emergency:lockdown'
  ],
  SECURITY_ADMIN: [
    'permissions:read',
    'developers:read',
    'developers:status_manage',
    'approvals:read',
    'approvals:request',
    'approvals:decide',
    'secrets:read_metadata',
    'secrets:rotate',
    'secrets:revoke',
    'systems:read',
    'tenants:read',
    'soc:read',
    'soc:manage',
    'audit:read',
    'monitoring:read',
    'emergency:lockdown'
  ],
  SYSTEM_ADMIN: [
    'permissions:read',
    'developers:read',
    'approvals:read',
    'approvals:request',
    'systems:read',
    'systems:manage',
    'tenants:read',
    'tenants:manage',
    'commands:dispatch',
    'monitoring:read',
    'backups:manage'
  ],
  BILLING_ADMIN: [
    'permissions:read',
    'approvals:read',
    'approvals:request',
    'tenants:read',
    'billing:read',
    'billing:manage',
    'licenses:read',
    'licenses:manage'
  ],
  AUDITOR: [
    'permissions:read',
    'developers:read',
    'approvals:read',
    'secrets:read_metadata',
    'systems:read',
    'tenants:read',
    'soc:read',
    'billing:read',
    'licenses:read',
    'audit:read',
    'monitoring:read'
  ]
};

export function roleHasPermission(role: DeveloperRole, permission: CentralPermission): boolean {
  const allowed = ROLE_PERMISSION_MATRIX[role];
  return Array.isArray(allowed) && allowed.includes(permission);
}

export function requirePermission(permission: CentralPermission) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.developer) {
      return next(new AppError(401, 'AUTHENTICATION_REQUIRED', 'Developer authentication is required.'));
    }
    if (req.developer.sessionScope !== 'FULL_CONTROL') {
      return next(
        new AppError(
          403,
          'ENROLLMENT_COMPLETION_REQUIRED',
          'Full verified developer session is required for privileged governance actions.'
        )
      );
    }
    if (!roleHasPermission(req.developer.role, permission)) {
      return next(
        new AppError(
          403,
          'PERMISSION_DENIED',
          `Role '${req.developer.role}' lacks required permission '${permission}'.`
        )
      );
    }
    return next();
  };
}

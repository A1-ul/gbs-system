import type { DeveloperRole, DeveloperStatus } from '@prisma/client';
import { getPrisma } from '../../core/database/prisma';
import { AppError } from '../../core/errors/AppError';
import { verifyAndConsumeApproval } from './approvals.service';

/**
 * Controlled Developer Role Update:
 * - Strictly forbids self-promotion or self-role modification.
 * - Promoting ANY developer to DEVELOPER_OWNER requires a verified dual-approval reference.
 * - Protects against demoting the last active DEVELOPER_OWNER.
 */
export async function updateDeveloperRole(input: {
  actorId: string;
  actorRole: DeveloperRole;
  targetDeveloperId: string;
  newRole: DeveloperRole;
  approvalRequestId?: string;
  ipAddress: string;
  userAgent: string;
}) {
  if (input.actorId === input.targetDeveloperId) {
    throw new AppError(403, 'SELF_ROLE_CHANGE_FORBIDDEN', 'A developer cannot promote or alter their own permission role.');
  }

  const prisma = getPrisma();
  const target = await prisma.developerUser.findUnique({ where: { id: input.targetDeveloperId } });
  if (!target) {
    throw new AppError(404, 'DEVELOPER_NOT_FOUND', 'Target developer identity not found.');
  }

  // Last-owner protection
  if (target.role === 'DEVELOPER_OWNER' && input.newRole !== 'DEVELOPER_OWNER') {
    const activeOwners = await prisma.developerUser.count({
      where: { role: 'DEVELOPER_OWNER', status: 'ACTIVE' }
    });
    if (activeOwners <= 1) {
      throw new AppError(409, 'LAST_OWNER_PROTECTION', 'Cannot demote the last active DEVELOPER_OWNER.');
    }
  }

  let approvalRef: string | null = null;
  if (input.newRole === 'DEVELOPER_OWNER') {
    if (!input.approvalRequestId) {
      throw new AppError(
        403,
        'DUAL_APPROVAL_REQUIRED',
        'Promoting a developer to DEVELOPER_OWNER requires an approved dual-approval reference.'
      );
    }
    const consumed = await verifyAndConsumeApproval({
      approvalRequestId: input.approvalRequestId,
      expectedActionType: 'PROMOTE_DEVELOPER_ROLE',
      expectedTargetEntityId: target.id,
      expectedPayload: { targetDeveloperId: target.id, newRole: input.newRole },
      executorId: input.actorId
    });
    approvalRef = consumed.approvalId;
  }

  const previousRole = target.role;
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.developerUser.update({
      where: { id: target.id },
      data: { role: input.newRole }
    });
    // Revoke existing sessions so old JWT role claims cannot persist after role change
    await tx.developerSession.updateMany({
      where: { developerId: target.id, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'DEVELOPER_ROLE_CHANGED' }
    });
    await tx.authSecurityEvent.create({
      data: {
        developerId: target.id,
        attemptedEmail: target.email,
        eventType: 'DEVELOPER_ROLE_UPDATED',
        severity: 'HIGH',
        riskScore: 30,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent.slice(0, 512),
        detailsJson: { actorId: input.actorId, previousRole, newRole: input.newRole, approvalRef }
      }
    });
    return u;
  });

  return {
    developerId: updated.id,
    email: updated.email,
    previousRole,
    newRole: updated.role,
    approvalReference: approvalRef,
    sessionsRevoked: true
  };
}

/**
 * Controlled Developer Status Governance (ACTIVE / LOCKED / SUSPENDED / REVOKED):
 * - Immediately revokes all active sessions when locking, suspending, or revoking a developer.
 * - SECURITY_ADMIN cannot suspend/revoke a DEVELOPER_OWNER.
 * - Cannot suspend/revoke self or the last active DEVELOPER_OWNER.
 */
export async function updateDeveloperStatus(input: {
  actorId: string;
  actorRole: DeveloperRole;
  targetDeveloperId: string;
  newStatus: DeveloperStatus;
  reason: string;
  ipAddress: string;
  userAgent: string;
}) {
  if (input.actorId === input.targetDeveloperId) {
    throw new AppError(403, 'SELF_STATUS_CHANGE_FORBIDDEN', 'A developer cannot modify their own account status.');
  }

  const prisma = getPrisma();
  const target = await prisma.developerUser.findUnique({ where: { id: input.targetDeveloperId } });
  if (!target) {
    throw new AppError(404, 'DEVELOPER_NOT_FOUND', 'Target developer identity not found.');
  }

  if (target.role === 'DEVELOPER_OWNER' && input.actorRole !== 'DEVELOPER_OWNER') {
    throw new AppError(403, 'INSUFFICIENT_PRIVILEGE_OVER_OWNER', 'Only a DEVELOPER_OWNER may alter another DEVELOPER_OWNER status.');
  }

  if (target.role === 'DEVELOPER_OWNER' && input.newStatus !== 'ACTIVE') {
    const activeOwners = await prisma.developerUser.count({
      where: { role: 'DEVELOPER_OWNER', status: 'ACTIVE' }
    });
    if (activeOwners <= 1) {
      throw new AppError(409, 'LAST_OWNER_PROTECTION', 'Cannot lock, suspend, or revoke the last active DEVELOPER_OWNER.');
    }
  }

  const previousStatus = target.status;
  const now = new Date();
  let revokedSessions = 0;

  await prisma.$transaction(async (tx) => {
    await tx.developerUser.update({
      where: { id: target.id },
      data: {
        status: input.newStatus,
        ...(input.newStatus === 'ACTIVE' ? { failedLoginCount: 0, lockedUntil: null } : {})
      }
    });
    if (input.newStatus !== 'ACTIVE') {
      const r = await tx.developerSession.updateMany({
        where: { developerId: target.id, revokedAt: null },
        data: { revokedAt: now, revokedReason: `ACCOUNT_STATUS_${input.newStatus}` }
      });
      revokedSessions = r.count;
    }
    await tx.authSecurityEvent.create({
      data: {
        developerId: target.id,
        attemptedEmail: target.email,
        eventType: `DEVELOPER_STATUS_${input.newStatus}`,
        severity: input.newStatus === 'REVOKED' ? 'CRITICAL' : 'HIGH',
        riskScore: 40,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent.slice(0, 512),
        detailsJson: { actorId: input.actorId, previousStatus, newStatus: input.newStatus, reason: input.reason }
      }
    });
  });

  return {
    developerId: target.id,
    email: target.email,
    previousStatus,
    newStatus: input.newStatus,
    revokedSessions
  };
}

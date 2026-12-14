import crypto from 'crypto';
import type { DeveloperRole } from '@prisma/client';
import { getPrisma } from '../../core/database/prisma';
import { AppError } from '../../core/errors/AppError';
import { recordAndEvaluateSecurityIncident } from '../soc/soc.service';

export const DUAL_APPROVAL_ACTIONS = new Set([
  'PROMOTE_DEVELOPER_ROLE',
  'REVOKE_DEVELOPER',
  'DELETE_TENANT',
  'REVOKE_LICENSE',
  'EMERGENCY_LOCKDOWN',
  'ROTATE_CRITICAL_SECRET',
  'REVOKE_CRITICAL_SECRET',
  'APPROVE_PRICING_VERSION',
  'RESTORE_BACKUP'
]);

const OWNER_ONLY_APPROVAL_ACTIONS = new Set([
  'PROMOTE_DEVELOPER_ROLE',
  'APPROVE_PRICING_VERSION',
  'DELETE_TENANT'
]);

export function canonicalPayloadHash(payload: Record<string, unknown>): string {
  const sortKeys = (val: unknown): unknown => {
    if (Array.isArray(val)) return val.map(sortKeys);
    if (val && typeof val === 'object') {
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(val as Record<string, unknown>).sort()) {
        sorted[k] = sortKeys((val as Record<string, unknown>)[k]);
      }
      return sorted;
    }
    return val;
  };
  return crypto.createHash('sha256').update(JSON.stringify(sortKeys(payload))).digest('hex');
}

export async function createApprovalRequest(input: {
  requesterId: string;
  actionType: string;
  targetEntityType: string;
  targetEntityId: string;
  targetSystemId?: string | null;
  targetTenantId?: string | null;
  payload: Record<string, unknown>;
  justification: string;
  ttlMinutes?: number;
}) {
  const action = input.actionType.trim().toUpperCase();
  if (!DUAL_APPROVAL_ACTIONS.has(action)) {
    throw new AppError(400, 'UNSUPPORTED_APPROVAL_ACTION', `Action '${action}' is not a registered dual-approval action.`);
  }
  const ttlMin = Math.min(24 * 60, Math.max(15, input.ttlMinutes || 240));
  const expiresAt = new Date(Date.now() + ttlMin * 60 * 1000);
  const payloadHash = canonicalPayloadHash(input.payload);

  const prisma = getPrisma();
  const created = await prisma.approvalRequest.create({
    data: {
      actionType: action,
      targetEntityType: input.targetEntityType.trim(),
      targetEntityId: input.targetEntityId.trim(),
      targetSystemId: input.targetSystemId || null,
      targetTenantId: input.targetTenantId || null,
      payloadJson: input.payload as object,
      payloadHash,
      justification: input.justification.trim(),
      requesterId: input.requesterId,
      status: 'PENDING',
      expiresAt
    }
  });

  return created;
}

export async function decideApprovalRequest(input: {
  approvalId: string;
  approverId: string;
  approverRole: DeveloperRole;
  decision: 'APPROVED' | 'REJECTED';
  decisionNotes?: string;
  ipAddress: string;
  userAgent: string;
}) {
  const prisma = getPrisma();
  const reqRow = await prisma.approvalRequest.findUnique({ where: { id: input.approvalId } });
  if (!reqRow) {
    throw new AppError(404, 'APPROVAL_REQUEST_NOT_FOUND', 'Dual-approval request not found.');
  }

  if (reqRow.requesterId === input.approverId) {
    await prisma.authSecurityEvent.create({
      data: {
        developerId: input.approverId,
        attemptedEmail: input.approverId,
        eventType: 'SELF_APPROVAL_ATTEMPT_BLOCKED',
        severity: 'HIGH',
        riskScore: 70,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent.slice(0, 512),
        detailsJson: { approvalId: reqRow.id, actionType: reqRow.actionType }
      }
    });
    await recordAndEvaluateSecurityIncident({
      protectedAccountRef: input.approverId,
      eventType: 'PRIVILEGE_ESCALATION',
      requestedSeverity: 'HIGH',
      ipAddress: input.ipAddress,
      deviceSummary: input.userAgent.slice(0, 250),
      detectionReason: `Blocked self-approval attempt for dual-approval request ${reqRow.id} (${reqRow.actionType}).`,
      metadata: { approvalId: reqRow.id, actionType: reqRow.actionType }
    }).catch(() => { });
    throw new AppError(403, 'SELF_APPROVAL_FORBIDDEN', 'A developer cannot approve or decide their own sensitive request.');
  }

  if (OWNER_ONLY_APPROVAL_ACTIONS.has(reqRow.actionType) && input.approverRole !== 'DEVELOPER_OWNER') {
    throw new AppError(
      403,
      'OWNER_APPROVAL_REQUIRED',
      `Action '${reqRow.actionType}' requires approval from a second DEVELOPER_OWNER.`
    );
  }

  if (reqRow.status !== 'PENDING') {
    throw new AppError(409, 'APPROVAL_ALREADY_DECIDED', `Approval request is already '${reqRow.status}'.`);
  }

  const now = new Date();
  if (reqRow.expiresAt <= now) {
    await prisma.approvalRequest.update({ where: { id: reqRow.id }, data: { status: 'EXPIRED' } });
    throw new AppError(410, 'APPROVAL_REQUEST_EXPIRED', 'Approval request has expired.');
  }

  const updated = await prisma.approvalRequest.update({
    where: { id: reqRow.id },
    data: {
      approverId: input.approverId,
      status: input.decision,
      decisionNotes: (input.decisionNotes || '').trim() || null,
      decidedAt: now
    }
  });

  return updated;
}

/**
 * Verifies an approved dual-approval reference matches the exact action, target, and payload hash,
 * and atomically consumes it as EXECUTED so an approval can NEVER be replayed or tampered with.
 */
export async function verifyAndConsumeApproval(input: {
  approvalRequestId: string;
  expectedActionType: string;
  expectedTargetEntityId: string;
  expectedPayload: Record<string, unknown>;
  executorId: string;
}) {
  const prisma = getPrisma();
  const row = await prisma.approvalRequest.findUnique({ where: { id: input.approvalRequestId } });
  const now = new Date();

  if (!row) {
    throw new AppError(404, 'APPROVAL_REQUEST_NOT_FOUND', 'Provided approval reference was not found.');
  }
  if (row.status !== 'APPROVED') {
    throw new AppError(403, 'APPROVAL_NOT_GRANTED', `Approval reference status is '${row.status}' (must be APPROVED).`);
  }
  if (row.expiresAt <= now) {
    await prisma.approvalRequest.update({ where: { id: row.id }, data: { status: 'EXPIRED' } });
    throw new AppError(410, 'APPROVAL_REQUEST_EXPIRED', 'Approval reference has expired.');
  }
  if (!row.approverId || row.approverId === row.requesterId) {
    throw new AppError(403, 'INVALID_DUAL_APPROVAL_CHAIN', 'Dual-approval requires two distinct authorised developers.');
  }
  if (row.actionType !== input.expectedActionType || row.targetEntityId !== input.expectedTargetEntityId) {
    throw new AppError(403, 'APPROVAL_SCOPE_MISMATCH', 'Approval reference does not match requested action or target.');
  }

  const expectedHash = canonicalPayloadHash(input.expectedPayload);
  if (row.payloadHash !== expectedHash) {
    throw new AppError(403, 'APPROVAL_PAYLOAD_TAMPERED', 'Execution payload does not match the approved payload hash.');
  }

  // Atomic compare-and-swap prevents concurrent double-spend of a single approval
  const updated = await prisma.approvalRequest.updateMany({
    where: { id: row.id, status: 'APPROVED' },
    data: { status: 'EXECUTED', executedAt: now }
  });
  if (updated.count !== 1) {
    throw new AppError(409, 'APPROVAL_ALREADY_CONSUMED', 'Approval reference has already been executed.');
  }

  return {
    approvalId: row.id,
    requesterId: row.requesterId,
    approverId: row.approverId,
    executorId: input.executorId,
    executedAt: now.toISOString()
  };
}

export async function listApprovalRequests(status?: string) {
  const prisma = getPrisma();
  return prisma.approvalRequest.findMany({
    where: status ? { status: status.toUpperCase() } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      requester: { select: { id: true, email: true, fullName: true, role: true } },
      approver: { select: { id: true, email: true, fullName: true, role: true } }
    }
  });
}

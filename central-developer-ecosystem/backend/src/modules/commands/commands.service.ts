import crypto from 'crypto';
import type { DeveloperRole, Prisma } from '@prisma/client';
import { getPrisma } from '../../core/database/prisma';
import { getEnv } from '../../config/env';
import { AppError } from '../../core/errors/AppError';
import { assertResolvedHostSafeForOutboundDispatch } from '../../core/security/ssrfGuard';
import { roleHasPermission, type CentralPermission } from '../permissions/rbacPolicy';
import { verifyAndConsumeApproval } from '../permissions/approvals.service';
import { TENANT_LIFECYCLE_INDICATORS, canTenantAccessOperationalFunctions } from '../tenants/tenants.service';
import { getOrCreateActiveSigningKey } from './signingKeys.service';
import { appendImmutableAuditEntry } from '../audit-monitoring/auditLedger.service';
import type { DispatchCommandInput } from './commands.schemas';
import {
  canonicalJsonStringify,
  signCentralCommand,
  type GbsLifecycleCommandOperation,
  type SignedCentralCommandPayload
} from '../../../../sdk/dist/index';

/**
 * Operations that require mandatory dual-approval before Layer A will sign or dispatch them.
 */
const DUAL_APPROVAL_COMMAND_MAP: Partial<Record<GbsLifecycleCommandOperation, string>> = {
  REVOKE_LICENSE: 'REVOKE_LICENSE',
  INITIATE_CONTROLLED_DELETION: 'DELETE_TENANT'
};

/**
 * Least-privilege permission scope required per lifecycle operation.
 */
function requiredPermissionForOperation(operation: GbsLifecycleCommandOperation): CentralPermission {
  switch (operation) {
    case 'CHANGE_LICENSE':
    case 'REVOKE_LICENSE':
      return 'licenses:manage';
    case 'APPROVE':
    case 'REJECT':
    case 'REQUEST_CORRECTIONS':
      return 'tenants:manage';
    default:
      return 'commands:dispatch';
  }
}

/**
 * Evaluates whether a requested lifecycle operation is legal from the tenant's persisted state,
 * and computes the deterministic target state upon confirmed backend execution.
 */
export function evaluateLifecycleTransition(
  currentState: string,
  operation: GbsLifecycleCommandOperation
): { allowed: true; targetState: string } | { allowed: false; reason: string } {
  if (currentState === 'ARCHIVED') {
    return { allowed: false, reason: 'Archived tenants cannot accept lifecycle commands.' };
  }

  switch (operation) {
    case 'LOCK':
      if (!['ACTIVE', 'APPROVED_AWAITING_PAYMENT', 'EXPIRED'].includes(currentState)) {
        return { allowed: false, reason: `Cannot LOCK tenant from state '${currentState}'.` };
      }
      return { allowed: true, targetState: 'LOCKED' };

    case 'UNLOCK':
      if (currentState !== 'LOCKED') {
        return { allowed: false, reason: `Cannot UNLOCK tenant from state '${currentState}' (must be LOCKED).` };
      }
      return { allowed: true, targetState: 'ACTIVE' };

    case 'SUSPEND':
      if (!['ACTIVE', 'LOCKED', 'APPROVED_AWAITING_PAYMENT', 'EXPIRED'].includes(currentState)) {
        return { allowed: false, reason: `Cannot SUSPEND tenant from state '${currentState}'.` };
      }
      return { allowed: true, targetState: 'SUSPENDED' };

    case 'REACTIVATE':
      if (!['SUSPENDED', 'EXPIRED', 'LOCKED'].includes(currentState)) {
        return { allowed: false, reason: `Cannot REACTIVATE tenant from state '${currentState}'.` };
      }
      return { allowed: true, targetState: 'ACTIVE' };

    case 'RENEW':
      if (!['ACTIVE', 'EXPIRED', 'SUSPENDED', 'APPROVED_AWAITING_PAYMENT'].includes(currentState)) {
        return { allowed: false, reason: `Cannot RENEW tenant from state '${currentState}'.` };
      }
      return { allowed: true, targetState: 'ACTIVE' };

    case 'CHANGE_LICENSE':
      if (!['ACTIVE', 'APPROVED_AWAITING_PAYMENT', 'EXPIRED'].includes(currentState)) {
        return { allowed: false, reason: `Cannot CHANGE_LICENSE from state '${currentState}'.` };
      }
      return { allowed: true, targetState: currentState };

    case 'REVOKE_LICENSE':
      if (!['ACTIVE', 'LOCKED', 'EXPIRED', 'APPROVED_AWAITING_PAYMENT'].includes(currentState)) {
        return { allowed: false, reason: `Cannot REVOKE_LICENSE from state '${currentState}'.` };
      }
      return { allowed: true, targetState: 'SUSPENDED' };

    case 'APPROVE':
      if (currentState !== 'PENDING_APPROVAL') {
        return { allowed: false, reason: `Cannot APPROVE tenant from state '${currentState}' (must be PENDING_APPROVAL).` };
      }
      return { allowed: true, targetState: 'APPROVED_AWAITING_PAYMENT' };

    case 'REJECT':
      if (currentState !== 'PENDING_APPROVAL') {
        return { allowed: false, reason: `Cannot REJECT tenant from state '${currentState}' (must be PENDING_APPROVAL).` };
      }
      return { allowed: true, targetState: 'REJECTED' };

    case 'REQUEST_CORRECTIONS':
      if (currentState !== 'PENDING_APPROVAL') {
        return { allowed: false, reason: `Cannot REQUEST_CORRECTIONS from state '${currentState}'.` };
      }
      return { allowed: true, targetState: 'PENDING_APPROVAL' };

    case 'REQUEST_MAINTENANCE':
    case 'REVOKE_SESSION':
    case 'REVOKE_INTEGRATION_CREDENTIAL':
      if (['REJECTED', 'PENDING_APPROVAL'].includes(currentState)) {
        return { allowed: false, reason: `Cannot run '${operation}' on unapproved or rejected tenant ('${currentState}').` };
      }
      return { allowed: true, targetState: currentState };

    case 'INITIATE_CONTROLLED_DELETION':
      if (currentState === 'DELETION_PENDING') {
        return { allowed: false, reason: 'Tenant is already in DELETION_PENDING state.' };
      }
      return { allowed: true, targetState: 'DELETION_PENDING' };
  }
}

function formatCommandReceipt(row: {
  commandId: string;
  operation: string;
  previousState: string;
  newState: string;
  executionResult: string;
  approvalRequestId: string | null;
  errorDetails: string | null;
  remoteHttpStatus: number | null;
  remoteReceiptJson: unknown;
  issuedAt: Date;
  expiresAt: Date;
  completedAt: Date | null;
  signingKeyId: string;
  idempotencyKey: string;
  system: { systemCode: string; displayName: string };
  tenant: { id: string; tenantUid: string; tenantCode: string; officialName: string; lifecycleStatus: string };
}, idempotentReplay = false) {
  return {
    commandId: row.commandId,
    idempotencyKey: row.idempotencyKey,
    idempotentReplay,
    targetSystem: {
      systemCode: row.system.systemCode,
      displayName: row.system.displayName
    },
    tenant: {
      id: row.tenant.id,
      tenantUid: row.tenant.tenantUid,
      tenantCode: row.tenant.tenantCode,
      officialName: row.tenant.officialName,
      persistedState: row.tenant.lifecycleStatus,
      operationalAccessAllowed: canTenantAccessOperationalFunctions(row.tenant.lifecycleStatus),
      statusIndicator: TENANT_LIFECYCLE_INDICATORS[row.tenant.lifecycleStatus]
    },
    requestedOperation: row.operation,
    previousState: row.previousState,
    newState: row.newState,
    executionResult: row.executionResult,
    timestamp: (row.completedAt || row.issuedAt).toISOString(),
    issuedAt: row.issuedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    signingKeyId: row.signingKeyId,
    approvalReference: row.approvalRequestId,
    remoteHttpStatus: row.remoteHttpStatus,
    remoteReceipt: row.remoteReceiptJson,
    errorDetails: row.errorDetails
  };
}

/**
 * Signs, dispatches, confirms, and records a structured GBS tenant lifecycle command.
 * NEVER reports success before the target GBS product adapter verifies the Ed25519 signature and confirms execution.
 */
export async function dispatchSignedLifecycleCommand(params: {
  actorId: string;
  actorRole: DeveloperRole;
  input: DispatchCommandInput;
}) {
  const prisma = getPrisma();
  const { actorId, actorRole, input } = params;
  const systemCode = input.systemCode.trim().toUpperCase();
  const operation = input.operation as GbsLifecycleCommandOperation;

  // 1. Permission Scope Verification
  const permissionScope = requiredPermissionForOperation(operation);
  if (!roleHasPermission(actorRole, permissionScope)) {
    throw new AppError(
      403,
      'COMMAND_PERMISSION_DENIED',
      `Role '${actorRole}' lacks permission scope '${permissionScope}' required for '${operation}'.`
    );
  }

  // 2. Idempotency Check (deduplicates exact retries; rejects conflicting reuse)
  const existingByIdem = await prisma.commandExecution.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: {
      system: { select: { systemCode: true, displayName: true } },
      tenant: { select: { id: true, tenantUid: true, tenantCode: true, officialName: true, lifecycleStatus: true } }
    }
  });

  if (existingByIdem) {
    const existingParamsHash = crypto
      .createHash('sha256')
      .update(canonicalJsonStringify((existingByIdem.payloadJson as Record<string, unknown>)?.parameters || {}))
      .digest('hex');
    const incomingParamsHash = crypto
      .createHash('sha256')
      .update(canonicalJsonStringify(input.parameters || {}))
      .digest('hex');

    if (
      existingByIdem.system.systemCode !== systemCode ||
      existingByIdem.tenantId !== input.tenantId ||
      existingByIdem.operation !== operation ||
      existingParamsHash !== incomingParamsHash
    ) {
      throw new AppError(
        409,
        'IDEMPOTENCY_KEY_CONFLICT',
        'idempotencyKey was already used for a different command target, operation, or parameter set.'
      );
    }

    const replayHttpStatus =
      existingByIdem.executionResult === 'SUCCEEDED'
        ? 200
        : existingByIdem.executionResult === 'REJECTED'
          ? 409
          : 502;

    return {
      httpStatus: replayHttpStatus,
      receipt: formatCommandReceipt(existingByIdem, true)
    };
  }

  // 3. Target System Verification & Supported Operation Gate
  const system = await prisma.registeredSystem.findUnique({ where: { systemCode } });
  if (!system) {
    throw new AppError(404, 'SYSTEM_NOT_FOUND', `Registered GBS product '${systemCode}' not found.`);
  }
  if (system.verificationStatus !== 'VERIFIED') {
    throw new AppError(
      403,
      'SYSTEM_NOT_VERIFIED',
      `Target system '${systemCode}' status is '${system.verificationStatus}'. Commands can only target VERIFIED systems.`
    );
  }
  if (!system.supportedCommands.includes(operation)) {
    throw new AppError(
      400,
      'OPERATION_NOT_SUPPORTED_BY_SYSTEM',
      `System '${systemCode}' has not declared support for lifecycle command '${operation}'.`
    );
  }

  // 4. Tenant Ownership & State Transition Validation
  const tenant = await prisma.globalTenant.findFirst({
    where: { id: input.tenantId, systemId: system.id }
  });
  if (!tenant) {
    throw new AppError(404, 'TENANT_NOT_FOUND_IN_SYSTEM', 'Target tenant was not found under the specified GBS product.');
  }

  const transition = evaluateLifecycleTransition(tenant.lifecycleStatus, operation);
  if (!transition.allowed) {
    throw new AppError(409, 'INVALID_LIFECYCLE_TRANSITION', transition.reason);
  }

  // 5. Mandatory Dual-Approval Verification for Destructive / High-Impact Operations
  const requiredApprovalAction = DUAL_APPROVAL_COMMAND_MAP[operation];
  let verifiedApprovalRef: string | null = input.approvalRequestId || null;
  if (requiredApprovalAction) {
    if (!input.approvalRequestId) {
      throw new AppError(
        403,
        'DUAL_APPROVAL_REQUIRED',
        `Operation '${operation}' requires a verified dual-approval reference ('${requiredApprovalAction}') signed by a second authorised developer.`
      );
    }
    const consumed = await verifyAndConsumeApproval({
      approvalRequestId: input.approvalRequestId,
      expectedActionType: requiredApprovalAction,
      expectedTargetEntityId: tenant.id,
      expectedPayload: {
        systemCode: system.systemCode,
        tenantId: tenant.id,
        operation,
        parameters: input.parameters
      },
      executorId: actorId
    });
    verifiedApprovalRef = consumed.approvalId;
  }

  // 6. Sign Structured Command Envelope with Active Ed25519 Control Plane Key
  const signingKey = await getOrCreateActiveSigningKey('COMMAND_SIGNING', actorId);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + input.ttlSeconds * 1000);
  const commandId = `CMD-${now.getUTCFullYear()}-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const nonce = crypto.randomBytes(16).toString('hex');

  const signedPayload: SignedCentralCommandPayload = {
    commandId,
    systemId: system.id,
    systemCode: system.systemCode,
    tenantId: tenant.id,
    tenantUid: tenant.tenantUid,
    operation,
    permissionScope,
    idempotencyKey: input.idempotencyKey,
    nonce,
    issuedAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    actorId,
    approvalRef: verifiedApprovalRef,
    reason: input.reason,
    parameters: {
      ...input.parameters,
      ...(tenant.externalTenantId ? { externalTenantId: tenant.externalTenantId } : {})
    }
  };

  const envelope = signCentralCommand(signedPayload, signingKey.privateKeyPem, signingKey.keyId);
  const payloadSha256 = crypto
    .createHash('sha256')
    .update(canonicalJsonStringify(signedPayload), 'utf8')
    .digest('hex');

  // 7. Persist Command Record as DISPATCHED BEFORE Network Transmission
  const execution = await prisma.commandExecution.create({
    data: {
      commandId,
      idempotencyKey: input.idempotencyKey,
      nonce,
      developerId: actorId,
      systemId: system.id,
      tenantId: tenant.id,
      operation,
      permissionScope,
      signingKeyId: signingKey.keyId,
      payloadJson: signedPayload as unknown as Prisma.InputJsonValue,
      payloadSha256,
      signatureEd25519: envelope.signatureBase64,
      approvalRequestId: verifiedApprovalRef,
      reason: input.reason,
      issuedAt: now,
      expiresAt,
      previousState: tenant.lifecycleStatus,
      newState: tenant.lifecycleStatus, // Remains unchanged until real remote confirmation!
      executionResult: 'DISPATCHED'
    }
  });

  // 8. DNS-Rebinding-Safe Outbound Signed Dispatch to Target Product Adapter
  const env = getEnv();
  const allowLoopbackInDev = env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
  let remoteHttpStatus: number | null = null;
  let remoteReceiptJson: Record<string, unknown> | null = null;
  let finalResult: 'SUCCEEDED' | 'REJECTED' | 'FAILED' = 'FAILED';
  let errorDetails: string | null = null;

  try {
    const safeCommandEndpoint = await assertResolvedHostSafeForOutboundDispatch(
      system.commandEndpoint,
      'commandEndpoint',
      { allowLoopbackInDev }
    );

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(safeCommandEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-GBS-Command-Id': commandId,
          'X-GBS-Signing-Key-Id': signingKey.keyId,
          'X-GBS-Signature-Alg': 'Ed25519'
        },
        body: JSON.stringify(envelope),
        signal: controller.signal
      });
      remoteHttpStatus = resp.status;
      const rawText = await resp.text();
      try {
        remoteReceiptJson = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null;
      } catch {
        remoteReceiptJson = { rawResponse: rawText.slice(0, 500) };
      }

      if (resp.ok && remoteReceiptJson && remoteReceiptJson.acknowledged === true) {
        finalResult = 'SUCCEEDED';
      } else if (resp.status >= 400 && resp.status < 500) {
        finalResult = 'REJECTED';
        errorDetails = String(
          remoteReceiptJson?.message || remoteReceiptJson?.code || `Target adapter rejected command with HTTP ${resp.status}.`
        );
      } else {
        finalResult = 'FAILED';
        errorDetails = String(
          remoteReceiptJson?.message ||
            `Target adapter failed or did not confirm acknowledgment (HTTP ${resp.status}).`
        );
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    finalResult = 'FAILED';
    errorDetails = err instanceof Error ? err.message : 'Outbound command dispatch failed.';
  }

  // 9. Atomically Persist Confirmed State Transition ONLY on Verified SUCCEEDED Acknowledgment
  const completedAt = new Date();
  const persistedNewState = finalResult === 'SUCCEEDED' ? transition.targetState : tenant.lifecycleStatus;

  const updatedExecution = await prisma.$transaction(async (tx) => {
    if (finalResult === 'SUCCEEDED' && persistedNewState !== tenant.lifecycleStatus) {
      await tx.globalTenant.update({
        where: { id: tenant.id },
        data: {
          lifecycleStatus: persistedNewState,
          ...(persistedNewState === 'ACTIVE' && !tenant.activatedAt ? { activatedAt: completedAt } : {}),
          ...(operation === 'APPROVE' ? { approvedById: actorId, approvedAt: completedAt } : {})
        }
      });
    }

    return tx.commandExecution.update({
      where: { id: execution.id },
      data: {
        newState: persistedNewState,
        executionResult: finalResult,
        remoteHttpStatus,
        remoteReceiptJson: (remoteReceiptJson ?? undefined) as Prisma.InputJsonValue | undefined,
        errorDetails,
        completedAt
      },
      include: {
        system: { select: { systemCode: true, displayName: true } },
        tenant: { select: { id: true, tenantUid: true, tenantCode: true, officialName: true, lifecycleStatus: true } }
      }
    });
  });

  const httpStatus = finalResult === 'SUCCEEDED' ? 200 : finalResult === 'REJECTED' ? 409 : 502;
  await appendImmutableAuditEntry({
    actorType: 'DEVELOPER',
    actorId,
    actorIdentity: actorRole,
    systemId: system.id,
    tenantId: tenant.id,
    operation: `COMMAND_${operation}`,
    previousState: { lifecycleStatus: tenant.lifecycleStatus },
    newState: { lifecycleStatus: persistedNewState },
    commandId,
    approvalId: verifiedApprovalRef,
    result: finalResult === 'SUCCEEDED' ? 'SUCCESS' : finalResult === 'REJECTED' ? 'REJECTED' : 'FAILURE',
    securityContext: { signingKeyId: signingKey.keyId, remoteHttpStatus }
  }).catch(() => { });

  return {
    httpStatus,
    receipt: formatCommandReceipt(updatedExecution, false)
  };
}

export async function listCommandExecutions(query: {
  systemCode?: string;
  tenantId?: string;
  operation?: string;
  executionResult?: string;
  page: number;
  limit: number;
}) {
  const prisma = getPrisma();
  const where: Prisma.CommandExecutionWhereInput = {};
  if (query.systemCode) where.system = { systemCode: query.systemCode.trim().toUpperCase() };
  if (query.tenantId) where.tenantId = query.tenantId;
  if (query.operation) where.operation = query.operation;
  if (query.executionResult) where.executionResult = query.executionResult;

  const skip = (query.page - 1) * query.limit;
  const [total, rows] = await Promise.all([
    prisma.commandExecution.count({ where }),
    prisma.commandExecution.findMany({
      where,
      skip,
      take: query.limit,
      orderBy: { createdAt: 'desc' },
      include: {
        system: { select: { systemCode: true, displayName: true } },
        tenant: { select: { id: true, tenantUid: true, tenantCode: true, officialName: true, lifecycleStatus: true } }
      }
    })
  ]);

  return {
    commands: rows.map((r) => formatCommandReceipt(r, false)),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit))
    }
  };
}

export async function getCommandExecutionByCommandId(commandId: string) {
  const prisma = getPrisma();
  const row = await prisma.commandExecution.findUnique({
    where: { commandId: commandId.trim().toUpperCase() },
    include: {
      system: { select: { systemCode: true, displayName: true } },
      tenant: { select: { id: true, tenantUid: true, tenantCode: true, officialName: true, lifecycleStatus: true } }
    }
  });
  if (!row) {
    throw new AppError(404, 'COMMAND_NOT_FOUND', `Command '${commandId}' was not found.`);
  }
  return {
    command: formatCommandReceipt(row, false),
    cryptographicProof: {
      algorithm: 'Ed25519',
      signingKeyId: row.signingKeyId,
      payloadSha256: row.payloadSha256,
      signatureEd25519: row.signatureEd25519,
      nonce: row.nonce
    }
  };
}

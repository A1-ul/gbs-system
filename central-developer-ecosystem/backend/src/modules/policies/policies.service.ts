import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { getPrisma } from '../../core/database/prisma';
import { generateOpaqueToken } from '../../core/crypto/tokens';
import { AppError } from '../../core/errors/AppError';
import { sendOfficialPolicyEmailViaGmail, type GmailApiSendFn } from './gmailOAuth.service';

export function hashAckToken(rawToken: string): string {
  return crypto.createHash('sha256').update(`gbs_policy_ack:${rawToken.trim()}`, 'utf8').digest('hex');
}

function generateDeliveryRef(): string {
  const yr = new Date().getUTCFullYear();
  return `DLV-${yr}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

export async function createPolicyDocument(params: {
  actorId: string;
  policyCode: string;
  category: string;
  title: string;
  summary: string;
  bodyMarkdown: string;
  targetScope: 'SINGLE_TENANT' | 'SELECTED_TENANTS' | 'SINGLE_SYSTEM' | 'MULTIPLE_SYSTEMS' | 'ALL_AUTHORIZED_TENANTS';
  targetSystemCodes: string[];
  targetTenantIds: string[];
  deliveryChannels: Array<'IN_APP' | 'GMAIL_OAUTH'>;
  requiresAcknowledgement: boolean;
  effectiveDate?: string;
  reviewDate?: string;
}) {
  const code = params.policyCode.trim().toUpperCase();
  const sysCodes = Array.from(new Set(params.targetSystemCodes.map((s) => s.trim().toUpperCase())));
  const tenantIds = Array.from(new Set(params.targetTenantIds));
  const channels = Array.from(new Set(params.deliveryChannels));

  if (params.targetScope === 'SINGLE_TENANT' && tenantIds.length !== 1) {
    throw new AppError(400, 'INVALID_TARGET_SCOPE', 'SINGLE_TENANT scope requires exactly 1 tenantId.');
  }
  if (params.targetScope === 'SELECTED_TENANTS' && tenantIds.length < 1) {
    throw new AppError(400, 'INVALID_TARGET_SCOPE', 'SELECTED_TENANTS scope requires at least 1 tenantId.');
  }
  if (params.targetScope === 'SINGLE_SYSTEM' && sysCodes.length !== 1) {
    throw new AppError(400, 'INVALID_TARGET_SCOPE', 'SINGLE_SYSTEM scope requires exactly 1 systemCode.');
  }
  if (params.targetScope === 'MULTIPLE_SYSTEMS' && sysCodes.length < 2) {
    throw new AppError(400, 'INVALID_TARGET_SCOPE', 'MULTIPLE_SYSTEMS scope requires at least 2 systemCodes.');
  }

  const effectiveDate = params.effectiveDate ? new Date(params.effectiveDate) : new Date();
  const reviewDate = params.reviewDate ? new Date(params.reviewDate) : null;
  if (reviewDate && reviewDate <= effectiveDate) {
    throw new AppError(400, 'INVALID_REVIEW_DATE', 'reviewDate must be strictly after effectiveDate.');
  }

  const prisma = getPrisma();
  const latest = await prisma.policyDocument.findFirst({
    where: { policyCode: code },
    orderBy: { versionNumber: 'desc' }
  });
  const nextVersion = (latest?.versionNumber || 0) + 1;

  const created = await prisma.policyDocument.create({
    data: {
      policyCode: code,
      versionNumber: nextVersion,
      category: params.category,
      title: params.title,
      summary: params.summary,
      bodyMarkdown: params.bodyMarkdown,
      targetScope: params.targetScope,
      targetSystemCodes: sysCodes,
      targetTenantIds: tenantIds,
      deliveryChannels: channels,
      requiresAcknowledgement: params.requiresAcknowledgement,
      issuingDeveloperId: params.actorId,
      effectiveDate,
      reviewDate,
      status: 'DRAFT'
    }
  });

  return { policy: created };
}

/**
 * Publishes a DRAFT policy version, supersedes any older PUBLISHED version of the same policyCode,
 * resolves targeted authorized tenants cleanly, and dispatches across requested channels (IN_APP + honest GMAIL_OAUTH).
 */
export async function publishAndDispatchPolicy(
  policyId: string,
  actorId: string,
  gmailSendFn?: GmailApiSendFn
) {
  const prisma = getPrisma();
  const policy = await prisma.policyDocument.findUnique({ where: { id: policyId } });
  if (!policy) throw new AppError(404, 'POLICY_NOT_FOUND', 'Policy document not found.');
  if (policy.status !== 'DRAFT') {
    throw new AppError(409, 'POLICY_ALREADY_PUBLISHED', `Policy status is '${policy.status}'; only DRAFT versions may be published.`);
  }

  // Strictly restrict policy recipients to AUTHORIZED tenants (exclude PENDING_APPROVAL, REJECTED, ARCHIVED)
  const whereTenant: Prisma.GlobalTenantWhereInput = {
    lifecycleStatus: { notIn: ['PENDING_APPROVAL', 'REJECTED', 'ARCHIVED'] }
  };

  if (policy.targetScope === 'SINGLE_TENANT' || policy.targetScope === 'SELECTED_TENANTS') {
    whereTenant.id = { in: policy.targetTenantIds };
  } else if (policy.targetScope === 'SINGLE_SYSTEM' || policy.targetScope === 'MULTIPLE_SYSTEMS') {
    whereTenant.system = { systemCode: { in: policy.targetSystemCodes } };
  }

  const targets = await prisma.globalTenant.findMany({
    where: whereTenant,
    include: { system: { select: { systemCode: true, displayName: true } } }
  });

  if (targets.length === 0) {
    throw new AppError(409, 'NO_AUTHORIZED_TARGET_TENANTS', 'No authorized tenants matched the policy target scope.');
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.policyDocument.updateMany({
      where: { policyCode: policy.policyCode, status: 'PUBLISHED' },
      data: { status: 'SUPERSEDED' }
    });
    await tx.policyDocument.update({
      where: { id: policy.id },
      data: { status: 'PUBLISHED', publishedAt: now }
    });
  });

  const deliveriesSummary: Array<{
    deliveryRef: string;
    tenantId: string;
    tenantUid: string;
    systemCode: string;
    channel: string;
    deliveryStatus: string;
    externalMessageId: string | null;
    failureReason: string | null;
    ackToken: string;
  }> = [];

  for (const tenant of targets) {
    for (const channel of policy.deliveryChannels) {
      const rawAckToken = generateOpaqueToken(24);
      let deliveryStatus: 'DELIVERED' | 'FAILED' | 'SKIPPED_NOT_CONFIGURED' = 'DELIVERED';
      let externalMessageId: string | null = null;
      let failureReason: string | null = null;
      let deliveredAt: Date | null = now;

      if (channel === 'GMAIL_OAUTH') {
        const res = await sendOfficialPolicyEmailViaGmail(
          actorId,
          {
            to: tenant.adminEmail,
            subject: `[GBS Official ${policy.category}] ${policy.title} (${policy.policyCode} v${policy.versionNumber})`,
            bodyText: `${policy.summary}\n\n${policy.bodyMarkdown}\n\nEffective Date: ${policy.effectiveDate.toISOString()}`
          },
          gmailSendFn
        );
        if (res.status === 'DELIVERED') {
          deliveryStatus = 'DELIVERED';
          externalMessageId = res.messageId;
          deliveredAt = new Date();
        } else {
          deliveryStatus = res.status;
          failureReason = res.reason;
          deliveredAt = null;
        }
      }

      const row = await prisma.policyDelivery.create({
        data: {
          deliveryRef: generateDeliveryRef(),
          policyId: policy.id,
          tenantId: tenant.id,
          systemId: tenant.systemId,
          recipientEmail: tenant.adminEmail,
          channel,
          deliveryStatus,
          externalMessageId,
          failureReason,
          ackTokenHash: hashAckToken(rawAckToken),
          deliveredAt
        }
      });

      deliveriesSummary.push({
        deliveryRef: row.deliveryRef,
        tenantId: tenant.id,
        tenantUid: tenant.tenantUid,
        systemCode: tenant.system.systemCode,
        channel,
        deliveryStatus: row.deliveryStatus,
        externalMessageId: row.externalMessageId,
        failureReason: row.failureReason,
        ackToken: rawAckToken
      });
    }
  }

  return {
    policyId: policy.id,
    policyCode: policy.policyCode,
    versionNumber: policy.versionNumber,
    status: 'PUBLISHED',
    publishedAt: now.toISOString(),
    targetedAuthorizedTenants: targets.length,
    deliveries: deliveriesSummary
  };
}

/**
 * Tenant-facing official policy acknowledgement authenticated by single-delivery X-Policy-Ack-Token.
 */
export async function acknowledgePolicyDelivery(params: {
  deliveryRef: string;
  rawAckToken: string;
  acknowledgedByName: string;
  acknowledgedByEmail: string;
  ipAddress: string;
}) {
  if (!params.rawAckToken || params.rawAckToken.trim().length < 16) {
    throw new AppError(401, 'ACK_TOKEN_REQUIRED', 'A valid X-Policy-Ack-Token header is required.');
  }
  const prisma = getPrisma();
  const row = await prisma.policyDelivery.findFirst({
    where: {
      deliveryRef: params.deliveryRef.trim().toUpperCase(),
      ackTokenHash: hashAckToken(params.rawAckToken)
    },
    include: { policy: { select: { policyCode: true, versionNumber: true, title: true } } }
  });
  if (!row) {
    throw new AppError(401, 'INVALID_ACK_TOKEN', 'Invalid delivery reference or acknowledgement token.');
  }
  if (row.acknowledgedAt) {
    throw new AppError(409, 'POLICY_ALREADY_ACKNOWLEDGED', 'This policy delivery has already been acknowledged.');
  }

  const now = new Date();
  const updated = await prisma.policyDelivery.update({
    where: { id: row.id },
    data: {
      acknowledgedAt: now,
      acknowledgedByName: params.acknowledgedByName,
      acknowledgedByEmail: params.acknowledgedByEmail.toLowerCase(),
      acknowledgementIp: params.ipAddress
    }
  });

  return {
    deliveryRef: updated.deliveryRef,
    policyCode: row.policy.policyCode,
    versionNumber: row.policy.versionNumber,
    title: row.policy.title,
    acknowledgedAt: updated.acknowledgedAt!.toISOString(),
    acknowledgedByName: updated.acknowledgedByName,
    acknowledgedByEmail: updated.acknowledgedByEmail
  };
}

export async function getPolicyCommunicationHistory(filter: {
  category?: string;
  policyCode?: string;
  status?: string;
  tenantId?: string;
}) {
  const prisma = getPrisma();
  const policies = await prisma.policyDocument.findMany({
    where: {
      ...(filter.category ? { category: filter.category } : {}),
      ...(filter.policyCode ? { policyCode: filter.policyCode.trim().toUpperCase() } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.tenantId ? { deliveries: { some: { tenantId: filter.tenantId } } } : {})
    },
    orderBy: [{ createdAt: 'desc' }],
    include: {
      issuingDeveloper: { select: { id: true, fullName: true, email: true, role: true } },
      deliveries: {
        where: filter.tenantId ? { tenantId: filter.tenantId } : undefined,
        select: {
          deliveryRef: true,
          tenantId: true,
          recipientEmail: true,
          channel: true,
          deliveryStatus: true,
          externalMessageId: true,
          failureReason: true,
          deliveredAt: true,
          acknowledgedAt: true,
          acknowledgedByName: true,
          acknowledgedByEmail: true
        }
      }
    }
  });

  return {
    policies: policies.map((p) => {
      const deliveredCount = p.deliveries.filter((d) => d.deliveryStatus === 'DELIVERED').length;
      const acknowledgedCount = p.deliveries.filter((d) => Boolean(d.acknowledgedAt)).length;
      const skippedNotConfiguredCount = p.deliveries.filter((d) => d.deliveryStatus === 'SKIPPED_NOT_CONFIGURED').length;
      return {
        ...p,
        stats: {
          totalDeliveries: p.deliveries.length,
          deliveredCount,
          acknowledgedCount,
          pendingAckCount: Math.max(0, deliveredCount - acknowledgedCount),
          skippedNotConfiguredCount
        }
      };
    })
  };
}

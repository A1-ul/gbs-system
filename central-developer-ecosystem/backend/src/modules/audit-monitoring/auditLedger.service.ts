import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { getPrisma } from '../../core/database/prisma';
import { canonicalJsonStringify } from '../../../../sdk/dist/index';

export const GENESIS_AUDIT_HASH = '0'.repeat(64);
const AUDIT_CHAIN_ADVISORY_LOCK_ID = 916001;

export interface AppendAuditEntryInput {
  actorType: 'DEVELOPER' | 'SYSTEM' | 'TENANT' | 'AUTOMATION';
  actorId: string;
  actorIdentity: string;
  systemId?: string | null;
  tenantId?: string | null;
  operation: string;
  previousState?: Record<string, unknown> | null;
  newState?: Record<string, unknown> | null;
  commandId?: string | null;
  approvalId?: string | null;
  result: 'SUCCESS' | 'FAILURE' | 'REJECTED' | 'DENIED';
  securityContext?: Record<string, unknown>;
}

export function computeAuditEntryHash(fields: {
  id: string;
  actorType: string;
  actorId: string;
  actorIdentity: string;
  systemId: string | null;
  tenantId: string | null;
  operation: string;
  previousStateJson: unknown;
  newStateJson: unknown;
  commandId: string | null;
  approvalId: string | null;
  result: string;
  securityContextJson: unknown;
  prevHash: string;
  createdAtIso: string;
}): string {
  const canonical = canonicalJsonStringify(fields);
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * Appends a tamper-evident entry to the PostgreSQL append-only hash-chained audit ledger.
 * Uses a PostgreSQL transaction-scoped advisory lock so concurrent operations form a strictly linear SHA-256 chain.
 */
export async function appendImmutableAuditEntry(input: AppendAuditEntryInput) {
  const prisma = getPrisma();
  const id = crypto.randomUUID();
  const createdAt = new Date();
  // Round to millisecond ISO precision matching PostgreSQL TIMESTAMP(3)
  createdAt.setMilliseconds(createdAt.getMilliseconds());
  const createdAtIso = createdAt.toISOString();

  const created = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${AUDIT_CHAIN_ADVISORY_LOCK_ID})`;

    const prev = await tx.immutableAuditLog.findFirst({
      orderBy: { seq: 'desc' },
      select: { entryHash: true }
    });
    const prevHash = prev?.entryHash || GENESIS_AUDIT_HASH;

    const previousStateJson = input.previousState ?? null;
    const newStateJson = input.newState ?? null;
    const securityContextJson = input.securityContext ?? {};

    const entryHash = computeAuditEntryHash({
      id,
      actorType: input.actorType,
      actorId: input.actorId,
      actorIdentity: input.actorIdentity,
      systemId: input.systemId ?? null,
      tenantId: input.tenantId ?? null,
      operation: input.operation,
      previousStateJson,
      newStateJson,
      commandId: input.commandId ?? null,
      approvalId: input.approvalId ?? null,
      result: input.result,
      securityContextJson,
      prevHash,
      createdAtIso
    });

    return tx.immutableAuditLog.create({
      data: {
        id,
        actorType: input.actorType,
        actorId: input.actorId,
        actorIdentity: input.actorIdentity,
        systemId: input.systemId ?? null,
        tenantId: input.tenantId ?? null,
        operation: input.operation,
        previousStateJson: previousStateJson !== null ? (previousStateJson as Prisma.InputJsonValue) : undefined,
        newStateJson: newStateJson !== null ? (newStateJson as Prisma.InputJsonValue) : undefined,
        commandId: input.commandId ?? null,
        approvalId: input.approvalId ?? null,
        result: input.result,
        securityContextJson: securityContextJson as Prisma.InputJsonValue,
        prevHash,
        entryHash,
        createdAt
      }
    });
  });

  return {
    ...created,
    seq: created.seq.toString()
  };
}

/**
 * Cryptographically verifies the entire SHA-256 hash chain from genesis (seq 1) to head.
 * Detects any altered field, broken prevHash pointer, or missing row immediately!
 */
export async function verifyAuditChainIntegrity() {
  const prisma = getPrisma();
  const rows = await prisma.immutableAuditLog.findMany({
    orderBy: { seq: 'asc' }
  });

  let expectedPrevHash = GENESIS_AUDIT_HASH;
  for (const row of rows) {
    if (row.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        totalEntries: rows.length,
        brokenAtSeq: row.seq.toString(),
        brokenEntryId: row.id,
        reason: `Broken prevHash link at seq ${row.seq.toString()}: expected ${expectedPrevHash}, found ${row.prevHash}.`
      };
    }

    const recomputed = computeAuditEntryHash({
      id: row.id,
      actorType: row.actorType,
      actorId: row.actorId,
      actorIdentity: row.actorIdentity,
      systemId: row.systemId,
      tenantId: row.tenantId,
      operation: row.operation,
      previousStateJson: row.previousStateJson ?? null,
      newStateJson: row.newStateJson ?? null,
      commandId: row.commandId,
      approvalId: row.approvalId,
      result: row.result,
      securityContextJson: row.securityContextJson ?? {},
      prevHash: row.prevHash,
      createdAtIso: row.createdAt.toISOString()
    });

    if (recomputed !== row.entryHash) {
      return {
        valid: false,
        totalEntries: rows.length,
        brokenAtSeq: row.seq.toString(),
        brokenEntryId: row.id,
        reason: `Entry hash mismatch at seq ${row.seq.toString()}: stored content does not match cryptographic digest.`
      };
    }
    expectedPrevHash = row.entryHash;
  }

  const head = rows[rows.length - 1];
  return {
    valid: true,
    totalEntries: rows.length,
    headSeq: head ? head.seq.toString() : '0',
    headHash: head ? head.entryHash : GENESIS_AUDIT_HASH,
    verifiedAt: new Date().toISOString()
  };
}

export async function listImmutableAuditLogs(filter: {
  operation?: string;
  actorId?: string;
  systemId?: string;
  tenantId?: string;
  result?: string;
  page: number;
  limit: number;
}) {
  const prisma = getPrisma();
  const where: Prisma.ImmutableAuditLogWhereInput = {};
  if (filter.operation) where.operation = { contains: filter.operation.trim(), mode: 'insensitive' };
  if (filter.actorId) where.actorId = filter.actorId.trim();
  if (filter.systemId) where.systemId = filter.systemId;
  if (filter.tenantId) where.tenantId = filter.tenantId;
  if (filter.result) where.result = filter.result.trim().toUpperCase();

  const skip = (filter.page - 1) * filter.limit;
  const [total, rows] = await Promise.all([
    prisma.immutableAuditLog.count({ where }),
    prisma.immutableAuditLog.findMany({
      where,
      skip,
      take: filter.limit,
      orderBy: { seq: 'desc' }
    })
  ]);

  return {
    entries: rows.map((r) => ({ ...r, seq: r.seq.toString() })),
    pagination: {
      page: filter.page,
      limit: filter.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / filter.limit))
    }
  };
}

function escapeCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Authorized Compliance Export (JSON or RFC 4180 CSV) paired with live chain verification and export SHA-256 digest.
 */
export async function exportComplianceAuditLogs(format: 'JSON' | 'CSV', limit = 1000) {
  const prisma = getPrisma();
  const [chainVerification, rows] = await Promise.all([
    verifyAuditChainIntegrity(),
    prisma.immutableAuditLog.findMany({
      orderBy: { seq: 'asc' },
      take: Math.min(5000, Math.max(1, limit))
    })
  ]);

  const normalized = rows.map((r) => ({
    seq: r.seq.toString(),
    id: r.id,
    actorType: r.actorType,
    actorId: r.actorId,
    actorIdentity: r.actorIdentity,
    systemId: r.systemId,
    tenantId: r.tenantId,
    operation: r.operation,
    commandId: r.commandId,
    approvalId: r.approvalId,
    result: r.result,
    prevHash: r.prevHash,
    entryHash: r.entryHash,
    createdAt: r.createdAt.toISOString(),
    previousStateJson: r.previousStateJson,
    newStateJson: r.newStateJson,
    securityContextJson: r.securityContextJson
  }));

  if (format === 'CSV') {
    const headers = [
      'seq',
      'id',
      'createdAt',
      'actorType',
      'actorId',
      'actorIdentity',
      'systemId',
      'tenantId',
      'operation',
      'commandId',
      'approvalId',
      'result',
      'prevHash',
      'entryHash'
    ];
    const lines = [
      headers.join(','),
      ...normalized.map((r) =>
        headers.map((h) => escapeCsvCell((r as Record<string, unknown>)[h])).join(',')
      )
    ];
    const csvPayload = lines.join('\r\n');
    const exportSha256 = crypto.createHash('sha256').update(csvPayload, 'utf8').digest('hex');
    return {
      format: 'CSV',
      entryCount: normalized.length,
      chainVerified: chainVerification.valid,
      exportSha256,
      generatedAt: new Date().toISOString(),
      content: csvPayload
    };
  }

  const jsonContent = JSON.stringify(normalized, null, 2);
  const exportSha256 = crypto.createHash('sha256').update(jsonContent, 'utf8').digest('hex');
  return {
    format: 'JSON',
    entryCount: normalized.length,
    chainVerified: chainVerification.valid,
    exportSha256,
    generatedAt: new Date().toISOString(),
    entries: normalized
  };
}

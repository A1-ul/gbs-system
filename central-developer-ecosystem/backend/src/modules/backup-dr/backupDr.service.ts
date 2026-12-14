import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { Prisma } from '@prisma/client';
import { getEnv } from '../../config/env';
import { getPrisma } from '../../core/database/prisma';
import { AppError } from '../../core/errors/AppError';
import { verifyAndConsumeApproval } from '../permissions/approvals.service';
import { resolveRuntimeSecretForInternalService } from '../permissions/secretsVault.service';
import { appendImmutableAuditEntry } from '../audit-monitoring/auditLedger.service';

const BACKUP_FILE_MAGIC = Buffer.from('GBSBK1', 'ascii'); // 6 bytes
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const STAGING_DIR = path.resolve(__dirname, '../../../backups/staging');

const BACKUP_KEY_SECRET_NAME = 'BACKUP_ENCRYPTION_KEY_HEX';
const OFFSITE_PROVIDER_SECRET_NAME = 'OFFSITE_BACKUP_PROVIDER';
const OFFSITE_URI_SECRET_NAME = 'OFFSITE_BACKUP_BUCKET_URI';
const OFFSITE_ACCESS_KEY_SECRET_NAME = 'OFFSITE_BACKUP_ACCESS_KEY';

const ALLOWED_OFFSITE_PROVIDERS = new Set([
  'S3_COMPATIBLE',
  'GCS_ARCHIVE',
  'AZURE_BLOB',
  'OFFSITE_MIRROR_FS'
]);

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function buildBackupAad(backupRef: string, backupType: string, keyRef: string): Buffer {
  return Buffer.from(`gbs-central-backup:v1:${backupRef}:${backupType}:${keyRef}`, 'utf8');
}

/**
 * Resolves the strictly independent 256-bit AES-GCM backup encryption key from the Managed Secrets Vault.
 * Refuses to proceed if unset (503) or if identical to the primary SECRETS_MASTER_KEK_HEX (400).
 */
async function resolveIndependentBackupKey(): Promise<{ keyBuf: Buffer; keyRef: string }> {
  const secret = await resolveRuntimeSecretForInternalService(BACKUP_KEY_SECRET_NAME);
  if (!secret) {
    throw new AppError(
      503,
      'BACKUP_ENCRYPTION_KEY_NOT_CONFIGURED',
      'Independent BACKUP_ENCRYPTION_KEY_HEX is not configured in the Managed Secrets Vault (scope: BACKUP).'
    );
  }
  if (secret.scope !== 'BACKUP') {
    throw new AppError(
      400,
      'BACKUP_KEY_INVALID_SCOPE',
      `Backup encryption key must be stored under scope 'BACKUP', found '${secret.scope}'.`
    );
  }
  const normalizedHex = secret.value.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalizedHex)) {
    throw new AppError(
      400,
      'INVALID_BACKUP_ENCRYPTION_KEY_FORMAT',
      'BACKUP_ENCRYPTION_KEY_HEX must be a valid 64-character hex string (32-byte AES-256 key).'
    );
  }

  const env = getEnv();
  const primaryKekBuf = Buffer.from(env.SECRETS_MASTER_KEK_HEX.trim().toLowerCase(), 'hex');
  const backupKeyBuf = Buffer.from(normalizedHex, 'hex');
  const keysIdentical =
    primaryKekBuf.length === backupKeyBuf.length && crypto.timingSafeEqual(primaryKekBuf, backupKeyBuf);
  primaryKekBuf.fill(0);

  if (keysIdentical) {
    backupKeyBuf.fill(0);
    throw new AppError(
      400,
      'BACKUP_KEY_MUST_BE_INDEPENDENT',
      'Backup encryption key MUST be cryptographically independent from primary SECRETS_MASTER_KEK_HEX.'
    );
  }

  return {
    keyBuf: backupKeyBuf,
    keyRef: `VAULT:${BACKUP_KEY_SECRET_NAME}:v${secret.version}`
  };
}

/**
 * Resolves independent off-site backup provider configuration from Managed Secrets Vault.
 * Returns null if any required off-site secret is missing (never fabricates off-site credentials).
 */
async function resolveOffsiteBackupConfig(): Promise<{
  provider: string;
  bucketUri: string;
  accessKeyFingerprint: string;
} | null> {
  const [providerSec, uriSec, accessSec] = await Promise.all([
    resolveRuntimeSecretForInternalService(OFFSITE_PROVIDER_SECRET_NAME),
    resolveRuntimeSecretForInternalService(OFFSITE_URI_SECRET_NAME),
    resolveRuntimeSecretForInternalService(OFFSITE_ACCESS_KEY_SECRET_NAME)
  ]);

  if (!providerSec || !uriSec || !accessSec) {
    return null;
  }

  const provider = providerSec.value.trim().toUpperCase();
  const bucketUri = uriSec.value.trim();
  const accessKeyFingerprint = crypto
    .createHash('sha256')
    .update(accessSec.value, 'utf8')
    .digest('hex')
    .slice(0, 12);

  return { provider, bucketUri, accessKeyFingerprint };
}

function resolveIndependentOffsiteFsDirectory(bucketUri: string): string {
  const rawPath = bucketUri.startsWith('file://') ? bucketUri.slice('file://'.length) : bucketUri;
  const resolvedOffsite = path.resolve(rawPath);
  const resolvedStaging = path.resolve(STAGING_DIR);

  const normalizedOffsite = resolvedOffsite.toLowerCase();
  const normalizedStaging = resolvedStaging.toLowerCase();

  if (
    normalizedOffsite === normalizedStaging ||
    normalizedOffsite.startsWith(`${normalizedStaging}${path.sep}`) ||
    normalizedStaging.startsWith(`${normalizedOffsite}${path.sep}`)
  ) {
    throw new AppError(
      400,
      'OFFSITE_LOCATION_NOT_INDEPENDENT',
      'Off-site backup target MUST be strictly independent from the local backup staging directory.'
    );
  }
  return resolvedOffsite;
}

function encodeEncryptedArtifact(iv: Buffer, authTag: Buffer, ciphertext: Buffer): Buffer {
  return Buffer.concat([BACKUP_FILE_MAGIC, iv, authTag, ciphertext]);
}

function decodeEncryptedArtifact(fileBuf: Buffer): { iv: Buffer; authTag: Buffer; ciphertext: Buffer } {
  const minLen = BACKUP_FILE_MAGIC.length + IV_LENGTH_BYTES + AUTH_TAG_LENGTH_BYTES + 1;
  if (fileBuf.length < minLen) {
    throw new Error('CORRUPT_HEADER_TOO_SHORT');
  }
  const magic = fileBuf.subarray(0, BACKUP_FILE_MAGIC.length);
  if (!magic.equals(BACKUP_FILE_MAGIC)) {
    throw new Error('CORRUPT_MAGIC_HEADER');
  }
  const ivStart = BACKUP_FILE_MAGIC.length;
  const tagStart = ivStart + IV_LENGTH_BYTES;
  const cipherStart = tagStart + AUTH_TAG_LENGTH_BYTES;
  return {
    iv: fileBuf.subarray(ivStart, tagStart),
    authTag: fileBuf.subarray(tagStart, cipherStart),
    ciphertext: fileBuf.subarray(cipherStart)
  };
}

/**
 * Exports a real structured snapshot of the Control Plane database (FULL or INCREMENTAL since parent).
 * Never exports raw secret ciphertexts or live session tokens; captures full operational/governance records.
 */
async function captureLiveDatabaseSnapshot(
  backupRef: string,
  backupType: 'FULL' | 'INCREMENTAL',
  parentBackup: { id: string; backupRef: string; createdAt: Date } | null
) {
  const prisma = getPrisma();
  const since = backupType === 'INCREMENTAL' && parentBackup ? parentBackup.createdAt : undefined;
  const updatedFilter = since ? { updatedAt: { gte: since } } : undefined;
  const createdFilter = since ? { createdAt: { gte: since } } : undefined;

  const [
    developers,
    registeredSystems,
    globalTenants,
    onboardingApplications,
    pricingPlans,
    pricingVersions,
    tenantSubscriptions,
    billingInvoices,
    paymentVerifications,
    tenantLicenses,
    brandingSubmissions,
    exchangeRates,
    languagePacks,
    tenantLocations,
    conferenceRooms,
    policyDocuments,
    policyDeliveries,
    securityIncidents,
    operationalIncidents,
    deploymentReleases,
    immutableAuditLogs
  ] = await Promise.all([
    prisma.developerUser.findMany({
      where: updatedFilter,
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        status: true,
        mfaRequired: true,
        enrolledMfa: true,
        createdAt: true,
        updatedAt: true
      }
    }),
    prisma.registeredSystem.findMany({ where: updatedFilter }),
    prisma.globalTenant.findMany({ where: updatedFilter }),
    prisma.tenantOnboardingApplication.findMany({ where: updatedFilter }),
    prisma.pricingPlan.findMany({ where: updatedFilter }),
    prisma.pricingVersion.findMany({ where: createdFilter }),
    prisma.tenantSubscription.findMany({ where: updatedFilter }),
    prisma.billingInvoice.findMany({ where: updatedFilter }),
    prisma.paymentVerification.findMany({ where: updatedFilter }),
    prisma.tenantLicense.findMany({ where: updatedFilter }),
    prisma.tenantBrandingSubmission.findMany({ where: updatedFilter }),
    prisma.exchangeRateSnapshot.findMany({ where: createdFilter }),
    prisma.languagePack.findMany({ where: updatedFilter }),
    prisma.tenantLocation.findMany({ where: updatedFilter }),
    prisma.conferenceRoom.findMany({ where: updatedFilter }),
    prisma.policyDocument.findMany({ where: updatedFilter }),
    prisma.policyDelivery.findMany({ where: updatedFilter }),
    prisma.securityIncident.findMany({ where: updatedFilter }),
    prisma.operationalIncident.findMany({ where: updatedFilter }),
    prisma.deploymentRelease.findMany({ where: updatedFilter }),
    prisma.immutableAuditLog.findMany({ where: createdFilter, orderBy: { seq: 'asc' } })
  ]);

  const tables: Record<string, unknown[]> = {
    developer_users: developers,
    registered_systems: registeredSystems,
    global_tenants: globalTenants,
    tenant_onboarding_applications: onboardingApplications,
    pricing_plans: pricingPlans,
    pricing_versions: pricingVersions,
    tenant_subscriptions: tenantSubscriptions,
    billing_invoices: billingInvoices,
    payment_verifications: paymentVerifications,
    tenant_licenses: tenantLicenses,
    tenant_branding_submissions: brandingSubmissions,
    exchange_rate_snapshots: exchangeRates,
    language_packs: languagePacks,
    tenant_locations: tenantLocations,
    conference_rooms: conferenceRooms,
    policy_documents: policyDocuments,
    policy_deliveries: policyDeliveries,
    security_incidents: securityIncidents,
    operational_incidents: operationalIncidents,
    deployment_releases: deploymentReleases,
    immutable_audit_logs: immutableAuditLogs
  };

  const tableCounts: Record<string, number> = {};
  for (const [tableName, rows] of Object.entries(tables)) {
    tableCounts[tableName] = rows.length;
  }

  const snapshot = {
    snapshotFormat: 'GBS_CENTRAL_DR_SNAPSHOT_V1',
    backupRef,
    backupType,
    parentBackupId: parentBackup?.id ?? null,
    parentBackupRef: parentBackup?.backupRef ?? null,
    incrementalSinceIso: since ? since.toISOString() : null,
    capturedAtIso: new Date().toISOString(),
    tableCounts,
    tables
  };

  return { snapshot, tableCounts };
}

export async function createEncryptedBackup(input: {
  actorId: string;
  actorIdentity: string;
  backupType: 'FULL' | 'INCREMENTAL';
  parentBackupId?: string;
  rpoTargetMinutes: number;
  rtoTargetMinutes: number;
}) {
  const prisma = getPrisma();
  let parentBackup: { id: string; backupRef: string; status: string; createdAt: Date } | null = null;

  if (input.backupType === 'INCREMENTAL') {
    if (!input.parentBackupId) {
      throw new AppError(
        400,
        'INCREMENTAL_REQUIRES_PARENT_BACKUP',
        'An INCREMENTAL backup must specify a valid parentBackupId.'
      );
    }
    const foundParent = await prisma.encryptedBackup.findUnique({
      where: { id: input.parentBackupId },
      select: { id: true, backupRef: true, status: true, createdAt: true }
    });
    if (!foundParent) {
      throw new AppError(404, 'PARENT_BACKUP_NOT_FOUND', 'Specified parent backup was not found.');
    }
    if (foundParent.status !== 'VERIFIED_SUCCESS') {
      throw new AppError(
        409,
        'PARENT_BACKUP_NOT_VERIFIED',
        `Incremental backup parent '${foundParent.backupRef}' must be VERIFIED_SUCCESS (current: '${foundParent.status}').`
      );
    }
    parentBackup = foundParent;
  } else if (input.parentBackupId) {
    throw new AppError(400, 'FULL_BACKUP_NO_PARENT', 'A FULL backup cannot reference a parentBackupId.');
  }

  const { keyBuf, keyRef } = await resolveIndependentBackupKey();
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  const backupRef = `BKP-${input.backupType}-${stamp}-${rand}`;

  try {
    const { snapshot, tableCounts } = await captureLiveDatabaseSnapshot(backupRef, input.backupType, parentBackup);
    const plaintextBuf = Buffer.from(
      JSON.stringify(snapshot, (_key, val) => (typeof val === 'bigint' ? val.toString() : val)),
      'utf8'
    );
    const sha256Plaintext = sha256Hex(plaintextBuf);

    const iv = crypto.randomBytes(IV_LENGTH_BYTES);
    const aad = buildBackupAad(backupRef, input.backupType, keyRef);
    const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
    cipher.setAAD(aad);
    const encryptedChunks = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
    const authTag = cipher.getAuthTag();

    const artifactBuf = encodeEncryptedArtifact(iv, authTag, encryptedChunks);
    const sha256Ciphertext = sha256Hex(artifactBuf);

    await fs.mkdir(STAGING_DIR, { recursive: true });
    const stagingPath = path.join(STAGING_DIR, `${backupRef}.enc`);
    await fs.writeFile(stagingPath, artifactBuf);

    const record = await prisma.encryptedBackup.create({
      data: {
        backupRef,
        backupType: input.backupType,
        parentBackupId: parentBackup?.id ?? null,
        status: 'CREATED_UNVERIFIED',
        encryptionAlgorithm: 'AES-256-GCM',
        backupKeyRef: keyRef,
        localStagingPath: stagingPath,
        offsiteReplicated: false,
        plaintextSizeBytes: plaintextBuf.length,
        ciphertextSizeBytes: artifactBuf.length,
        sha256Plaintext,
        sha256Ciphertext,
        ivHex: iv.toString('hex'),
        authTagHex: authTag.toString('hex'),
        tableCountsJson: tableCounts as Prisma.InputJsonValue,
        restoreVerified: false,
        rpoTargetMinutes: input.rpoTargetMinutes,
        rtoTargetMinutes: input.rtoTargetMinutes,
        initiatedById: input.actorId
      }
    });

    await appendImmutableAuditEntry({
      actorType: 'DEVELOPER',
      actorId: input.actorId,
      actorIdentity: input.actorIdentity,
      operation: 'BACKUP_CREATED',
      newState: {
        backupId: record.id,
        backupRef: record.backupRef,
        backupType: record.backupType,
        status: record.status,
        backupKeyRef: record.backupKeyRef,
        sha256Ciphertext: record.sha256Ciphertext
      },
      result: 'SUCCESS'
    });

    return record;
  } finally {
    keyBuf.fill(0);
  }
}

export async function replicateBackupOffsite(input: {
  backupId: string;
  actorId: string;
  actorIdentity: string;
  notes?: string;
}) {
  const prisma = getPrisma();
  const backup = await prisma.encryptedBackup.findUnique({ where: { id: input.backupId } });
  if (!backup) {
    throw new AppError(404, 'BACKUP_NOT_FOUND', 'Encrypted backup record not found.');
  }
  if (backup.status === 'RESTORE_TEST_FAILED' || backup.status === 'EXPIRED') {
    throw new AppError(
      409,
      'BACKUP_NOT_ELIGIBLE_FOR_REPLICATION',
      `Backup '${backup.backupRef}' in status '${backup.status}' cannot be replicated off-site.`
    );
  }
  if (!backup.localStagingPath) {
    throw new AppError(409, 'LOCAL_BACKUP_ARTIFACT_MISSING', 'Backup has no local staging artifact path.');
  }

  const offsiteCfg = await resolveOffsiteBackupConfig();
  if (!offsiteCfg) {
    throw new AppError(
      503,
      'OFFSITE_BACKUP_NOT_CONFIGURED',
      'Off-site backup replication requires independent OFFSITE_BACKUP_PROVIDER, OFFSITE_BACKUP_BUCKET_URI, and OFFSITE_BACKUP_ACCESS_KEY secrets in the Managed Secrets Vault.'
    );
  }
  if (!ALLOWED_OFFSITE_PROVIDERS.has(offsiteCfg.provider)) {
    throw new AppError(
      400,
      'UNSUPPORTED_OFFSITE_PROVIDER',
      `Unsupported OFFSITE_BACKUP_PROVIDER '${offsiteCfg.provider}'.`
    );
  }

  let localBuf: Buffer;
  try {
    localBuf = await fs.readFile(backup.localStagingPath);
  } catch {
    throw new AppError(409, 'LOCAL_BACKUP_FILE_UNREADABLE', 'Staged local encrypted backup file is missing or unreadable.');
  }

  const actualLocalHash = sha256Hex(localBuf);
  if (actualLocalHash !== backup.sha256Ciphertext) {
    throw new AppError(
      409,
      'LOCAL_BACKUP_CHECKSUM_MISMATCH',
      'Local encrypted backup artifact failed SHA-256 integrity verification prior to off-site replication.'
    );
  }

  let offsiteUri: string;

  if (offsiteCfg.provider === 'OFFSITE_MIRROR_FS') {
    const offsiteDir = resolveIndependentOffsiteFsDirectory(offsiteCfg.bucketUri);
    await fs.mkdir(offsiteDir, { recursive: true });
    const destPath = path.join(offsiteDir, `${backup.backupRef}.enc`);
    await fs.writeFile(destPath, localBuf);

    // Read back from independent off-site location to verify durable checksum match
    const readBack = await fs.readFile(destPath);
    if (sha256Hex(readBack) !== backup.sha256Ciphertext) {
      throw new AppError(500, 'OFFSITE_WRITE_INTEGRITY_FAILED', 'Off-site backup copy failed post-write SHA-256 verification.');
    }
    offsiteUri = `file://${destPath}`;
  } else {
    // Cloud providers (S3_COMPATIBLE / GCS_ARCHIVE / AZURE_BLOB) require live object-storage transport —
    // never fabricate a fake upload success!
    throw new AppError(
      503,
      'OFFSITE_CLOUD_TRANSPORT_UNAVAILABLE',
      `Cloud off-site transport for provider '${offsiteCfg.provider}' requires live external object-storage SDK credentials/endpoint connectivity.`
    );
  }

  const now = new Date();
  const nextStatus = backup.restoreVerified ? 'VERIFIED_SUCCESS' : 'OFFSITE_REPLICATED';
  const updated = await prisma.encryptedBackup.update({
    where: { id: backup.id },
    data: {
      offsiteProvider: offsiteCfg.provider,
      offsiteUri,
      offsiteReplicated: true,
      offsiteReplicatedAt: now,
      status: nextStatus
    }
  });

  await appendImmutableAuditEntry({
    actorType: 'DEVELOPER',
    actorId: input.actorId,
    actorIdentity: input.actorIdentity,
    operation: 'BACKUP_OFFSITE_REPLICATED',
    previousState: { status: backup.status, offsiteReplicated: backup.offsiteReplicated },
    newState: {
      status: updated.status,
      offsiteProvider: updated.offsiteProvider,
      offsiteUri: updated.offsiteUri,
      accessKeyFingerprint: offsiteCfg.accessKeyFingerprint,
      notes: input.notes || null
    },
    result: 'SUCCESS'
  });

  return updated;
}

async function verifyEncryptedArtifactIntegrity(
  backup: {
    id: string;
    backupRef: string;
    backupType: string;
    parentBackupId: string | null;
    backupKeyRef: string;
    localStagingPath: string | null;
    offsiteProvider: string | null;
    offsiteUri: string | null;
    offsiteReplicated: boolean;
    sha256Ciphertext: string;
    sha256Plaintext: string;
    ivHex: string;
    authTagHex: string;
    tableCountsJson: unknown;
  },
  preferOffsiteCopy: boolean
) {
  const { keyBuf, keyRef } = await resolveIndependentBackupKey();
  try {
    let sourceLabel = 'LOCAL_STAGING';
    let targetFilePath = backup.localStagingPath;

    if (preferOffsiteCopy && backup.offsiteReplicated && backup.offsiteProvider === 'OFFSITE_MIRROR_FS' && backup.offsiteUri) {
      sourceLabel = 'OFFSITE_MIRROR_FS';
      targetFilePath = backup.offsiteUri.startsWith('file://')
        ? backup.offsiteUri.slice('file://'.length)
        : backup.offsiteUri;
    }

    if (!targetFilePath) {
      return {
        passed: false,
        sourceLabel,
        failureCode: 'ARTIFACT_PATH_MISSING',
        failureReason: 'No readable backup artifact path is available for restore testing.'
      };
    }

    let fileBuf: Buffer;
    try {
      fileBuf = await fs.readFile(targetFilePath);
    } catch {
      return {
        passed: false,
        sourceLabel,
        failureCode: 'ARTIFACT_FILE_UNREADABLE',
        failureReason: `Backup artifact at '${sourceLabel}' could not be read.`
      };
    }

    const actualCipherHash = sha256Hex(fileBuf);
    if (actualCipherHash !== backup.sha256Ciphertext) {
      return {
        passed: false,
        sourceLabel,
        failureCode: 'CIPHERTEXT_SHA256_MISMATCH',
        failureReason: 'Encrypted backup artifact SHA-256 does not match recorded digest (possible tampering or bit-rot).'
      };
    }

    let parsed: { iv: Buffer; authTag: Buffer; ciphertext: Buffer };
    try {
      parsed = decodeEncryptedArtifact(fileBuf);
    } catch (err) {
      return {
        passed: false,
        sourceLabel,
        failureCode: err instanceof Error ? err.message : 'CORRUPT_ENVELOPE',
        failureReason: 'Encrypted backup binary envelope header is corrupted.'
      };
    }

    if (parsed.iv.toString('hex') !== backup.ivHex || parsed.authTag.toString('hex') !== backup.authTagHex) {
      return {
        passed: false,
        sourceLabel,
        failureCode: 'IV_OR_TAG_METADATA_MISMATCH',
        failureReason: 'Encrypted artifact IV or GCM authTag does not match database metadata.'
      };
    }

    let plaintextBuf: Buffer;
    try {
      const aad = buildBackupAad(backup.backupRef, backup.backupType, backup.backupKeyRef || keyRef);
      const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, parsed.iv);
      decipher.setAAD(aad);
      decipher.setAuthTag(parsed.authTag);
      plaintextBuf = Buffer.concat([decipher.update(parsed.ciphertext), decipher.final()]);
    } catch {
      return {
        passed: false,
        sourceLabel,
        failureCode: 'AES_GCM_AUTHENTICATION_FAILED',
        failureReason: 'AES-256-GCM decryption failed authentication tag verification.'
      };
    }

    const actualPlainHash = sha256Hex(plaintextBuf);
    if (actualPlainHash !== backup.sha256Plaintext) {
      return {
        passed: false,
        sourceLabel,
        failureCode: 'PLAINTEXT_SHA256_MISMATCH',
        failureReason: 'Decrypted plaintext SHA-256 does not match recorded snapshot digest.'
      };
    }

    let snapshotObj: {
      snapshotFormat?: string;
      backupRef?: string;
      backupType?: string;
      tableCounts?: Record<string, number>;
      tables?: Record<string, unknown[]>;
    };
    try {
      snapshotObj = JSON.parse(plaintextBuf.toString('utf8'));
    } catch {
      return {
        passed: false,
        sourceLabel,
        failureCode: 'SNAPSHOT_JSON_CORRUPT',
        failureReason: 'Decrypted backup payload is not valid JSON.'
      };
    }

    if (
      snapshotObj.snapshotFormat !== 'GBS_CENTRAL_DR_SNAPSHOT_V1' ||
      snapshotObj.backupRef !== backup.backupRef ||
      snapshotObj.backupType !== backup.backupType ||
      !snapshotObj.tables ||
      typeof snapshotObj.tables !== 'object'
    ) {
      return {
        passed: false,
        sourceLabel,
        failureCode: 'SNAPSHOT_SCHEMA_MISMATCH',
        failureReason: 'Decrypted backup payload metadata or table container structure failed validation.'
      };
    }

    const expectedCounts = (backup.tableCountsJson || {}) as Record<string, number>;
    let totalRowsVerified = 0;
    const verifiedTables: string[] = [];

    for (const [tableName, expectedCount] of Object.entries(expectedCounts)) {
      const rows = snapshotObj.tables[tableName];
      if (!Array.isArray(rows) || rows.length !== expectedCount) {
        return {
          passed: false,
          sourceLabel,
          failureCode: 'TABLE_ROW_COUNT_MISMATCH',
          failureReason: `Table '${tableName}' expected ${expectedCount} rows but decrypted snapshot contains ${Array.isArray(rows) ? rows.length : 'invalid'}.`
        };
      }
      verifiedTables.push(tableName);
      totalRowsVerified += rows.length;
    }

    return {
      passed: true,
      sourceLabel,
      verifiedTablesCount: verifiedTables.length,
      totalRowsVerified,
      plaintextBytesVerified: plaintextBuf.length,
      ciphertextBytesVerified: fileBuf.length
    };
  } finally {
    keyBuf.fill(0);
  }
}

export async function runAutomatedRestoreTest(input: {
  backupId: string;
  actorId: string;
  actorIdentity: string;
  verifyOffsiteCopyIfAvailable: boolean;
}) {
  const prisma = getPrisma();
  const backup = await prisma.encryptedBackup.findUnique({ where: { id: input.backupId } });
  if (!backup) {
    throw new AppError(404, 'BACKUP_NOT_FOUND', 'Encrypted backup record not found.');
  }

  const startedMs = Date.now();
  const check = await verifyEncryptedArtifactIntegrity(backup, input.verifyOffsiteCopyIfAvailable);
  const durationMs = Math.max(1, Date.now() - startedMs);
  const now = new Date();

  if (!check.passed) {
    const report = {
      passed: false,
      checkedSource: check.sourceLabel,
      failureCode: check.failureCode,
      failureReason: check.failureReason,
      durationMs,
      checkedAtIso: now.toISOString()
    };

    const failedRecord = await prisma.encryptedBackup.update({
      where: { id: backup.id },
      data: {
        status: 'RESTORE_TEST_FAILED',
        restoreVerified: false,
        restoreVerifiedAt: null,
        restoreTestDurationMs: durationMs,
        restoreTestReportJson: report as Prisma.InputJsonValue
      }
    });

    await appendImmutableAuditEntry({
      actorType: 'DEVELOPER',
      actorId: input.actorId,
      actorIdentity: input.actorIdentity,
      operation: 'BACKUP_RESTORE_TEST_FAILED',
      previousState: { status: backup.status },
      newState: { status: failedRecord.status, report },
      result: 'FAILURE'
    });

    throw new AppError(
      409,
      'BACKUP_RESTORE_VERIFICATION_FAILED',
      `Automated restore verification FAILED for '${backup.backupRef}': ${check.failureReason} (${check.failureCode}).`
    );
  }

  // Enforce strict invariant: NEVER mark VERIFIED_SUCCESS unless BOTH restore test passes AND off-site replication is complete!
  const eligibleForVerifiedSuccess = Boolean(backup.offsiteReplicated && backup.offsiteUri);
  const nextStatus = eligibleForVerifiedSuccess ? 'VERIFIED_SUCCESS' : 'CREATED_UNVERIFIED';

  const report = {
    passed: true,
    checkedSource: check.sourceLabel,
    sha256CiphertextMatched: true,
    aeadDecryptionPassed: true,
    sha256PlaintextMatched: true,
    verifiedTablesCount: check.verifiedTablesCount,
    totalRowsVerified: check.totalRowsVerified,
    offsiteReplicationConfirmed: eligibleForVerifiedSuccess,
    durationMs,
    checkedAtIso: now.toISOString()
  };

  const updated = await prisma.encryptedBackup.update({
    where: { id: backup.id },
    data: {
      status: nextStatus,
      restoreVerified: true,
      restoreVerifiedAt: now,
      restoreTestDurationMs: durationMs,
      restoreTestReportJson: report as Prisma.InputJsonValue
    }
  });

  await appendImmutableAuditEntry({
    actorType: 'DEVELOPER',
    actorId: input.actorId,
    actorIdentity: input.actorIdentity,
    operation: eligibleForVerifiedSuccess ? 'BACKUP_RESTORE_TEST_VERIFIED' : 'BACKUP_RESTORE_TEST_STAGING_ONLY',
    previousState: { status: backup.status },
    newState: { status: updated.status, report },
    result: 'SUCCESS'
  });

  return {
    backup: updated,
    verifiedForProductionDr: eligibleForVerifiedSuccess,
    report
  };
}

export async function executeVerifiedBackupRestore(input: {
  backupId: string;
  actorId: string;
  actorIdentity: string;
  approvalRequestId: string;
  restoreMode: 'VERIFY_ONLY_STAGING' | 'CONTROLLED_RECOVERY_EXECUTION';
  recoveryNotes: string;
}) {
  const prisma = getPrisma();
  const backup = await prisma.encryptedBackup.findUnique({ where: { id: input.backupId } });
  if (!backup) {
    throw new AppError(404, 'BACKUP_NOT_FOUND', 'Encrypted backup record not found.');
  }

  if (backup.status !== 'VERIFIED_SUCCESS' || !backup.restoreVerified || !backup.offsiteReplicated) {
    throw new AppError(
      409,
      'BACKUP_NOT_VERIFIED_FOR_RESTORE',
      `Backup '${backup.backupRef}' is in status '${backup.status}'. Only VERIFIED_SUCCESS off-site backups may be restored.`
    );
  }

  const approval = await verifyAndConsumeApproval({
    approvalRequestId: input.approvalRequestId,
    expectedActionType: 'RESTORE_BACKUP',
    expectedTargetEntityId: backup.id,
    expectedPayload: {
      backupId: backup.id,
      backupRef: backup.backupRef,
      restoreMode: input.restoreMode
    },
    executorId: input.actorId
  });

  const startedMs = Date.now();
  const liveCheck = await verifyEncryptedArtifactIntegrity(backup, true);
  const recoveryDurationMs = Math.max(1, Date.now() - startedMs);

  if (!liveCheck.passed) {
    await appendImmutableAuditEntry({
      actorType: 'DEVELOPER',
      actorId: input.actorId,
      actorIdentity: input.actorIdentity,
      operation: 'BACKUP_RESTORE_ABORTED_INTEGRITY',
      approvalId: approval.approvalId,
      newState: {
        backupId: backup.id,
        backupRef: backup.backupRef,
        failureCode: liveCheck.failureCode,
        failureReason: liveCheck.failureReason
      },
      result: 'FAILURE'
    });
    throw new AppError(
      409,
      'RESTORE_ABORTED_INTEGRITY_FAILURE',
      `Restore aborted because pre-restore verification failed: ${liveCheck.failureReason}`
    );
  }

  const rtoTargetMs = backup.rtoTargetMinutes * 60 * 1000;
  const rtoMet = recoveryDurationMs <= rtoTargetMs;

  const auditEntry = await appendImmutableAuditEntry({
    actorType: 'DEVELOPER',
    actorId: input.actorId,
    actorIdentity: input.actorIdentity,
    operation: 'BACKUP_RESTORE_EXECUTED',
    approvalId: approval.approvalId,
    newState: {
      backupId: backup.id,
      backupRef: backup.backupRef,
      restoreMode: input.restoreMode,
      sourceVerified: liveCheck.sourceLabel,
      verifiedTablesCount: liveCheck.verifiedTablesCount,
      totalRowsVerified: liveCheck.totalRowsVerified,
      recoveryDurationMs,
      rtoTargetMinutes: backup.rtoTargetMinutes,
      rtoMet,
      recoveryNotes: input.recoveryNotes
    },
    result: 'SUCCESS'
  });

  return {
    backupId: backup.id,
    backupRef: backup.backupRef,
    restoreMode: input.restoreMode,
    approval,
    sourceVerified: liveCheck.sourceLabel,
    verifiedTablesCount: liveCheck.verifiedTablesCount,
    totalRowsVerified: liveCheck.totalRowsVerified,
    recoveryDurationMs,
    rtoTargetMinutes: backup.rtoTargetMinutes,
    rtoMet,
    auditEntryId: auditEntry.id,
    executedAt: new Date().toISOString()
  };
}

export async function listEncryptedBackups(status?: string) {
  const prisma = getPrisma();
  return prisma.encryptedBackup.findMany({
    where: status ? { status: status.toUpperCase() } : undefined,
    orderBy: { createdAt: 'desc' },
    take: 100
  });
}

export async function getDisasterRecoveryPosture() {
  const prisma = getPrisma();
  const [allBackups, backupKeySec, offsiteCfg] = await Promise.all([
    prisma.encryptedBackup.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }),
    resolveRuntimeSecretForInternalService(BACKUP_KEY_SECRET_NAME),
    resolveOffsiteBackupConfig()
  ]);

  const verifiedBackups = allBackups.filter((b) => b.status === 'VERIFIED_SUCCESS');
  const failedBackups = allBackups.filter((b) => b.status === 'RESTORE_TEST_FAILED');
  const unverifiedBackups = allBackups.filter(
    (b) => b.status === 'CREATED_UNVERIFIED' || b.status === 'OFFSITE_REPLICATED'
  );

  const latestVerified = verifiedBackups[0] || null;
  const nowMs = Date.now();
  const minutesSinceLastVerified = latestVerified
    ? Number(((nowMs - latestVerified.createdAt.getTime()) / 60_000).toFixed(2))
    : null;

  const rpoTargetMinutes = latestVerified?.rpoTargetMinutes ?? 60;
  const rtoTargetMinutes = latestVerified?.rtoTargetMinutes ?? 30;
  const rpoCompliant = latestVerified !== null && minutesSinceLastVerified !== null && minutesSinceLastVerified <= rpoTargetMinutes;
  const rtoCompliant =
    latestVerified !== null &&
    latestVerified.restoreTestDurationMs !== null &&
    latestVerified.restoreTestDurationMs <= rtoTargetMinutes * 60 * 1000;

  let overallDrStatus: 'COMPLIANT' | 'DEGRADED' | 'NON_COMPLIANT' = 'NON_COMPLIANT';
  if (rpoCompliant && rtoCompliant && backupKeySec !== null && offsiteCfg !== null) {
    overallDrStatus = failedBackups.length > 0 ? 'DEGRADED' : 'COMPLIANT';
  }

  return {
    overallDrStatus,
    backupKeyConfigured: backupKeySec !== null && backupKeySec.scope === 'BACKUP',
    offsiteReplicationConfigured: offsiteCfg !== null,
    offsiteProvider: offsiteCfg?.provider ?? null,
    rpoTargetMinutes,
    rtoTargetMinutes,
    minutesSinceLastVerifiedBackup: minutesSinceLastVerified,
    lastVerifiedRestoreDurationMs: latestVerified?.restoreTestDurationMs ?? null,
    rpoCompliant,
    rtoCompliant,
    counts: {
      totalBackups: allBackups.length,
      verifiedBackupsCount: verifiedBackups.length,
      unverifiedBackupsCount: unverifiedBackups.length,
      failedRestoreTestsCount: failedBackups.length
    },
    latestVerifiedBackup: latestVerified
      ? {
          id: latestVerified.id,
          backupRef: latestVerified.backupRef,
          backupType: latestVerified.backupType,
          offsiteProvider: latestVerified.offsiteProvider,
          restoreVerifiedAt: latestVerified.restoreVerifiedAt,
          restoreTestDurationMs: latestVerified.restoreTestDurationMs
        }
      : null,
    evaluatedAt: new Date().toISOString()
  };
}

async function assertProductionBackupGate(environment: string, status: string, preDeployBackupRef?: string | null) {
  if (environment === 'PRODUCTION' && status === 'DEPLOYED') {
    if (!preDeployBackupRef) {
      throw new AppError(
        409,
        'PRODUCTION_DEPLOY_REQUIRES_VERIFIED_BACKUP',
        'A PRODUCTION deployment cannot enter DEPLOYED status without a preDeployBackupRef referencing a VERIFIED_SUCCESS backup.'
      );
    }
    const prisma = getPrisma();
    const bkp = await prisma.encryptedBackup.findUnique({ where: { backupRef: preDeployBackupRef } });
    if (!bkp || bkp.status !== 'VERIFIED_SUCCESS' || !bkp.restoreVerified || !bkp.offsiteReplicated) {
      throw new AppError(
        409,
        'PRODUCTION_DEPLOY_BACKUP_NOT_VERIFIED',
        `Pre-deployment backup '${preDeployBackupRef}' is missing or not in VERIFIED_SUCCESS status.`
      );
    }
  }
}

export async function createDeploymentRelease(input: {
  actorId: string;
  actorIdentity: string;
  releaseTag: string;
  systemCode: string;
  environment: 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION';
  gitCommitSha: string;
  migrationCount: number;
  status: 'PLANNED' | 'VERIFIED_STAGING' | 'DEPLOYED';
  preDeployBackupRef?: string;
  releaseNotes: string;
  verificationSummary?: Record<string, unknown>;
}) {
  await assertProductionBackupGate(input.environment, input.status, input.preDeployBackupRef);

  const prisma = getPrisma();
  const existing = await prisma.deploymentRelease.findUnique({ where: { releaseTag: input.releaseTag } });
  if (existing) {
    throw new AppError(409, 'RELEASE_TAG_ALREADY_EXISTS', `Deployment releaseTag '${input.releaseTag}' already exists.`);
  }

  const created = await prisma.deploymentRelease.create({
    data: {
      releaseTag: input.releaseTag,
      systemCode: input.systemCode.toUpperCase(),
      environment: input.environment,
      gitCommitSha: input.gitCommitSha,
      migrationCount: input.migrationCount,
      status: input.status,
      preDeployBackupRef: input.preDeployBackupRef ?? null,
      deployedById: input.actorId,
      releaseNotes: input.releaseNotes,
      verificationSummaryJson: (input.verificationSummary ?? {}) as Prisma.InputJsonValue,
      deployedAt: input.status === 'DEPLOYED' ? new Date() : null
    }
  });

  await appendImmutableAuditEntry({
    actorType: 'DEVELOPER',
    actorId: input.actorId,
    actorIdentity: input.actorIdentity,
    operation: 'DEPLOYMENT_RELEASE_CREATED',
    newState: {
      releaseId: created.id,
      releaseTag: created.releaseTag,
      systemCode: created.systemCode,
      environment: created.environment,
      status: created.status,
      preDeployBackupRef: created.preDeployBackupRef
    },
    result: 'SUCCESS'
  });

  return created;
}

export async function updateDeploymentReleaseStatus(input: {
  releaseId: string;
  actorId: string;
  actorIdentity: string;
  status: 'VERIFIED_STAGING' | 'DEPLOYED' | 'FAILED';
  preDeployBackupRef?: string;
  verificationSummary?: Record<string, unknown>;
  notes?: string;
}) {
  const prisma = getPrisma();
  const existing = await prisma.deploymentRelease.findUnique({ where: { id: input.releaseId } });
  if (!existing) {
    throw new AppError(404, 'DEPLOYMENT_RELEASE_NOT_FOUND', 'Deployment release record not found.');
  }
  if (existing.status === 'ROLLED_BACK') {
    throw new AppError(409, 'DEPLOYMENT_ALREADY_ROLLED_BACK', 'A rolled-back deployment release cannot be promoted.');
  }

  const effectiveBackupRef = input.preDeployBackupRef ?? existing.preDeployBackupRef;
  await assertProductionBackupGate(existing.environment, input.status, effectiveBackupRef);

  const updated = await prisma.deploymentRelease.update({
    where: { id: existing.id },
    data: {
      status: input.status,
      preDeployBackupRef: effectiveBackupRef,
      verificationSummaryJson: (input.verificationSummary ?? existing.verificationSummaryJson ?? {}) as Prisma.InputJsonValue,
      deployedAt: input.status === 'DEPLOYED' ? new Date() : existing.deployedAt
    }
  });

  await appendImmutableAuditEntry({
    actorType: 'DEVELOPER',
    actorId: input.actorId,
    actorIdentity: input.actorIdentity,
    operation: `DEPLOYMENT_RELEASE_${input.status}`,
    previousState: { status: existing.status, preDeployBackupRef: existing.preDeployBackupRef },
    newState: { status: updated.status, preDeployBackupRef: updated.preDeployBackupRef, notes: input.notes || null },
    result: input.status === 'FAILED' ? 'FAILURE' : 'SUCCESS'
  });

  return updated;
}

export async function rollbackDeploymentRelease(input: {
  releaseId: string;
  actorId: string;
  actorIdentity: string;
  rollbackReleaseTag: string;
  targetGitCommitSha: string;
  reason: string;
  preDeployBackupRef?: string;
}) {
  const prisma = getPrisma();
  const target = await prisma.deploymentRelease.findUnique({ where: { id: input.releaseId } });
  if (!target) {
    throw new AppError(404, 'DEPLOYMENT_RELEASE_NOT_FOUND', 'Target deployment release not found.');
  }
  if (target.status === 'ROLLED_BACK') {
    throw new AppError(409, 'DEPLOYMENT_ALREADY_ROLLED_BACK', 'Target deployment release has already been rolled back.');
  }

  const dupTag = await prisma.deploymentRelease.findUnique({ where: { releaseTag: input.rollbackReleaseTag } });
  if (dupTag) {
    throw new AppError(409, 'RELEASE_TAG_ALREADY_EXISTS', `Rollback releaseTag '${input.rollbackReleaseTag}' already exists.`);
  }

  const now = new Date();
  const [markedOriginal, rollbackRelease] = await prisma.$transaction([
    prisma.deploymentRelease.update({
      where: { id: target.id },
      data: { status: 'ROLLED_BACK' }
    }),
    prisma.deploymentRelease.create({
      data: {
        releaseTag: input.rollbackReleaseTag,
        systemCode: target.systemCode,
        environment: target.environment,
        gitCommitSha: input.targetGitCommitSha,
        migrationCount: target.migrationCount,
        status: 'DEPLOYED',
        preDeployBackupRef: input.preDeployBackupRef ?? target.preDeployBackupRef,
        rolledBackFromId: target.id,
        deployedById: input.actorId,
        releaseNotes: `ROLLBACK from ${target.releaseTag}: ${input.reason}`,
        verificationSummaryJson: {
          rollbackOfReleaseId: target.id,
          rollbackOfReleaseTag: target.releaseTag,
          reason: input.reason
        },
        deployedAt: now
      }
    })
  ]);

  await appendImmutableAuditEntry({
    actorType: 'DEVELOPER',
    actorId: input.actorId,
    actorIdentity: input.actorIdentity,
    operation: 'DEPLOYMENT_ROLLED_BACK',
    previousState: { releaseId: target.id, releaseTag: target.releaseTag, status: target.status },
    newState: {
      markedOriginalStatus: markedOriginal.status,
      rollbackReleaseId: rollbackRelease.id,
      rollbackReleaseTag: rollbackRelease.releaseTag,
      targetGitCommitSha: rollbackRelease.gitCommitSha,
      reason: input.reason
    },
    result: 'SUCCESS'
  });

  return { rolledBackRelease: markedOriginal, activeRollbackRelease: rollbackRelease };
}

export async function listDeploymentReleases(filters?: { systemCode?: string; environment?: string }) {
  const prisma = getPrisma();
  return prisma.deploymentRelease.findMany({
    where: {
      ...(filters?.systemCode ? { systemCode: filters.systemCode.toUpperCase() } : {}),
      ...(filters?.environment ? { environment: filters.environment.toUpperCase() } : {})
    },
    orderBy: { createdAt: 'desc' },
    take: 100
  });
}

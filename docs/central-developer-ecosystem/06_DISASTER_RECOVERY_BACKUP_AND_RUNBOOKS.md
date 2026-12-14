# 06 — Disaster Recovery, Encrypted Backups & Operational Runbooks

## 1. Encrypted Backup & Key Separation Architecture
- **Independent Backup Encryption Key (`BACKUP_ENCRYPTION_KEY_HEX`):** Stored in the Managed Secrets Vault under the protected `BACKUP` scope (requiring dual approval to rotate or revoke). `backupDr.service.ts` compares it via `crypto.timingSafeEqual` against `SECRETS_MASTER_KEK_HEX` and strictly rejects (`400 BACKUP_KEY_MUST_BE_INDEPENDENT`) any attempt to reuse the primary vault master key.
- **Cipher & Envelope:** Real live snapshots across 21 operational/governance tables (`FULL` or parent-chained `INCREMENTAL`) are encrypted with `AES-256-GCM` + authenticated associated data (`gbs-central-backup:v1:<backupRef>:<backupType>:<keyRef>`) and written in binary `GBSBK1` envelope format (`6B magic | 12B IV | 16B authTag | ciphertext`). Raw key buffers are zeroized immediately in `finally`.
- **Mandatory Off-Site Replication + Automated Restore-Test Gate:**
  - Every backup starts strictly as `CREATED_UNVERIFIED`.
  - Off-site replication requires independent Vault secrets (`OFFSITE_BACKUP_PROVIDER`, `OFFSITE_BACKUP_BUCKET_URI`, `OFFSITE_BACKUP_ACCESS_KEY`) targeting storage strictly separate from local staging (`400 OFFSITE_LOCATION_NOT_INDEPENDENT` if colliding).
  - Automated restore testing (`POST /api/v1/backups/:id/restore-test`) decrypts the off-site copy, validates ciphertext SHA-256, GCM authentication tag, plaintext SHA-256, JSON schema, and every table's row count. Any 1-byte corruption immediately marks `RESTORE_TEST_FAILED` (`409`).
  - PostgreSQL CHECK constraint `encrypted_backups_verified_gate_chk` permanently prevents ANY row from entering `VERIFIED_SUCCESS` unless BOTH `restoreVerified = true` AND `offsiteReplicated = true`.

## 2. RPO & RTO Targets
- **Default RPO Target:** `60 minutes` (configurable `5..1440` minutes per backup policy).
- **Default RTO Target:** `30 minutes` (measured live against automated restore duration).
- **Honest Compliance Posture (`GET /api/v1/backups/dr-posture`):** Never fabricates green compliance; reports `NON_COMPLIANT` when zero verified off-site backups exist or RPO/RTO is breached, `DEGRADED` when verified backups exist alongside failed restore tests, and `COMPLIANT` only when all gates pass.

## 3. Runbook: Dual-Approved Disaster Recovery Restore (`RESTORE_BACKUP`)
1. Identify the latest `VERIFIED_SUCCESS` backup via `GET /api/v1/backups?status=VERIFIED_SUCCESS`.
2. Developer 1 (`SYSTEM_ADMIN` or `DEVELOPER_OWNER`) creates a dual-approval request: `POST /api/v1/governance/approvals` with `actionType: "RESTORE_BACKUP"`, `targetEntityId: <backupId>`, and `payload: { backupId, backupRef, restoreMode }`.
3. A **distinct** Developer 2 approves (`POST /api/v1/governance/approvals/:id/decide`, enforced by PostgreSQL `CHECK ("approverId" IS NULL OR "approverId" <> "requesterId")`).
4. Execute `POST /api/v1/backups/:backupId/restore` with `approvalRequestId` + fresh reauthentication + CSRF token. Pre-restore live AEAD verification runs immediately before execution and writes an immutable entry to `immutable_audit_logs`.

## 4. Runbook: Controlled Production Deployment & Rollback
1. Create a verified pre-deploy backup (`VERIFIED_SUCCESS`) BEFORE promoting any `PRODUCTION` release.
2. Create release (`POST /api/v1/deployments`) in `PLANNED` → verify in `STAGING` (`VERIFIED_STAGING`) → promote to `PRODUCTION` `DEPLOYED` referencing `preDeployBackupRef` (`409 PRODUCTION_DEPLOY_REQUIRES_VERIFIED_BACKUP` enforced if missing or unverified).
3. If smoke checks fail post-deploy, invoke `POST /api/v1/deployments/:releaseId/rollback` with `rollbackReleaseTag`, `targetGitCommitSha`, and `reason`. Original release transitions atomically to `ROLLED_BACK` and a linked rollback release is recorded in `immutable_audit_logs`.

## 5. Runbook: SOC Emergency Lockdown
1. If severe active intrusion is detected, request dual approval for `EMERGENCY_LOCKDOWN` (`scope: CONTROL_PLANE | SYSTEM | TENANT`).
2. Once active, Layer A's global middleware (`app.ts`) blocks all operational mutations (`503 EMERGENCY_LOCKDOWN_ACTIVE`) while keeping `/api/v1/identity`, `/api/v1/auth`, `/api/v1/governance`, and `/api/v1/soc` reachable so authorized responders can investigate, revoke compromised sessions, and lift the lockdown cleanly.

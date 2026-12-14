# GBS CENTRAL DEVELOPER ECOSYSTEM — Phase 2: Database Schema, ERD & Phased Migration/Rollback Plan

**Target Database:** Independent PostgreSQL 16+ database (`gbs_central_control_plane`), managed exclusively by Prisma migrations inside `central-developer-ecosystem/backend/prisma/`.  
**Zero Impact on Layer B:** Existing `gbs_production` tables in `backend/prisma/schema.prisma` are completely untouched during Phases 2–17.

---

## 1. Entity-Relationship Diagram (Mermaid ERD)

```mermaid
erDiagram
    DEVELOPER_USER ||--o{ DEVELOPER_SESSION : holds
    DEVELOPER_USER ||--o{ DEVELOPER_PASSKEY : registers
    DEVELOPER_USER ||--o{ DEVELOPER_MFA_METHOD : configures
    DEVELOPER_USER ||--o{ CAMERA_QUALITY_ATTESTATION : verifies
    DEVELOPER_USER ||--o{ OAUTH_CONNECTION : links
    DEVELOPER_USER ||--o{ APPROVAL_REQUEST : requests
    DEVELOPER_USER ||--o{ COMMAND_EXECUTION : issues

    REGISTERED_SYSTEM ||--o{ SYSTEM_CREDENTIAL : authenticates_with
    REGISTERED_SYSTEM ||--o{ GLOBAL_TENANT : hosts
    REGISTERED_SYSTEM ||--o{ PRICING_PLAN : defines
    REGISTERED_SYSTEM ||--o{ SYSTEM_HEALTH_CHECK : reports

    GLOBAL_TENANT ||--o{ TENANT_ONBOARDING_APPLICATION : submits
    GLOBAL_TENANT ||--o{ TENANT_LOCATION : registers
    GLOBAL_TENANT ||--o{ TENANT_SUBSCRIPTION : subscribes
    GLOBAL_TENANT ||--o{ TENANT_LICENSE : holds
    GLOBAL_TENANT ||--o{ TENANT_BRANDING_SUBMISSION : submits
    GLOBAL_TENANT ||--o{ COMMAND_EXECUTION : receives
    GLOBAL_TENANT ||--o{ SECURITY_INCIDENT : generates
    GLOBAL_TENANT ||--o{ POLICY_DELIVERY : acknowledges

    PRICING_PLAN ||--o{ PRICING_VERSION : versions
    PRICING_VERSION ||--o{ TENANT_SUBSCRIPTION : governs
    TENANT_SUBSCRIPTION ||--o{ BILLING_INVOICE : generates
    BILLING_INVOICE ||--o{ PAYMENT_VERIFICATION : settles

    POLICY_DOCUMENT ||--o{ POLICY_DELIVERY : dispatches
    CONFERENCE_ROOM ||--o{ CONFERENCE_PARTICIPANT : admits
```

---

## 2. Core Database Tables by Domain (PostgreSQL + Prisma)

### Group A — Developer Identity, Passkeys, MFA & Sessions (Phases 3–4)
1. **`developer_users`**: `id (UUID PK)`, `email (UNIQUE)`, `fullName`, `role (ENUM: DEVELOPER_OWNER | SECURITY_ADMIN | SYSTEM_ADMIN | BILLING_ADMIN | AUDITOR)`, `passwordHash (Argon2id)`, `status (ACTIVE | LOCKED | SUSPENDED | REVOKED)`, `googleSub (UNIQUE nullable)`, `allowedGoogleEmail (nullable)`, `mfaRequired (BOOL default true)`, `passkeyRequired (BOOL default true)`, `lastLoginAt`, `createdAt`, `updatedAt`.
2. **`developer_passkeys`**: `id (UUID PK)`, `developerId (FK)`, `credentialId (UNIQUE)`, `publicKey (BYTEA)`, `counter (BIGINT)`, `transports (TEXT[])`, `aaguid`, `deviceLabel`, `backedUp (BOOL)`, `revokedAt`, `createdAt`.
3. **`developer_mfa_methods`**: `id (UUID PK)`, `developerId (FK)`, `type (TOTP | RECOVERY_CODES)`, `encryptedSecret (AES-256-GCM)`, `verifiedAt`, `lastUsedAt`, `revokedAt`.
4. **`camera_quality_attestations`**: `id (UUID PK)`, `developerId (FK)`, `challengeNonce (UNIQUE)`, `focusScore`, `lightingScore`, `clarityScore`, `framingScore`, `obstructionDetected (BOOL)`, `verdict (ACCEPTED | REJECTED)`, `livenessProvider`, `consentRecordedAt`, `expiresAt`, `createdAt`. *(Stores ONLY quality scores & verdict — NEVER stores raw facial images or biometric templates!)*
5. **`developer_sessions`**: `id (UUID PK)`, `developerId (FK)`, `refreshTokenHash (SHA-256 UNIQUE)`, `tokenFamilyId (UUID)`, `deviceFingerprintHash`, `ipAddress`, `userAgent`, `riskScore`, `cameraVerifiedAt`, `passkeyVerifiedAt`, `mfaVerifiedAt`, `lastReauthAt`, `expiresAt`, `revokedAt`, `revokedReason`, `createdAt`.
6. **`developer_oauth_connections`**: `id (UUID PK)`, `developerId (FK)`, `provider (GOOGLE_OIDC | GMAIL_API)`, `providerAccountEmail`, `scopes (TEXT[])`, `encryptedAccessToken`, `encryptedRefreshToken`, `tokenExpiresAt`, `revokedAt`, `createdAt`.

### Group B — Dual-Approval Governance & Secrets Vault (Phase 5)
7. **`approval_requests`**: `id (UUID PK)`, `actionType`, `targetSystemId`, `targetTenantId`, `payloadHash (SHA-256)`, `requesterId (FK)`, `approverId (FK nullable)`, `status (PENDING | APPROVED | REJECTED | EXPIRED | EXECUTED)`, `justification`, `expiresAt`, `decidedAt`, `createdAt`. *(DB constraint: `requesterId <> approverId` for dual-approval actions!)*
8. **`managed_secrets`**: `id (UUID PK)`, `secretKey (UNIQUE)`, `scope (GLOBAL | SYSTEM | PAYMENT | BACKUP | MAPS | COMMS)`, `version (INT)`, `encryptedValue (AES-256-GCM)`, `iv`, `authTag`, `rotatedById`, `rotatedAt`, `expiresAt`, `revokedAt`.

### Group C — System Registry & Global Tenant Directory (Phases 6–7)
9. **`registered_systems`**: `id (UUID PK)`, `systemCode (UNIQUE — e.g. GBS_SCHOOL, GBS_HOSPITAL, GBS_EXAM, GBS_LOAN, GBS_NETWORK_SECURITY, GBS_REAL_ESTATE, GBS_POLICE)`, `displayName`, `apiBaseUrl`, `apiVersion`, `adapterPublicKeyPem`, `verificationStatus (PENDING_VERIFICATION | VERIFIED | SUSPENDED | REVOKED)`, `supportedCommands (TEXT[])`, `healthEndpoint`, `approvedById`, `approvedAt`, `createdAt`.
10. **`system_credentials`**: `id (UUID PK)`, `systemId (FK)`, `keyId (UNIQUE)`, `secretHash (Argon2id/SHA-256)`, `scopes (TEXT[])`, `status (ACTIVE | ROTATING | REVOKED)`, `expiresAt`, `lastUsedAt`, `createdAt`.
11. **`global_tenants`**: `id (UUID PK)`, `tenantUid (UNIQUE)`, `systemId (FK)`, `externalTenantId`, `officialName`, `tenantCode`, `countryCode`, `region`, `currencyCode`, `languageCode`, `lifecycleStatus (PENDING_APPROVAL | APPROVED_AWAITING_PAYMENT | ACTIVE | LOCKED | SUSPENDED | EXPIRED | DELETION_PENDING | ARCHIVED)`, `adminName`, `adminEmail`, `adminPhone`, `activeUserCount`, `createdAt`, `updatedAt`. *(Unique index `(systemId, externalTenantId)` + composite index `(systemId, lifecycleStatus)`.)*
12. **`tenant_onboarding_applications`**: `id (UUID PK)`, `tenantId (FK)`, `systemId (FK)`, `submittedOrgPayload (JSONB)`, `documentRefs (JSONB)`, `locationConsentGranted (BOOL)`, `status (PENDING_APPROVAL | CORRECTIONS_REQUESTED | APPROVED | REJECTED)`, `reviewerId`, `reviewNotes`, `decidedAt`, `createdAt`.
13. **`tenant_locations`**: `id (UUID PK)`, `tenantId (FK)`, `registeredAddress`, `city`, `region`, `countryCode`, `latitude (DECIMAL)`, `longitude (DECIMAL)`, `source (EXPLICIT_GEOLOCATION | MANUAL_ADDRESS | GOOGLE_PLACES_VERIFIED)`, `verifiedById`, `verifiedAt`, `updatedAt`.

### Group D — Signed Command Orchestration Engine (Phase 8)
14. **`command_executions`**: `id (UUID PK)`, `commandId (UNIQUE)`, `idempotencyKey (UNIQUE)`, `nonce (UNIQUE)`, `developerId (FK)`, `systemId (FK)`, `tenantId (FK nullable)`, `operation (ENUM of 14 lifecycle ops)`, `permissionScope`, `payloadJson (JSONB)`, `payloadSha256`, `signatureEd25519`, `approvalRequestId (FK nullable)`, `issuedAt`, `expiresAt`, `previousState`, `newState`, `executionResult (DISPATCHED | SUCCEEDED | REJECTED | FAILED | EXPIRED)`, `remoteStatusCode`, `remoteReceiptJson (JSONB)`, `errorDetails`, `completedAt`.

### Group E — Security Operations Centre (Phase 9)
15. **`security_incidents`**: `id (UUID PK)`, `incidentCode (UNIQUE)`, `systemId (FK nullable)`, `tenantId (FK nullable)`, `protectedAccountRef`, `eventType (FAILED_LOGIN_2X | PASSWORD_SPRAY | CREDENTIAL_STUFFING | IMPOSSIBLE_TRAVEL | PRIVILEGE_ESCALATION | CROSS_TENANT_ATTEMPT | PAYMENT_TAMPERING | LICENSE_TAMPERING | COMMAND_FORGERY | API_ANOMALY | SESSION_HIJACK)`, `severity (LOW | MEDIUM | HIGH | CRITICAL)`, `riskScore (0..100)`, `ipAddress`, `deviceSummary`, `approxNetworkLocation`, `detectionReason`, `securityAction`, `investigationStatus (OPEN | INVESTIGATING | CONTAINED | RESOLVED | FALSE_POSITIVE)`, `resolutionNotes`, `resolvedById`, `occurredAt`, `updatedAt`.
16. **`security_risk_rules`**: `id (UUID PK)`, `ruleCode (UNIQUE)`, `thresholdCount`, `windowSeconds`, `riskPoints`, `automatedAction (ALERT_ONLY | CHALLENGE_MFA | LOCK_SESSION | BLOCK_IP_TEMP)`, `enabled (BOOL)`, `updatedById`, `updatedAt`.

### Group F — Global Pricing, Payment Verification, Subscriptions & Licensing (Phases 10–11)
17. **`pricing_plans` & `pricing_versions`**: Multi-product configurable models (`PER_STUDENT`, `PER_PATIENT`, `PER_FACILITY`, `PER_EMPLOYEE`, `PER_MEMBER`, `PER_TRANSACTION`, `PER_INSTITUTION`, `FIXED_MONTHLY`, `ANNUAL`, `USAGE_BASED`, `HYBRID`, `ENTERPRISE_CUSTOM`), seeded with School baseline (`JHS: GH₵5`, `SHS: GH₵10`, `University: GH₵20`), with `versionNumber`, `effectiveFrom`, `effectiveTo`, `approvedById`, `taxRatePct`, `discountRulesJson`.
18. **`tenant_subscriptions`**: `id (UUID PK)`, `tenantId (FK)`, `pricingVersionId (FK — immutable reference so price edits never silently alter active contracts!)`, `billingCycle (MONTHLY | ANNUAL | CUSTOM)`, `currencyCode`, `unitCount`, `agreedUnitPrice`, `status (PENDING_PAYMENT | ACTIVE | GRACE_PERIOD | PAST_DUE | SUSPENDED | EXPIRED | CANCELLED)`, `currentPeriodStart`, `currentPeriodEnd`, `graceEndsAt`.
19. **`billing_invoices` & `payment_verifications`**: Immutable original currency/amount/historical FX rate on invoices; `payment_verifications` records `provider`, `merchantAccount`, `webhookSignatureValid (BOOL)`, `transactionRef (UNIQUE)`, `idempotencyKey (UNIQUE)`, `verifiedAmount`, `verifiedCurrency`, `settlementStage (INITIATED | PROVIDER_CONFIRMED | INVOICE_SETTLED | SUBSCRIPTION_ACTIVATED | REJECTED)`.
20. **`tenant_licenses` & `tenant_branding_submissions`**: Ed25519-signed license payloads (`licenseUid`, `systemCode`, `tenantUid`, `officialOrgName`, `approvedLogoUrl`, `countryCode`, `issuedAt`, `expiresAt`, `licenseType`, `permittedFeatures`, `subscriptionRef`, `status`, `signatureEd25519`); branding submissions with anti-impersonation check & GBS attribution lock.

### Group G — Currency, Multilingual, Conferences, Policies, Audit, Health & Backups (Phases 12–17)
21. **`exchange_rate_snapshots`**: `baseCurrency`, `quoteCurrency`, `rate (DECIMAL 18,8)`, `providerSource`, `retrievedAt`, `validUntil`.
22. **`language_packs` & `translation_entries`**: Tenant locale settings, regional date/number/currency formats, `isProtectedLegalOrFinancial (BOOL)` blocking unverified auto-translation.
23. **`conference_rooms` & `conference_participants`**: Authenticated WebRTC/SFU meetings, short-lived signed join tokens, `recordingEnabled (BOOL default false)` + legal consent flag, host controls & call quality logs.
24. **`policy_documents` & `policy_deliveries`**: Policy ID, version, category, issuing developer, target scope (`TENANT | TENANT_SET | SYSTEM | SYSTEM_SET | ALL`), effective/review dates, delivery channel (`IN_APP | GMAIL_OAUTH`), and per-tenant acknowledgement timestamp.
25. **`immutable_audit_logs` (APPEND-ONLY + HASH-CHAINED)**: `seq (BIGSERIAL UNIQUE)`, `id (UUID PK)`, `actorType`, `actorId`, `systemId`, `tenantId`, `operation`, `previousStateJson`, `newStateJson`, `commandId`, `approvalId`, `result`, `securityContextJson`, `prevHash (CHAR 64)`, `entryHash (CHAR 64 = SHA256(seq|prevHash|payload))`, `createdAt`. **PostgreSQL trigger `BEFORE UPDATE OR DELETE` raises `EXCEPTION 'IMMUTABLE_AUDIT_LOG_VIOLATION'`!**
26. **`system_health_checks` & `encrypted_backups`**: Real probe records (`apiStatus`, `dbStatus`, `responseTimeMs`, `errorRatePct`, `cpuPct`, `memoryPct`, `storagePct`, `queueDepth`, `sslExpiresAt`, `deploymentVersion`, `checkedAt`) and AES-256-GCM encrypted backup metadata (`backupType FULL|INCREMENTAL`, `sha256Ciphertext`, `offsiteUri`, `restoreVerified (BOOL)`, `restoreVerifiedAt`, `rpoMinutes`, `rtoMinutes`).

---

## 3. PostgreSQL Row-Level Security (RLS) & Isolation Strategy

1. **Tenant-Scoped Tables:** Enable PostgreSQL `ROW LEVEL SECURITY` on `global_tenants`, `tenant_locations`, `tenant_subscriptions`, `billing_invoices`, `tenant_licenses`, `policy_deliveries`, and `security_incidents` with session GUC `app.current_actor_role` and `app.current_tenant_scope` so application bugs cannot leak cross-tenant rows.
2. **Audit Immutability Trigger:** Database-level trigger blocks any `UPDATE` or `DELETE` on `immutable_audit_logs`, even by standard application DB roles.
3. **Separate DB Role Separation:** Runtime API connects via least-privilege `gbs_central_app` role (`SELECT/INSERT/UPDATE` only on non-audit tables, `SELECT/INSERT` ONLY on `immutable_audit_logs`); schema migrations run strictly under dedicated `gbs_central_migrator` role during CI/CD.

---

## 4. Phase-by-Phase Migration & Reversible Rollback Plan

| Phase | Database / Infrastructure Change | Verification Gate Before Advancing | Exact Rollback Procedure |
|---|---|---|---|
| **Phase 3** | Init `central-developer-ecosystem/backend/prisma` + migration `001_identity_sessions` (`developer_users`, `developer_sessions`). | Argon2id login + token rotation + revocation tests pass. | Drop isolated `gbs_central_control_plane` schema or revert migration `001` (zero impact on Layer B). |
| **Phase 4** | Migration `002_camera_webauthn_mfa_oauth` (`developer_passkeys`, `developer_mfa_methods`, `camera_quality_attestations`, `developer_oauth_connections`). | Camera quality reject/accept + WebAuthn + TOTP + Google OIDC tests pass. | `prisma migrate resolve --rolled-back 002` + drop 4 additive tables. |
| **Phase 5** | Migration `003_permissions_approvals_secrets` (`approval_requests`, `managed_secrets`). | 5-role RBAC + dual-approval self-approval block + AES-GCM secret rotation tests pass. | Drop 2 additive tables; rotate ephemeral dev keys. |
| **Phase 6** | Migration `004_system_registry` (`registered_systems`, `system_credentials`) + `@gbs/central-control-sdk`. | Unverified product blocked; verified product handshake passes. | Drop 2 additive tables; Layer B unaffected. |
| **Phase 7** | Migration `005_global_tenants_onboarding` (`global_tenants`, `tenant_onboarding_applications`). | Universal onboarding `PENDING_APPROVAL` gate & cross-tenant isolation pass. | Drop 2 additive tables. |
| **Phase 8** | Migration `006_signed_commands` (`command_executions`). | Signed Ed25519 command execution, tampered/expired/replayed/wrong-tenant rejection pass. | Drop `command_executions`; disable outbound dispatch feature flag. |
| **Phase 9** | Migration `007_soc_incidents` (`security_incidents`, `security_risk_rules`). | 2-attempt early security alert + risk scoring + zero stealth capture audit pass. | Drop 2 additive tables. |
| **Phase 10** | Migration `008_pricing_payments_subscriptions` (`pricing_plans`, `pricing_versions`, `tenant_subscriptions`, `billing_invoices`, `payment_verifications`). | JHS 5 / SHS 10 / Uni 20 + multi-product pricing + webhook verification & fake-payment rejection pass. | Drop 5 additive tables; Layer B billing unaffected. |
| **Phase 11** | Migration `009_licensing_branding` (`tenant_licenses`, `tenant_branding_submissions`). | Signed license verification + revocation + branding anti-impersonation pass. | Drop 2 additive tables. |
| **Phase 12–13** | Migration `010_currency_i18n_locations` (`exchange_rate_snapshots`, `language_packs`, `translation_entries`, `tenant_locations`). | Historical FX immutability + legal translation lock + Maps proxy & manual address fallback pass. | Drop 4 additive tables. |
| **Phase 14–15** | Migration `011_comms_policies` (`conference_rooms`, `conference_participants`, `policy_documents`, `policy_deliveries`). | Authenticated room token + recording-off-by-default + Gmail OAuth token encryption & revoke pass. | Drop 4 additive tables. |
| **Phase 16–17** | Migration `012_immutable_audit_health_backups` (`immutable_audit_logs` + immutability trigger, `system_health_checks`, `encrypted_backups`). | Hash-chain verification + DB trigger blocks `DELETE`/`UPDATE` + encrypted backup restore test pass. | Drop trigger & 3 tables (pre-production only; immutable once live). |
| **Phase 18** | Additive signed adapter endpoint `/api/v1/central-adapter/*` in Layer B `GBS_SCHOOL` (feature-flagged via `CENTRAL_CONTROL_PLANE_ENABLED`). | Signed command handshake between Layer A and Layer B passes; Layer B continues operating if Layer A is offline. | Set `CENTRAL_CONTROL_PLANE_ENABLED=false` in Layer B env — instant zero-downtime disconnect with 100% preserved school operations. |
| **Phase 19–20** | Full security/load QA + Staging soak + Production deployment (`render.central.yaml`). | All acceptance criteria pass with 0 unresolved critical vulnerabilities. | Render instant rollback to prior container image + verified pre-deploy encrypted DB snapshot restore. |

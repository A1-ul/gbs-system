# GBS CENTRAL DEVELOPER ECOSYSTEM — Phase 2: Complete Architecture & Integration Inventory

**Project Owner:** GBS COMPANY OF MANAGEMENT SYSTEM  
**Project Name:** GBS CENTRAL DEVELOPER ECOSYSTEM (Layer A — Global Developer Control Plane)  
**Target Workspace Root:** `central-developer-ecosystem/` *(completely self-contained, zero overwrite of Layer B `backend/` & `frontend/`, portable as standalone repository `GBS-CENTRAL-DEVELOPER-ECOSYSTEM`)*  
**Engineering Standard:** Security-First, Production-First, API-First, Modular, Multi-Product, Auditable  
**Phase Status:** Phase 2 Architecture & Design Blueprint *(zero implementation code or DB edits executed)*

---

## 1. Two-Layer Separation Architecture

The platform strictly separates **Central Governance (Layer A)** from **Operational Systems (Layer B)** so the Central Control Plane never becomes an unrestricted super-admin over confidential institutional records (student grades, patient health records, loan dossiers, police case files).

```mermaid
flowchart TB
    subgraph DEV["Authorised Developer Clients"]
        DUI["GBS Central Developer UI (React + TypeScript + Tailwind)\nPasskey / WebAuthn + Consented Camera Quality + TOTP MFA + Google OIDC"]
    end

    subgraph LAYERA["LAYER A: GBS CENTRAL CONTROL PLANE (Independent Service & DB)"]
        GW["Zero-Trust API Gateway\nHTTPS + Helmet CSP + Rate Limits + CSRF + Short-Lived Session Guard"]
        IAM["1. Developer IAM & Auth\nArgon2id + WebAuthn Passkeys + TOTP + Google OIDC + Device Trust"]
        CAM["2. Consented Camera Quality Gate\nFocus/Lighting/Clarity/Framing Grading (Ephemeral, Zero Repo Storage)"]
        RBAC["3. RBAC, Dual-Approval & Secrets Vault\n5 Roles + Envelope AES-256-GCM Secrets + Rotation"]
        REG["4. System Registry & Integration SDK\nProduct Onboarding + Scoped Service Credentials + Verification Gate"]
        TEN["5. Global Tenant Registry & Onboarding\nUniversal Gateway + Approvals + Verified Maps Locations"]
        CMD["6. Signed Command Orchestration Engine\nEd25519 Signed + Nonce + TTL + Idempotency + Replay Guard"]
        SOC["7. Security Operations Centre (SOC)\n2-Attempt Early Alert + Risk Scoring + Privacy-Safe Evidence"]
        FIN["8. Global Pricing, Payments & Subscriptions\nVersioned Multi-Product Rates + Server-Side Webhook Verification"]
        LIC["9. Cryptographic Licensing & Tenant Branding\nSigned License Certs + Approval + Anti-Impersonation"]
        GLB["10. Currency, Multilingual & Google Maps\nProvenance FX Rates + Locked Legal Translations + Backend Maps Proxy"]
        COM["11. WebRTC Conferencing, Policies & Gmail OAuth\nSFU/STUN/TURN Rooms + Versioned Policies + Encrypted Gmail OAuth"]
        OBS["12. Append-Only Audit, Health & Encrypted DR\nHash-Chained Audit Ledger + Real Probes + AES-256-GCM Verified Backups"]
        DB_A[("Central Control Plane PostgreSQL\nIsolated DB + RLS + Append-Only Audit")]
        REDIS[("Redis / Durable Queue\nNonce Replay Cache + Rate Limits + Async Jobs")]
    end

    subgraph LAYERB["LAYER B: INDEPENDENT GBS OPERATIONAL SYSTEMS (Verified Signed Adapters)"]
        SCH["GBS School Management System\n(Live: gbs-system.onrender.com)\nSigned Adapter Endpoint"]
        HOSP["GBS Hospital System\n(Future / Adapter Contract)"]
        EXAM["GBS Examination System\n(Embedded / Extractable Adapter)"]
        LOAN["GBS Loan Management System\n(Embedded / Extractable Adapter)"]
        NET["GBS Network Security System\n(Future / Adapter Contract)"]
        EST["GBS Real Estate System\n(Future / Adapter Contract)"]
        FUT["Future GBS Products\n(Onboarded via Integration SDK)"]
    end

    DUI -->|HTTPS + HttpOnly Cookie + CSRF| GW
    GW --> IAM & CAM & RBAC & REG & TEN & CMD & SOC & FIN & LIC & GLB & COM & OBS
    IAM & RBAC & REG & TEN & CMD & SOC & FIN & LIC & GLB & COM & OBS --> DB_A
    CMD & SOC & OBS --> REDIS
    CMD -->|Ed25519 Signed Scoped Command + mTLS/API Key| SCH & HOSP & EXAM & LOAN & NET & EST & FUT
    SCH & HOSP & EXAM & LOAN & NET & EST & FUT -->|Signed Telemetry, Security Events & Health Reports| SOC & OBS
```

### Architectural Invariants
1. **No Direct Cross-Layer DB Access:** Layer A NEVER connects directly to a Layer B tenant database (`gbs_production`). Every lifecycle command (`LOCK`, `UNLOCK`, `SUSPEND`, `REACTIVATE`, `RENEW`, `CHANGE_LICENSE`, `REVOKE_LICENSE`, `APPROVE`, `REJECT`, `REQUEST_CORRECTIONS`, `REQUEST_MAINTENANCE`, `REVOKE_SESSION`, `REVOKE_INTEGRATION_CREDENTIAL`, `INITIATE_CONTROLLED_DELETION`) travels exclusively as a signed, scoped, expiring JSON command verified independently by the receiving Layer B adapter.
2. **Graceful Degradation (Resilience):** If Layer A is temporarily unreachable:
   - New tenant activations and unapproved signups are **blocked** (fail-closed).
   - Existing approved Layer B tenants **continue operating** against their locally cached signed license & valid local entitlements (never locking out paying schools or hospitals due to a control-plane blip).
3. **Zero Fabricated Operations:** Every dashboard button maps 1:1 to a real, persisted backend transaction returning `{ commandId, systemId, tenantId, operation, previousState, newState, executionResult, timestamp, approvalReference, errorDetails? }`.

---

## 2. Independent Directory Structure (`central-developer-ecosystem/`)

Designed to operate cleanly inside `d:\version1\GBS_SYSTEM\central-developer-ecosystem\` today AND be split into standalone Git repo `GBS-CENTRAL-DEVELOPER-ECOSYSTEM` with `git subtree split` at any time:

```text
central-developer-ecosystem/
├── backend/                     # Node.js + TypeScript + Express (strict modular architecture)
│   ├── prisma/                  # Independent Central Control Plane PostgreSQL schema & migrations
│   ├── src/
│   │   ├── config/              # Typed env validator (fails fast on missing required prod secrets)
│   │   ├── core/                # Crypto (Argon2id, Ed25519, AES-256-GCM), Prisma, Redis/Queue, Audit
│   │   ├── middleware/          # Auth session, RBAC 5-roles, Re-auth guard, CSRF, Rate limits, Zod
│   │   └── modules/             # 18 cleanly bounded domain modules matching Phases 3–17:
│   │       ├── identity/        # Developer accounts, Argon2id, sessions, refresh rotation, recovery
│   │       ├── camera-verify/   # Explicit consented camera frame quality engine (ephemeral)
│   │       ├── webauthn-mfa/    # WebAuthn passkeys, hardware keys, TOTP MFA, Google OIDC
│   │       ├── permissions/     # 5 least-privilege roles, dual-approval workflow, secrets vault
│   │       ├── system-registry/ # GBS product onboarding, service credentials, verification gate
│   │       ├── tenants/         # Global tenant directory, universal onboarding, approvals
│   │       ├── commands/        # Ed25519 signed command orchestration, nonce & replay guard
│   │       ├── soc/             # Intrusion detection (2-attempt alert), risk scoring, lockdown
│   │       ├── pricing/         # Multi-product versioned pricing (JHS 5 / SHS 10 / Uni 20 + others)
│   │       ├── payments/        # Server-side Paystack/Hubtel/MoMo/Bank/Intl webhook verification
│   │       ├── licensing/       # Signed cryptographic licenses + tenant branding approvals
│   │       ├── currency-i18n/   # Provenance FX rates + language packs + locked legal phrasing
│   │       ├── locations/       # Backend-proxied Google Maps Platform + verified tenant pins
│   │       ├── communications/  # Authenticated WebRTC/SFU conferences + STUN/TURN tokens
│   │       ├── policies-gmail/  # Versioned policy broadcasts + encrypted Gmail OAuth integration
│   │       ├── audit/           # Strictly append-only SHA-256 hash-chained audit & exports
│   │       ├── monitoring/      # Real API/DB/CPU/RAM/SSL/Queue/Deployment health probes
│   │       └── backups-dr/      # AES-256-GCM encrypted off-site backups + automated restore verification
│   └── tests/                   # Unit, integration, security, replay, tenant-isolation & load suites
├── frontend/                    # React + TypeScript + Tailwind CSS (Enterprise SaaS Control Plane)
│   └── src/
│       ├── auth/                # Multi-stage Developer Login (ID -> Camera Quality -> Passkey/MFA)
│       ├── layout/              # Sidebar, Global Search, Notification Centre, Back-Nav Scroll Restore
│       └── modules/             # 1:1 modules for all 27 required control-plane workspaces
├── sdk/                         # @gbs/central-control-sdk (reusable Layer B integration SDK)
│   ├── commandVerifier.ts       # Independent Ed25519 signature, TTL, nonce & scope verification
│   ├── licenseVerifier.ts       # Offline-capable local license verification for Layer B resilience
│   ├── securityReporter.ts      # Privacy-safe SOC telemetry emitter (2-attempt alerts, escalations)
│   └── healthReporter.ts        # Standardized Layer B health/metrics reporter
├── infra/
│   ├── docker-compose.yml       # Local Dev: PostgreSQL 16 + Redis 7 + Control Plane API + UI
│   ├── Dockerfile.backend       # Multi-stage hardened non-root Node 20 container
│   ├── Dockerfile.frontend      # Static Nginx + strict CSP/HSTS/X-Frame-Options container
│   └── render.central.yaml      # Independent Render Blueprint (Staging + Production environments)
└── docs/                        # Phase 20 complete operational, security & DR documentation suite
```

---

## 3. Migrate / Integrate / Replace Matrix (Every Existing GBS Developer Function)

Per Section 6 ("Identify every existing GBS developer function and determine whether it should be migrated, integrated or replaced"):

| Existing Function in `d:\version1\GBS_SYSTEM` | Current Location | Disposition | Exact Technical Rationale & Target Action |
|---|---|---|---|
| **Developer Login & Hardcoded Credential Fallback** | `devControl.service.js:3048-3049`, `DeveloperLogin.jsx` | **REPLACE** | Eliminates hardcoded fallback password (`0543294615Gab`), password-only login, and `bcryptjs`-only dev auth; replaced in Layer A by individual developer identities, Argon2id, WebAuthn Passkeys, TOTP MFA, Google OIDC, and short-lived HttpOnly rotating sessions. |
| **Stealth Intruder Camera Snapshot** | `DeveloperLogin.jsx:427-465`, `POST /dev-control/security/intrusion` | **REPLACE** | Violates directive lines 276–277 & 789–791 (*"Do not secretly activate webcams... Use privacy-respecting technical evidence"*). Replaced in Layer A by privacy-safe SOC technical evidence (IP, UA, device fingerprint, approx network location, risk score, 2-attempt early alert) and explicit consented Developer Camera Quality Gate. |
| **Developer Facial SHA-256 Check** | `POST /dev-control/facial-verify` | **REPLACE** | Existing check only verifies frame length/hash without real focus/lighting/face-visibility/obstruction grading or WebAuthn biometric binding. Replaced by Phase 4 Consented Image Quality Assessment Engine (`IMAGE QUALITY ACCEPTED` / `IMAGE UNCLEAR - PLEASE RETAKE`) + device-bound WebAuthn Passkeys + pluggable liveness provider interface. |
| **Single `DEVELOPER` Role & Unscoped Guards** | `devControl.routes.js` (`restrictTo('DEVELOPER')`) | **REPLACE** | Replaced in Layer A by 5 least-privilege roles (`Developer Owner`, `Security Administrator`, `System Administrator`, `Billing Administrator`, `Auditor`) + mandatory dual-approval workflow for destructive/high-impact commands. |
| **Tenant Registration & Onboarding Approval** | `onboarding` + `devControl.service.js` | **INTEGRATE & MIGRATE** | Centralize global multi-product tenant registry & approvals in Layer A (Phase 7); connect `GBS_SCHOOL` onboarding gateway via signed Phase 18 adapter so existing school applications sync cleanly without breaking school users. |
| **Tenant Lifecycle (`LOCK`, `UNLOCK`, `SUSPEND`, `REACTIVATE`, `RENEW`, `DELETE`, `RESTORE`)** | `POST /dev-control/tenants/:id/action`, `toggle-lock`, `deleteTenant` | **MIGRATE TO SIGNED COMMAND BUS** | Replace direct in-process DB mutations with Ed25519-signed, nonce-guarded, dual-approved commands emitted by Layer A Command Orchestration Engine (Phase 8) and verified/executed by `GBS_SCHOOL` adapter (Phase 18). |
| **School Student-Tier Pricing & Billing Ledger** | `DeveloperTenantBillingAndPolicyPanel.jsx`, `tenantStudentGrowthTracker.js`, `GET /tenants-billing-ledger` | **MIGRATE & EXPAND** | Preserve exact existing school rates (**JHS GH₵5**, **SHS GH₵10**, **University GH₵20** per student) inside Layer A's versioned multi-product Pricing Engine (Phase 10), adding per-patient, per-employee, per-member, per-transaction, fixed, annual, hybrid, and custom enterprise models without silently mutating existing contracts. |
| **Payment Gateways (Paystack, Hubtel, MoMo, Bank)** | `backend/src/modules/finance/payments/`, `momo-reconciliations` | **INTEGRATE** | Keep Layer B school fee collection untouched; build Layer A subscription payment initiation + strict server-side webhook signature & amount/currency/tenant/invoice/idempotency verification (Phase 10) before activating any tenant license. |
| **Enterprise Licensing & School Branding** | `POST /dev-control/licenses`, `PUT /tenants/me/branding` | **MIGRATE & UPGRADE** | Upgrade to Ed25519-signed License Certificates (Phase 11) with full metadata & permitted feature flags + central developer approval workflow for tenant branding changes (name, logo, colors, login/report branding) preserving GBS attribution. |
| **38-Currency FX Converter & Multilingual Engine** | `backend/src/modules/currency/`, `locale/`, `translate/` | **INTEGRATE & ENHANCE** | Reuse proven currency/locale logic in Layer A (Phase 12) while adding exchange-rate provenance, retrieval timestamps, historical invoice rate immutability, and legal/financial translation locks. |
| **Policy Broadcasts to Tenant Admins** | `POST /dev-control/policy-broadcast` | **MIGRATE & EXPAND** | Upgrade into Layer A Company Policy Centre (Phase 15) supporting single tenant, selected tenants, one/multiple/all GBS products, version tracking, effective/review dates, acknowledgement receipts, and official Gmail OAuth delivery. |
| **Live WebRTC Video/Voice Conferencing** | `backend/src/modules/video/`, `meeting/` | **INTEGRATE & UPGRADE** | Keep school internal calls on Layer B untouched; build Layer A Developer-to-Tenant & Multi-Tenant Conferencing Centre (Phase 14) with short-lived room tokens, SFU/STUN/TURN config, host admission/removal/mute/screen-share, and recording disabled by default. |
| **Audit Logs & Mutable Delete Routes** | `rcce/auditTracker.js`, `DELETE /dev-control/audit-logs/:id` | **REPLACE (AUDIT STORE)** | Strictly remove/prohibit audit deletion in Layer A; implement PostgreSQL append-only, SHA-256 hash-chained, tamper-evident audit ledger (Phase 16) with authorized compliance exports and cryptographic chain verification. |
| **Infrastructure & Pool Health Telemetry** | `cloudInfraManager.js`, `connectionPoolManager.js`, `CentralEngineHealthPanel.jsx` | **INTEGRATE** | Keep Layer B local probes and feed real, non-fabricated health metrics (API, DB, CPU, memory, storage, SSL, queue, backups, deployments) into Layer A Central Live Monitoring Service (Phase 16) via authenticated health reporters. |
| **Backups & Disaster Recovery** | `persistentStore.createDatabaseBackup()`, `POST /dev-control/backup-now` | **REPLACE (FOR LAYER A) & UPGRADE** | Replace unencrypted same-host backups with AES-256-GCM encrypted full/incremental backups stored via independent off-site credentials + mandatory automated restore-test verification before reporting success (Phase 17). |
| **RCCE Control Hub, Hey GBS Monitor, Migration Monitor, Login BG Health** | `RcceControlHub.jsx`, `VoiceAiMonitorPanel.jsx`, `MigrationOverviewMonitorPanel.jsx`, `GET /dev-control/login-background/health` | **INTEGRATE** | Expose these existing Layer B operational health feeds cleanly inside Layer A's System Registry & Monitoring views via authenticated Layer B adapter endpoints (Phase 18) without duplicating their logic. |
| **Empty 0-Byte Dev Scaffolds (60+ backend stubs / 40+ frontend 0 B files)** | `backend/src/modules/*` stubs, `frontend/src/modules/developer-platform/*.jsx` (0 B) | **LEAVE UNTOUCHED / DO NOT REUSE** | Zero reliance on empty placeholder files; Layer A is built cleanly from scratch with verified code only. |

---

## 4. Runtime External Integrations & Credentials Manifest (Zero Secrets in Repo)

Every external integration requiring real credentials is explicitly enumerated below; **zero credentials, passwords, OAuth tokens, real face photographs, or biometric templates will ever be committed to Git**:

| Integration | Required Runtime Environment Variables | Behavior When Unconfigured |
|---|---|---|
| **Central PostgreSQL** | `CENTRAL_DATABASE_URL`, `CENTRAL_DB_POOL_MAX` | Fails startup fast in `staging`/`production`; uses local Docker Postgres in `development`. |
| **Redis / Durable Queue** | `REDIS_URL` | Uses Redis when configured; falls back cleanly to PostgreSQL-backed durable queue & nonce table in single-node local dev. |
| **Cryptographic Keys** | `COMMAND_SIGNING_PRIVATE_KEY_PEM` (Ed25519), `LICENSE_SIGNING_PRIVATE_KEY_PEM` (Ed25519), `SECRETS_MASTER_KEK_HEX` (256-bit AES-GCM), `SESSION_JWT_SECRET` | Mandatory in `staging`/`production` (startup aborts if missing); generated ephemerally only in isolated local dev/test. |
| **Google OAuth 2.0 & Gmail API** | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI` | Explicitly reports `NOT_CONFIGURED` status in UI & API (`503 INTEGRATION_NOT_CONFIGURED`) — **never simulates** Google Sign-In or Gmail dispatch. |
| **WebAuthn / Passkeys** | `WEBAUTHN_RP_ID`, `WEBAUTHN_RP_NAME`, `WEBAUTHN_ORIGIN` | Standard FIDO2/WebAuthn ceremony works natively with Windows Hello, Touch ID, Face ID, and YubiKey with zero paid third-party API key. |
| **Server-Side Biometric Liveness (Optional Provider)** | `BIOMETRIC_PROVIDER_URL`, `BIOMETRIC_PROVIDER_API_KEY` | Clean pluggable adapter contract; device-bound WebAuthn biometric passkey + local consented camera quality check operate natively without fabricating third-party liveness scores. |
| **Google Maps Platform** | `GOOGLE_MAPS_API_KEY` (backend-proxied geocoding/places), `VITE_GOOGLE_MAPS_MAP_ID` | Backend proxy protects API key; degrades cleanly to interactive OpenStreetMap/Leaflet coordinates & manual address entry when Maps key is absent (never fabricates GPS). |
| **Payment Providers** | `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET`, `HUBTEL_CLIENT_ID`, `HUBTEL_CLIENT_SECRET`, `HUBTEL_WEBHOOK_SECRET`, `MOMO_API_KEY`, `MOMO_WEBHOOK_SECRET` | Strict server-side signature verification; rejects unverified webhooks with `401`/`400` and never fakes settlement. |
| **WebRTC SFU / STUN / TURN** | `STUN_URLS`, `TURN_URLS`, `TURN_SHARED_SECRET`, `SFU_API_URL`, `SFU_API_SECRET` | Issues genuine short-lived HMAC TURN credentials & authenticated room tokens; explicitly surfaces `STUN_ONLY` vs `TURN_ENABLED` vs `SFU_CONNECTED` status. |
| **Off-Site Encrypted Backups** | `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY`, `BACKUP_ENCRYPTION_KEY_HEX` | Encrypts and verifies backups locally + pushes off-site when S3/R2/GCS bucket credentials are provided; flags `OFFSITE_UNCONFIGURED` honestly if only local verification ran. |

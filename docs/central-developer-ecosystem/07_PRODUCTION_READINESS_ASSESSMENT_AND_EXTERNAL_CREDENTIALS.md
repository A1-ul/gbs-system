# 07 — Phase 20 Production Readiness Assessment & External Credentials Inventory

**Assessment Date:** 2026-12-14  
**Scope:** GBS Central Developer Ecosystem (Layer A Control Plane + `@gbs/central-control-sdk` + Layer B Opt-In `GBS_SCHOOL` Adapter)

---

## 1. Local Verification & Quality Gate Matrix (Honest Observed Status)

| Control Plane Domain | Status | Automated & Live Proof |
|---|---|---|
| Central Identity, Argon2id, Rotating Refresh Cookies, CSRF & Recovery | ✅ VERIFIED (Local) | `phase3.identity.test.ts` (4/4) + Live Chrome `0` console errors |
| Consented Camera Quality (RAM Zeroization), FIDO2 WebAuthn, TOTP MFA, Google OIDC | ✅ VERIFIED (Local) | `phase4.auth.test.ts` (3/3) + Live Chrome honest `503` unconfigured check |
| 5-Role Least-Privilege RBAC, DB-Enforced Dual Approval & AES-256-GCM Secrets Vault | ✅ VERIFIED (Local) | `phase5.governance.test.ts` (1/1) + PostgreSQL `23514` constraint check |
| System Registry (SSRF Guards), Approval Gate & `@gbs/central-control-sdk` | ✅ VERIFIED (Local) | `phase6.registry_sdk.test.ts` (2/2) |
| Universal Multi-Product Tenant Onboarding & Strict `PENDING_APPROVAL` Gate | ✅ VERIFIED (Local) | `phase7.tenants_onboarding.test.ts` (1/1) + DB consent CHECK |
| Ed25519 Signed Command Orchestration (14 Lifecycle Ops + Idempotency + Dual Approval) | ✅ VERIFIED (Local) | `phase8.commands.test.ts` (1/1) + DB allowlist CHECK |
| SOC Early 2-Attempt Alerts, Risk Scoring, Containment, Emergency Lockdown & Zero Covert Capture | ✅ VERIFIED (Local) | `phase9.soc.test.ts` (1/1) + DB no-covert-capture CHECK |
| Multi-Product Pricing (JHS GH₵5 / SHS GH₵10 / Uni GH₵20 + 6 Sectors), 9-Check Payment Verification | ✅ VERIFIED (Local) | `phase10.billing_payments.test.ts` (1/1) |
| Cryptographic Ed25519 Licensing, Offline Verification, CRL & Locked GBS Branding | ✅ VERIFIED (Local) | `phase11.licensing_branding.test.ts` (1/1) + DB attribution CHECK |
| Central Currency FX Provenance, Immutable Invoice Settlement & Legal/Financial Translation Locks | ✅ VERIFIED (Local) | `phase12.currency_i18n.test.ts` (1/1) + DB legal-translation CHECK |
| Google Maps Backend Proxy, Explicit Consent vs Manual Address, Anti-Tracking & Clustering | ✅ VERIFIED (Local) | `phase13.locations_maps.test.ts` (1/1) + DB anti-tracking CHECK |
| Authenticated WebRTC/SFU Conferencing, Ephemeral TURN, Recording-Off-By-Default Lock | ✅ VERIFIED (Local) | `phase14.conferencing.test.ts` (1/1) + DB recording-consent CHECK |
| Versioned Multi-Target Company Policy Centre (9 Categories) & Official Gmail OAuth 2.0 | ✅ VERIFIED (Local) | `phase15.policies_gmail.test.ts` (1/1) |
| Append-Only SHA-256 Hash-Chained Audit Ledger (PostgreSQL Trigger) & Honest Health Probing | ✅ VERIFIED (Local) | `phase16.audit_monitoring.test.ts` (1/1) + PostgreSQL `55000` trigger test |
| Independent-Key AES-256-GCM Backups, Off-Site Replication, Restore Tests, RPO/RTO & Rollbacks | ✅ VERIFIED (Local) | `phase17.backup_dr.test.ts` (1/1) + PostgreSQL `23514` verified-gate CHECK |
| Opt-In Layer B `GBS_SCHOOL` Signed Adapter & Layer A React/TS Control Plane UI | ✅ VERIFIED (Local) | `phase18.layer_b_integration.test.ts` (1/1) + Vite build (`0` TS errors, `0` tooltips) |
| OWASP Security Headers, 17-Domain `401` Lockdown, 3-Product Isolation, Load Waves & Chrome QA | ✅ VERIFIED (Local) | `phase19.security_load_qa.test.ts` (23/23 cumulative PASS; `264.3 req/s` Layer A 50-conc; `541.3 req/s` Layer B Ed25519 50-conc) + Live Chrome Desktop `1440×900` & Mobile `390×844` PASS (`0` console errors, `0` CSP errors, `0px` overflow) |

---

## 2. External Integrations Requiring Live Production Credentials (Honest `503` Until Provisioned)

No integration is simulated or faked. Each external provider cleanly returns an honest `503` diagnostic until its official credentials are stored in the Render Environment or Managed Secrets Vault:

| Integration | Storage Location | Required Secret Keys | Behaviour When Unset |
|---|---|---|---|
| **Official Google OAuth 2.0 / OIDC Sign-In** | Render Env | `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI` | `503 INTEGRATION_NOT_CONFIGURED` |
| **Official Gmail API OAuth 2.0** | Render Env / Vault | `GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET`, `GMAIL_OAUTH_REDIRECT_URI` | `503 GMAIL_OAUTH_NOT_CONFIGURED` |
| **Google Maps Platform Geocoding** | Managed Secrets Vault (`MAPS`) | `GOOGLE_MAPS_API_KEY` | `503 MAPS_PROVIDER_NOT_CONFIGURED` |
| **WebRTC SFU & STUN/TURN Infrastructure** | Managed Secrets Vault (`COMMS`) | `CONFERENCING_SFU_PROVIDER`, `CONFERENCING_SFU_URL`, `CONFERENCING_SFU_API_KEY`, `CONFERENCING_SFU_API_SECRET`, `CONFERENCING_TURN_URLS`, `CONFERENCING_TURN_SHARED_SECRET` | `503 SFU_MEDIA_NOT_CONFIGURED` |
| **Payment Gateway Webhooks** | Managed Secrets Vault (`PAYMENT`) | `PAYMENT_WEBHOOK_SECRET_<PROVIDER>` (e.g. `PAYSTACK`, `HUBTEL_MOMO`, `MTN_MOMO_GH`, `STRIPE_INTL`) | `503 PAYMENT_PROVIDER_NOT_CONFIGURED` |
| **Encrypted Backup Key & Off-Site Bucket** | Managed Secrets Vault (`BACKUP` / `SYSTEM`) | `BACKUP_ENCRYPTION_KEY_HEX` (must differ from `SECRETS_MASTER_KEK_HEX`), `OFFSITE_BACKUP_PROVIDER`, `OFFSITE_BACKUP_BUCKET_URI`, `OFFSITE_BACKUP_ACCESS_KEY` | `503 BACKUP_ENCRYPTION_KEY_NOT_CONFIGURED` / `OFFSITE_BACKUP_NOT_CONFIGURED` |
| **Optional External Liveness Provider** | Render Env | `BIOMETRIC_PROVIDER_URL`, `BIOMETRIC_PROVIDER_API_KEY` | Uses consented local 7-metric quality analyzer cleanly |

---

## 3. Controlled Staging → Production Deployment Checklist

1. **Provision Independent Layer A Service on Render** using `central-developer-ecosystem/render.central.yaml` (creates `gbs-central-control-plane` web service + dedicated `gbs-central-control-plane-db` PostgreSQL database).
2. **Apply Least-Privilege PostgreSQL Roles** (`central-developer-ecosystem/database/least_privilege_roles.sql`) separating `gbs_central_migrator` (migrations) from `gbs_central_app` (runtime DML without `DROP`/`TRUNCATE`/`ALTER`).
3. **Configure Required Production Env Vars** (`NODE_ENV=production`, `COOKIE_SECURE=true`, `CENTRAL_CORS_ORIGINS=https://<your-layer-a-domain>`, `WEBAUTHN_RP_ID=<your-layer-a-domain>`, `WEBAUTHN_ORIGIN=https://<your-layer-a-domain>`, cryptographic secrets & one-time `INITIAL_BOOTSTRAP_TOKEN`).
4. **Bootstrap Initial `DEVELOPER_OWNER`** via the UI's **"Initial Owner Bootstrap"** tab, store emergency recovery codes offline, and remove `INITIAL_BOOTSTRAP_TOKEN` from Render env after bootstrap locks permanently.
5. **Provision Independent Backup Key + Off-Site Storage in Managed Secrets Vault** and confirm `GET /api/v1/backups/dr-posture` reaches `COMPLIANT` after first verified backup.
6. **Connect Layer B `GBS_SCHOOL` (Opt-In)** by enabling `CENTRAL_CONTROL_PLANE_ENABLED=true` and setting the verified Ed25519 public keys and HMAC service credentials on `gbs-system.onrender.com`.

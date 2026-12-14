# 05 — `@gbs/central-control-sdk` Integration & Multi-Product Onboarding Manual

## 1. Supported GBS Ecosystem Products
Layer A is architected to govern **any** independent GBS operational system without rebuilding the Control Plane:
- `GBS_SCHOOL` (Schools, Colleges & Universities — JHS GH₵5 / SHS GH₵10 / University GH₵20 per student baseline)
- `GBS_HOSPITAL` (Hospitals, Clinics & Health Networks)
- `GBS_EXAM` (Examination & Assessment Boards)
- `GBS_LOAN` (Microfinance & Loan Management Institutions)
- `GBS_POLICE` (Law Enforcement & Security Command Systems)
- `GBS_REAL_ESTATE` (Property & Estate Management Organizations)
- `GBS_NETWORK_SECURITY` & `CUSTOM` future GBS systems

## 2. Reusable SDK Exports (`central-developer-ecosystem/sdk`)
Build the SDK via `tsc -p central-developer-ecosystem/sdk/tsconfig.json`. Every product adapter imports three cryptographic primitives:

1. **Zero-Trust Outbound Service Client (`GbsCentralServiceClient`)**
   - Signs every Layer B → Layer A request using `HMAC-SHA256(method + "\n" + path + "\n" + timestamp + "\n" + nonce + "\n" + sha256(body))` with single-use nonce replay protection and ±5-minute clock skew window.
   - Built-in helpers: `sendSignedHandshake()`, `checkTenantEntitlement()`, `syncTenantMapping()`, `verifyLicenseOnline()`, `fetchLicenseRevocationList()`, `reportHealthTelemetry()`, `reportSecurityEvent()`.
2. **Signed Lifecycle Command Verifier (`verifySignedCentralCommand` + `InMemoryCommandNonceStore`)**
   - Verifies incoming Layer A → Layer B Ed25519 command envelopes over canonical JSON (`canonicalJsonStringify`).
   - Enforces the strict 14-operation allowlist (`LOCK`, `UNLOCK`, `SUSPEND`, `REACTIVATE`, `RENEW`, `CHANGE_LICENSE`, `REVOKE_LICENSE`, `APPROVE`, `REJECT`, `REQUEST_CORRECTIONS`, `REQUEST_MAINTENANCE`, `REVOKE_SESSION`, `REVOKE_INTEGRATION_CREDENTIAL`, `INITIATE_CONTROLLED_DELETION`). Blocks arbitrary SQL or shell execution.
   - Enforces system scope (`expectedSystemCode`), TTL expiry, and single-use nonce replay protection (`409 COMMAND_REPLAY_DETECTED`).
3. **Offline-Capable License Verifier (`verifySignedGbsLicense`)**
   - Verifies Layer A Ed25519 signed tenant license certificates 100% offline using `CENTRAL_LICENSE_PUBLIC_KEY_PEM` + cached CRL IDs so active tenants keep operating seamlessly even if Layer A experiences temporary network disruption.

## 3. Product Registration & Verification Gate
No product can receive commands or submit telemetry until all 3 steps pass:
1. `POST /api/v1/systems` — SSRF-safe HTTPS endpoint validation (blocks private IPs, link-local metadata `169.254.169.254`, non-HTTP protocols).
2. `POST /api/v1/systems/:systemId/verify` — technical + security verification sign-off.
3. `POST /api/v1/systems/:systemId/approve` (`DEVELOPER_OWNER` + fresh reauth) — mints independent per-system HMAC credentials (`rawSecret` displayed once, AES-256-GCM encrypted at rest).

## 4. Reference Implementation
See `backend/src/modules/central-adapter/centralAdapter.service.js` and `centralAdapter.routes.js` for the complete production reference adapter inside `GBS_SCHOOL`.

# GBS CENTRAL DEVELOPER ECOSYSTEM — Phase 2: Security Threat Model, Developer Identity Architecture & Biometric Privacy Assessment

**Security Baseline:** OWASP ASVS Level 2/3 • OWASP API Security Top 10 (2023) • NIST SP 800-63B (AAL3) • Zero-Trust Control Plane  
**Fundamental Security Rule:** *Zero hardcoded credentials, zero shared master passwords, zero stealth camera/microphone/location collection, zero raw biometric/face files stored in Git.*

---

## 1. Six-Step Developer Authentication Architecture

No developer can ever access the Central Developer Control Plane with password-only authentication.

```mermaid
sequenceDiagram
    autonumber
    participant Dev as Developer Browser / OS
    participant API as Layer A Auth API
    participant Cam as Camera Quality Engine
    participant WA as WebAuthn / MFA / OIDC
    participant SOC as SOC Risk Engine

    Dev->>API: Step 1: Identify Developer Account (Email + Argon2id Password OR Allowlisted Google OIDC)
    API->>SOC: Check account status, IP/device risk, failed-attempt counter (2-attempt early alert!)
    API-->>Dev: Ephemeral Pre-Auth Challenge Token (5-min TTL, NOT a session)

    Dev->>Dev: Step 2: Explicit Camera Activation UI (Consent Notice, Live Preview, Capture / Retake)
    Dev->>Cam: Submit captured frame + pre-auth challenge (TLS in transit, memory-only processing)
    Cam->>Cam: Step 3: Grade Focus (Laplacian), Lighting, Clarity, Face Framing, Obstruction
    alt Low Quality
        Cam-->>Dev: 422 IMAGE UNCLEAR - PLEASE RETAKE (Frame discarded immediately)
    else Quality Accepted
        Cam-->>Dev: 200 IMAGE QUALITY ACCEPTED + Signed Attestation ID (Frame discarded immediately!)
    end

    Dev->>WA: Step 4 & 5: Device-Bound WebAuthn Passkey / Hardware Security Key + TOTP MFA
    WA->>SOC: Evaluate Device Trust + Risk Score + Optional Pluggable Liveness Provider
    alt All Stages Verified
        WA->>API: Issue Step 6 Session: Short-Lived Access Token (10 min) + HttpOnly Secure SameSite=Strict Rotating Refresh Cookie
        API-->>Dev: Authenticated Central Developer Session
    else Any Stage Fails
        SOC->>SOC: Record privacy-safe technical security event (Alert on >=2 failures)
        API-->>Dev: 401/403 Denied (No session created)
    end
```

### Sensitive Operation Step-Up Reauthentication
Even inside an active session, high-impact actions (`DELETE_TENANT`, `REVOKE_LICENSE`, `EMERGENCY_LOCKDOWN`, `ROTATE_MASTER_SECRET`, `PROMOTE_DEVELOPER_ROLE`, `APPROVE_PRICING_VERSION`, `RESTORE_BACKUP`) require:
1. Fresh **WebAuthn Passkey or TOTP reauthentication** within the last **5 minutes** (`lastReauthAt`), AND
2. **Dual Approval** (`approval_requests` where `approverId !== requesterId`) for destructive or platform-wide operations.

---

## 2. Biometric & Camera Privacy Impact Assessment (PIA)

| Privacy / Ethics Principle | Enforced Architectural Control |
|---|---|
| **No Stealth Intruder Capture** | `DeveloperLogin` and Layer A SOC **NEVER** activate cameras, microphones, or GPS silently on failed logins. Failed logins record strictly privacy-respecting technical evidence (IP, User-Agent, TLS/device hash, approximate network ASN/country, risk score, timestamp). |
| **No Face Photos or Passwords in Repository** | Zero real face photographs, developer passwords, Gmail passwords, or biometric templates are stored in source code, seed scripts, fixtures, or Git history. |
| **Explicit Informed Consent** | Step 2 camera activation requires an explicit developer click (`Activate Camera`) with a clear privacy disclosure notice, live preview, and `Retake` option before submission. |
| **Not Photo-Only Auth** | Camera quality check is strictly a **pre-verification quality gate** paired with cryptographic device-bound **WebAuthn Passkeys / OS Biometrics** + **TOTP MFA** — never ordinary photographic comparison or eye-width measurement alone. |
| **Zero Unnecessary Retention** | Submitted verification frames are evaluated in RAM and **immediately discarded** (`Buffer.fill(0)`) after computing quality scores; only numeric scores (`focusScore`, `lightingScore`, `clarityScore`, `verdict`) and timestamp are stored in `camera_quality_attestations`. |

---

## 3. Comprehensive STRIDE & OWASP Threat Model

| ID | Threat Scenario (STRIDE / OWASP) | Severity | Architectural Mitigation | Automated Verification Test (Phases 3–19) |
|---|---|---|---|---|
| **T-01** | **Developer Account Takeover / Credential Stuffing** *(Spoofing / API2)* | **CRITICAL** | Individual accounts + Argon2id (`memoryCost >= 65536`) + mandatory WebAuthn Passkey + TOTP MFA + 2-attempt early SOC alert + adaptive rate limit & lockout + short-lived 10-min tokens with refresh-token family reuse detection. | Automated auth tests: password-only login cannot access control APIs (`403 MFA_AND_PASSKEY_REQUIRED`); 2 failed attempts generate SOC incident; reused refresh token revokes entire session family. |
| **T-02** | **Forged, Modified, or Replayed Central Command** *(Tampering / Replay / API1-5)* | **CRITICAL** | Every Layer A → Layer B command carries `commandId`, `developerId`, `systemId`, `tenantId`, `operation`, `scope`, `issuedAt`, `expiresAt` (`<= 120s`), `nonce`, `idempotencyKey`, `approvalRef`, and **Ed25519 detached signature** over canonical JSON. Target Layer B adapter independently verifies signature, TTL, nonce cache, systemId, tenantId, and allowed operation enum (zero arbitrary SQL). | Automated command tests: reject unsigned, modified payload, expired TTL, replayed nonce, wrong systemId, wrong tenantId, and disallowed operation with `401`/`403`/`409`. |
| **T-03** | **Cross-Tenant & Cross-Product Data Leakage** *(Info Disclosure / API1)* | **CRITICAL** | Strict Layer A vs Layer B DB boundary; PostgreSQL RLS + composite `(systemId, tenantId)` scoping on every query; separate per-system integration credentials; Layer A never receives unrestricted tenant DB admin access. | Cross-tenant isolation test matrix across multiple systems & tenants proving zero cross-tenant reads/writes (`403`). |
| **T-04** | **Privilege Escalation to Developer Owner** *(Elevation of Privilege / API5)* | **CRITICAL** | 5 least-privilege roles enforced server-side (`DEVELOPER_OWNER`, `SECURITY_ADMIN`, `SYSTEM_ADMIN`, `BILLING_ADMIN`, `AUDITOR`); DB check constraint `requesterId <> approverId` on dual-approval actions; ordinary admins & tenants strictly forbidden from modifying developer roles. | RBAC matrix test: `AUDITOR` / `BILLING_ADMIN` / `SYSTEM_ADMIN` / Tenant Admin attempting role elevation or destructive delete receives `403`. |
| **T-05** | **Fraudulent Payment / Unverified Tenant Activation** *(Tampering / API6)* | **CRITICAL** | Frontend success callbacks are never trusted; activation requires backend webhook HMAC signature verification + provider status API double-check + exact match on `(merchantAccount, tenantId, invoiceId, amount, currency, transactionRef)` + idempotency key. | Payment verification tests: forged webhook signature (`401`), mismatched amount/currency (`400`), duplicate replay (`409`), unapproved tenant activation blocked (`403`). |
| **T-06** | **License Forgery or Tenant Impersonation** *(Spoofing / Tampering)* | **HIGH** | Licenses signed with Layer A Ed25519 key; branding changes validated for uniqueness/anti-impersonation and require developer approval while locking mandatory GBS licensing attribution. | License verification tests: tampered feature flag or expiry fails signature check; revoked license rejected. |
| **T-07** | **Audit Log Tampering or Deletion** *(Repudiation)* | **CRITICAL** | PostgreSQL `immutable_audit_logs` enforces `BEFORE UPDATE OR DELETE` exception trigger + cryptographic SHA-256 hash chain (`entryHash = SHA256(seq \| prevHash \| payload)`); no delete endpoint exists in Layer A. | Automated tamper test: direct SQL `UPDATE`/`DELETE` fails via DB trigger; chain verifier detects any synthetic hash break. |
| **T-08** | **Gmail OAuth Token / Secret Exfiltration** *(Info Disclosure)* | **HIGH** | Minimum Gmail scopes (`gmail.send` / approved read scopes only), envelope AES-256-GCM encryption at rest with KEK from runtime secrets vault, zero tokens in logs/frontend, instant one-click OAuth revocation; never requests Gmail password. | Secret scan test: verify tokens are ciphertext in DB, never returned in API responses or logs, and revoked cleanly. |
| **T-09** | **Unauthorized WebRTC Conference Intrusion or Covert Recording** *(Info Disclosure)* | **HIGH** | Authenticated short-lived room tokens bound to `(roomId, actorId, role)`, host participant admission/removal controls, recording disabled by default requiring explicit authorization & participant disclosure banner. | Conference security tests: expired/wrong-room token rejected (`403`); unauthorized participant cannot join or enable recording. |
| **T-10** | **Google Maps Key Abuse or Covert User Tracking** *(Info Disclosure / API4)* | **MEDIUM** | Maps API credentials remain strictly server-side behind authenticated geocoding/places endpoints with rate limits; tenant registration uses explicit location consent with manual address fallback (zero worker GPS tracking). | Location tests: API key never present in frontend JS bundle; manual address succeeds cleanly when geolocation permission denied. |
| **T-11** | **Unverified / Compromised Backups** *(Availability / Disclosure)* | **HIGH** | AES-256-GCM encrypted backups using independent off-site credentials, SHA-256 integrity verification, and mandatory restore-test validation into an isolated scratch schema before status flips to `VERIFIED`. | Backup/DR tests: corrupt ciphertext fails verification; valid backup encrypts, verifies, and restores cleanly. |
| **T-12** | **Web & API Injection (SQLi, XSS, CSRF, SSRF, Clickjacking)** *(OWASP Top 10)* | **HIGH** | Parameterized Prisma queries only, Zod strict input schemas, Helmet CSP (`default-src 'self'`), SameSite=Strict HttpOnly cookies + double-submit CSRF token, strict URL allowlisting blocking private RFC1918/metadata IPs (`169.254.169.254`) on adapter/health URLs (SSRF defense). | Automated SAST/injection/SSRF/CSRF tests rejecting private-IP adapter URLs (`400`), missing CSRF tokens (`403`), and malformed payloads (`400`/`422`). |
| **T-13** | **Unverified GBS Product Self-Connecting to Control Plane** *(Spoofing)* | **HIGH** | New products enter `PENDING_VERIFICATION` and must pass technical/security checks + explicit Developer approval before credentials activate; every request from Layer B authenticates independently (zero implicit trust). | Registry tests: unapproved system credentials rejected (`403`); invalid service HMAC rejected (`401`). |
| **T-14** | **Silent Pricing or Historical FX Manipulation** *(Tampering / Repudiation)* | **MEDIUM** | Pricing versions are immutable once published; active subscriptions reference `pricingVersionId`; invoices snapshot original `(currency, amount, exchangeRate, rateTimestamp)` permanently. | Pricing/FX tests: publishing new pricing version or updating live FX rate never alters existing invoice totals or active agreements. |
| **T-15** | **Central Control Plane Outage Disrupting Existing Paying Tenants** *(Availability)* | **HIGH** | Layer B verifies signed licenses locally with grace cache; Layer A outage blocks new activations (fail-closed) while active approved tenants continue permitted operations seamlessly. | Resilience test: simulated Layer A outage blocks new activation (`503`) while existing licensed Layer B school operations remain `200 OK`. |

---

## 4. Phase 2 Readiness Sign-Off Criteria

Before writing Phase 3 code:
- [x] Layer A vs Layer B separation defined with zero direct cross-layer DB access.
- [x] Every existing developer function in `d:\version1\GBS_SYSTEM` audited and classified (`Migrate` / `Integrate` / `Replace`).
- [x] Full PostgreSQL schema, 26 tables, RLS strategy, hash-chained immutable audit trigger, and reversible migration/rollback plan documented.
- [x] Complete STRIDE / OWASP Threat Model, 6-step Developer Identity flow, and Biometric Privacy Impact Assessment documented.
- [x] Zero implementation files modified and zero databases touched during Phase 1 & Phase 2.

# 04 — Operator Access & Initial `DEVELOPER_OWNER` Bootstrap Guide

## 1. Two Independent Layers: Existing Layer B vs. New Layer A

GBS Company of Management System operates on two strictly separated architectural layers so an outage or credential event in one layer can never compromise the other:

| Layer | Application & URL | Existing Logins | Purpose |
|---|---|---|---|
| **Layer B (Existing Product)** | **GBS School Management System**<br>Live: `https://gbs-system.onrender.com`<br>Developer Portal: `/developer-control-center` | **100% UNCHANGED — All existing logins continue to work as before** (`Headmaster`, `Teacher`, `Secretary`, `Student`, `Parent`, `Accountant`, `HR`, `Clinic`, `Staff`, `Alumni`, and existing School Developer login). | Day-to-day school operations, academics, exams, clinic, payroll, fees, and standalone school governance. |
| **Layer A (New Global Platform)** | **GBS Central Developer Ecosystem — Global Control Plane**<br>Local: `http://127.0.0.1:5200/`<br>Render: Independent web service via `central-developer-ecosystem/render.central.yaml` | **New individual Developer identity required (zero shared/hardcoded passwords).** Old Layer B passwords do NOT carry over by security design. | Central multi-product governance across Schools, Hospitals, Exams, Loans, Police, Real Estate & future GBS products. |

---

## 2. How to Create Your First Layer A `DEVELOPER_OWNER` Account (One-Time Guided Setup)

No code edits or manual SQL inserts are required:

1. **Configure Runtime Environment Secrets** (in `central-developer-ecosystem/backend/.env` locally or in the Render Environment Dashboard for `gbs-central-control-plane`):
   - `CENTRAL_DATABASE_URL` — PostgreSQL connection string for `gbs_central_control_plane`
   - `SESSION_JWT_SECRET` (32+ chars), `REFRESH_TOKEN_PEPPER` (32+ chars), `RECOVERY_CODE_PEPPER` (32+ chars)
   - `SECRETS_MASTER_KEK_HEX` (64-char hex / 32-byte AES-256 key)
   - `INITIAL_BOOTSTRAP_TOKEN` (24+ char one-time initialization secret chosen by the system owner)
2. **Start / Open the Control Plane UI:**
   - Locally: run `npm start` inside `central-developer-ecosystem/backend` and open `http://127.0.0.1:5200/`.
   - Live Render: open your deployed `gbs-central-control-plane` HTTPS URL.
3. **Run One-Time Bootstrap in the Browser:**
   - Click the **"Initial Owner Bootstrap"** tab.
   - Enter your `INITIAL_BOOTSTRAP_TOKEN`, Full Legal Name, Owner Email, and a strong password (14+ characters containing uppercase, lowercase, digits, and symbols).
   - Click **"Initialize First DEVELOPER_OWNER"**.
   - **Immediately save the one-time Emergency Recovery Codes** displayed on screen in secure offline storage.
   - Once created, `/api/v1/identity/bootstrap` permanently locks itself (`HTTP 409`) so no second bootstrap can ever occur.
4. **Complete Multi-Stage Developer Verification & Sign In:**
   - Switch to **"Developer Sign In"**, enter your new owner email + password.
   - Complete **Step 2 (Explicit Consented Camera Quality Check)**, **Step 3 (WebAuthn Passkey)**, and **Step 4 (Authenticator TOTP MFA)**.
   - Click **"Complete Authentication & Enter Control Plane"**.
5. **Provision Additional Developers (Least Privilege):**
   - From **Governance, RBAC & Vault**, provision individual accounts under `DEVELOPER_OWNER`, `SECURITY_ADMIN`, `SYSTEM_ADMIN`, `BILLING_ADMIN`, or `AUDITOR`. Never share accounts.

---

## 3. Opt-In Connection of Layer B `GBS_SCHOOL` to Layer A

By default, Layer B `GBS_SCHOOL` runs with `CENTRAL_CONTROL_PLANE_ENABLED=false` (100% standalone). When you are ready to link live `GBS_SCHOOL` to Layer A:

1. In Layer A **System Registry & SDK**, register `GBS_SCHOOL` with:
   - `healthEndpoint`: `https://gbs-system.onrender.com/api/v1/central-adapter/health`
   - `commandEndpoint`: `https://gbs-system.onrender.com/api/v1/central-adapter/commands`
2. Run **Security Verification** and **Owner Approval** -> save the one-time `keyId` and `rawSecret`.
3. Fetch Layer A's public Ed25519 verification keys via `GET /api/v1/commands/public-keys?purpose=COMMAND_SIGNING` and `purpose=LICENSE_SIGNING`.
4. Add the following environment variables to the Layer B `GBS_SCHOOL` Render service:
   - `CENTRAL_CONTROL_PLANE_ENABLED=true`
   - `CENTRAL_SYSTEM_CODE=GBS_SCHOOL`
   - `CENTRAL_CONTROL_PLANE_URL=https://<your-layer-a-render-domain>`
   - `CENTRAL_COMMAND_PUBLIC_KEY_PEM=<Ed25519 command public PEM>`
   - `CENTRAL_LICENSE_PUBLIC_KEY_PEM=<Ed25519 license public PEM>`
   - `CENTRAL_SERVICE_KEY_ID=<keyId from Step 2>`
   - `CENTRAL_SERVICE_SHARED_SECRET=<rawSecret from Step 2>`
5. Verify `GET https://gbs-system.onrender.com/api/v1/central-adapter/status` reports `enabled: true`, `mode: CENTRAL_CONTROL_PLANE_CONNECTED`.

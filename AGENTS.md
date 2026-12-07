# GBS SCHOOL MANAGEMENT SYSTEM — Permanent Workspace Rules & Auto-Memory Protocol

These rules apply automatically in every session inside `d:\version1\GBS_SYSTEM`.

## 1. Mandatory Automatic Memory Save After Every Completed Job
Whenever you finish and verify any upgrade, bug fix, architectural change, or deployment in this repository, you MUST **automatically save the completed work into project memory without waiting for the user to remind you** before finishing your final response (and commit it with the job or immediately after):

1. **`backend/data/gbs_system_memory_snapshot.json`** (live JSON memory wired into `/api/v1/dev-control/system-memory` & Voice AI):
   - Update `version` and `savedAt` (UTC ISO timestamp).
   - Append a structured entry to `diagnosticCauseAndFixKnowledgeBase` (`issueCode`, `symptom`, `rootCause`, `resolution`, `status: "PERMANENTLY_GUARDED"`).
   - Update `verificationSummary` with the latest passing local & live checks and commit hash.
2. **`SYSTEM_MEMORY_AND_DIAGNOSTIC_REGISTRY.md`**:
   - Append a concise, dated section recording the completed feature/fix, root cause, modified files, commit hash, and exact test/verification results.
3. **`MASTER_SYSTEM_MEMORY_LEDGER.md`**:
   - Append a chronological Phase entry summarizing the delivered milestone and verification verdict.

## 2. Core Engineering & Safety Invariants
- **Do Not Break Working Code:** Keep every edit minimal, surgical, and backward-compatible. Never remove or regress existing working modules, routes, RBAC checks, Exam Vetting, Payment Gateways, Demo 10-entry parity, or Global Page Navigation & Scroll Restoration.
- **Zero Tooltips:** Never add HTML `title=` attributes or hover tooltip overlays anywhere in `frontend/src`.
- **Preserve Real Authentication & Security:** Never weaken `protect`, `tenantStatusGuard`, `tenantIsolationGuard`, or `restrictTo` to silence errors. Unauthenticated or tampered requests to protected endpoints (such as `/api/v1/video/calls/incoming`) must strictly remain `401 Unauthorized`, while authenticated users across all 10 dashboards must seamlessly receive `200 OK`.
- **Developer Portal Isolation:** Keep the Developer Dashboard excluded from institutional page-routing/scroll overrides and institutional language translation; never expose or prefill Developer credentials in UI inputs.

## 3. Build, Verification & Deployment SOP
- **Hosting Target:** Render ONLY (`https://gbs-system.onrender.com`), GitHub remote `https://github.com/A1-ul/gbs-system.git` (`origin/main`).
- **Frontend Build & Asset Sync:** After frontend changes, run `npm run build --prefix frontend` and sync `frontend/dist/*` into `backend/public/` so Express serves the unified SPA bundle.
- **Windows Shell:** PowerShell 5.1 does not support `&&`; chain commands with `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } ;`. Do not run `prisma generate` on Windows unless `schema.prisma` changed.
- **Clean Git Hygiene:** Never commit untracked `docs/GBS_SCHOOL_SYSTEM_GLOBAL_PROPOSAL.md` or local test mutations to `backend/data/gbs_persistent_store.json`.
- **Honest End-to-End Verification:** Verify backend syntax (`node --check`), API/browser behavior locally, and live HTTP status on `https://gbs-system.onrender.com` after pushing.

## 4. GBS Company of Management System — Universal Software Reliability & Production Standard
- **Universal Request & HTTP Status Code Accuracy:** Every legitimate request must be processed accurately and return exact HTTP status codes according to real meaning (`200`, `201`, `202`, `204`, `400`, `401`, `403`, `404`, `405` with `Allow` header, `408`, `409`, `422`, `423`, `429`, `500`, `501`, `502`, `503`, `504`). NEVER mask Prisma, database, authentication, validation, or missing-resource errors as fake `200 OK` or synthetic UI success toasts.
- **Original Production Developer Dashboard:** The Developer Control Center (`/developer-control-center/*` and `/api/v1/dev-control/*`) MUST always operate strictly in original `LIVE_PRODUCTION` mode with real authenticated Developer JWTs (`protect` + `restrictTo('DEVELOPER')`, NEVER bypassable by institutional or demo accounts), ZERO Demo Mode widgets, ZERO hardcoded fake phone numbers/emails/passwords/biometric hashes/backup filenames, and ZERO fake-success catch fallbacks.
- **Root-Cause Error Resolution & Honest Local vs Live Reporting:** Inspect server logs, Prisma queries, network responses, and browser console errors for real root causes (never silence errors); always distinguish clearly between localhost testing and live Render production verification (`https://gbs-system.onrender.com`).

## 5. Mandatory Deeper-Deepest Dashboard Cross-Check Milestone Tracker & Standing Reminder Notice
- **Always Display a Clear Milestone Notice:** Whenever building, upgrading, auditing, or resuming work on the GBS School Management System in any session, ALWAYS include a concise **Milestone Progress Notice** showing exactly which dashboards have completed the 100% Deeper-Deepest Full-Stack Cross-Check & Hardening campaign, which dashboard is active/next, and which remain, synced directly with `dashboardDeepHardeningTracker` in `backend/data/gbs_system_memory_snapshot.json`:
  1. **Headmaster / Chancellor Dashboard** — ✅ DONE (`v3.2.10` + `v3.2.12`, commits `7abd787` / `137aa75`, incl. Subscription Renewal MoMo `0554594193` — `GABRIEL KUBI OSEI-APPIAH` + Call Verification)
  2. **Teacher Dashboard** — ✅ DONE (`v3.2.11` + `v3.2.12` cross-check, commit `3b69405`)
  3. **Developer Control Center** — ✅ DONE (`v3.2.12`, commit `137aa75`, incl. Dedicated New-Page Tab Navigation & 10-issue landlord/security hardening)
  4. **Secretary Dashboard** — ✅ DONE (`v3.2.13`, commit `1d6401e`, 9-issue privacy shield, cross-portal circulars & front-office CRUD)
  5. **Student Dashboard** — ✅ DONE (`v3.2.14`, commit `c0720be`, 12-issue exam anti-cheat, proctoring & IDOR privacy shield, self-service library & cross-device `/api/v1/student-ops`)
  6. **Parent Dashboard** — ✅ DONE (`v3.2.15`, commit `8655e34`, 15-issue cross-family IDOR/privacy shield, Admissions/Grades/Clinic/Fees/GPS scoping, zero fabricated data & cross-device Parent operations)
  7. **Accountant Dashboard** — ✅ DONE (`v3.2.16`, commit `7d9bc9e`, cross-device `/finance/*` persistence, tenant currency & SHA-256 fiscal archival, privacy/IDOR shield & zero static fake ledgers)
  8. **HR Dashboard** — ✅ DONE (`v3.2.17`, commit `6296f6a`, privilege-escalation & leave/compensation privacy shield, cross-device `/hr/*` & `/users/register-staff-direct` persistence, SHA-256 audit compilation & tenant currency sync)
  9. **School Clinic Dashboard (Doctor & Nurse)** — ✅ DONE (`v3.2.18`, commit `b085af2`, strict medical confidentiality/non-disclosure shield, fixed hospital referral Guardian SMS path & role department mapping, zero fake vitals/identity fallbacks, Doctor/Nurse RBAC parity & global search)
  10. **Staff Dashboard** — ✅ DONE (`v3.2.20`, commit `2eeb42d`, facility/inventory/admissions RBAC & cross-tenant `403` hardening, exact `400`/`404`/`409` validation, `Promise.allSettled` hydration + `401` eviction, wired global search, real work-order/requisition/incident/admissions CRUD & `mode="SELF"` clinic non-disclosure shield)
  11. **Alumni Dashboard** — ✅ DONE (`v3.2.20`, commit `2eeb42d`, new `/api/v1/alumni` tenant-isolated module with deterministic `SHA256:` credential verification/recovery, sealed transcript requests, privacy-safe peer directory/connections, live endowment pledges synced to Accountant in tenant currency, zero fake personas/USD, `mode="SELF"` clinic shield & global search)
  - **CAMPAIGN STATUS:** 🎉 **11 of 11 Dashboards 100% Deeper-Deepest Hardened, Local E2E + Chrome WCAG Verified & Live Render Certified!**
- **Keep Tracker Updated Automatically:** Every time another dashboard finishes its 100% Deeper-Deepest Hardening, local E2E, and live Render verification, update BOTH this Section 5 list in `AGENTS.md` AND `dashboardDeepHardeningTracker` in `backend/data/gbs_system_memory_snapshot.json` (plus `SYSTEM_MEMORY_AND_DIAGNOSTIC_REGISTRY.md` & `MASTER_SYSTEM_MEMORY_LEDGER.md`) before finishing the response.

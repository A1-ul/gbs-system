# GBS Universal Dynamic Personalised HD Login Background Engine

**Release:** `v3.2.31` (Feature Commit `afc377e2`, SW Sync `3a6fd6b5`, Memory Sync `4ee709f4`)  
**Production URL:** `https://gbs-system.onrender.com`  
**Contract Version:** `1.0.0`  
**Supported GBS Products:** `GBS_SCHOOL`, `GBS_HOSPITAL`, `GBS_POLICE`, `GBS_EXAM`, `GBS_NETWORK_SECURITY`, `GBS_REAL_ESTATE`, `GBS_COMPANY` (plus extensible future products)

---

## 1. Architecture Overview

The Dynamic Personalised Login Background Engine enables every individual user across all GBS systems and institutions to see their **exact own uploaded or live-camera HD profile photograph** (`<= 1920px`) as an unobstructed login background, while preserving strict multi-tenant isolation, zero pre-authentication PII disclosure, and complete independence from authentication security.

### Composite Isolation Key
Every profile image is uniquely bound to:
```
(productId, tenantId, ownerAccountKey, imageId, imageVersion)
```
- **Never role-keyed:** Two teachers in the same school, two nurses in the same hospital, or two officers with the same role never share an image reference.
- **Multi-tenant disambiguation:** Identical usernames across peer institutions (e.g., `teacher_shared` across School A/B/C or `nurse_ward1` across Hospital A/B/C) resolve safely to `STANDARD` with `requiresTenantContext: true` until the user supplies their Institution Code (`tenantCode` / `tenantId`).
- **Authentication independence:** Missing, corrupted, deleted, or unreachable images degrade silently to the crisp standard HD GBS backdrop (`404` on media fetch) without ever blocking valid login or bypassing invalid credentials.

---

## 2. Database Schema & Reversible Migration

Defined in `backend/prisma/schema.prisma` and ensured idempotently on server boot via `backend/src/core/database/ensureLoginBackgroundTables.js`:

### Tables & Columns
1. **`tenants.allowPersonalisedLoginBackgrounds`** (`BOOLEAN NOT NULL DEFAULT true`): Organisation-wide policy controlled by Headmaster / Admin / Chancellor / Developer.
2. **`users` tracking columns:**
   - `profileImageId` (`TEXT`)
   - `imageVersion` (`INTEGER NOT NULL DEFAULT 0`)
   - `personalisedLoginBackgroundEnabled` (`BOOLEAN NOT NULL DEFAULT true`)
   - `profileImageUpdatedAt` (`TIMESTAMP(3)`)
3. **`user_profile_images`** (`model UserProfileImage`):
   - `id`, `productId`, `tenantId`, `ownerAccountKey` (`UNIQUE`), `userId`, `imageVersion`, `mimeType`, `width`, `height`, `byteSize`, `sha256`, `isApproved`, `hdImageData` (`BYTEA`), `storageRef`, `createdAt`, `updatedAt`.
4. **`product_external_accounts`** (`model ProductExternalAccount`):
   - Persistent multi-product directory for Hospital, Police, Examination, Network Security, Real Estate, Company, and future GBS products (`UNIQUE (productId, tenantId, accountId)`, `UNIQUE (ownerAccountKey)`).

### Performance Functional Indexes (8 B-Tree Indexes)
- `users_lower_email_idx`, `users_lower_username_idx`
- `user_reg_profiles_lower_emp_idx`, `user_reg_profiles_lower_stu_idx`
- `pea_prod_lower_email_idx`, `pea_prod_lower_username_idx`, `pea_prod_lower_staff_idx`, `pea_prod_lower_account_idx`

### Rollback Procedure
To roll back without data loss to existing institutional tables:
1. Disable globally via `PATCH /api/v1/dev-control/login-background/global-settings` (`{ "globalEnabled": false }`) — all portals immediately revert to standard HD GBS backdrops with zero downtime.
2. Optional DDL teardown (if permanently removing the feature): `DROP TABLE IF EXISTS user_profile_images; DROP TABLE IF EXISTS product_external_accounts;` and drop the 5 additive columns on `users` / `tenants`.

---

## 3. API Contracts

### Pre-Authentication Public Endpoints (Zero PII)
| Method | Endpoint | Rate Limit | Response & Headers |
|---|---|---:|---|
| `POST` | `/api/v1/auth/login-background/resolve` | 300 / min / IP | `200 OK`, `Cache-Control: no-store`. Body: `{ mode: "STANDARD" \| "PERSONALISED", productId, mediaUrl, imageVersion, mimeType?, width?, height?, requiresTenantContext, isHdFallback }`. Never leaks name, email, role, or account existence. |
| `GET` | `/api/v1/auth/login-background/media/:token?v=<ver>` | 1,200 / min / IP | `200 OK` (binary HD image) or `304 Not Modified` (`If-None-Match`), `Cache-Control: private, max-age=31536000, immutable`, `ETag`, `X-Content-Type-Options: nosniff`. Returns `403` on tampered/expired/cross-owner token and `404` on deleted/superseded/disabled photo. |
| `GET` | `/api/v1/login-background/adapters/contract` | Standard | `200 OK`, public JSON integration specification (`contractVersion: "1.0.0"`). |

### Authenticated Self-Service Endpoints (`protect`, strict self-ownership body + query validation)
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/v1/profile/login-background` | Authenticated user's own photo status, version, resolution, org policy, and signed preview URL. |
| `PUT` | `/api/v1/profile/login-background/photo` | Upload/replace own HD photo (`data:image/...;base64,...`, `<= 4 MB`, `64px–8192px`); syncs bidirectionally with Digital ID Card & Dashboard avatar. |
| `DELETE` | `/api/v1/profile/login-background/photo` | Remove own photo, invalidate all previous media tokens immediately (`404`), and restore standard GBS backdrop. |
| `PATCH` | `/api/v1/profile/login-background/preference` | Toggle `{ "enabled": true \| false }` for own account only. |

### Organisation Policy & Platform Control Endpoints
| Method | Endpoint | Required Roles |
|---|---|---|
| `GET` / `PATCH` | `/api/v1/tenants/me/login-background-policy` | `SUPER_ADMIN`, `ADMIN`, `HEADMASTER`, `PRINCIPAL`, `CHANCELLOR`, `DEVELOPER` |
| `GET` | `/api/v1/dev-control/login-background/health` | `DEVELOPER` only (live latency P95, LRU bytes/hits, single-flight coalescing, active counts per product) |
| `PATCH` | `/api/v1/dev-control/login-background/global-settings` | `DEVELOPER` only (`{ "globalEnabled": boolean }`) |

### Multi-Product Adapter Endpoints (All 7+ GBS Products)
| Method | Endpoint | Required Roles |
|---|---|---|
| `GET` | `/api/v1/login-background/adapters/products` | `DEVELOPER`, `ADMIN`, `SUPER_ADMIN`, `HEADMASTER`, `PRINCIPAL`, `CHANCELLOR` |
| `POST` | `/api/v1/login-background/adapters/accounts/sync` | Above roles (non-developers strictly confined to own `GBS_SCHOOL` tenant; batch up to 500 accounts with single atomic flush) |
| `PUT` / `DELETE` | `/api/v1/login-background/adapters/accounts/photo` | `DEVELOPER` (or platform adapter service token) |
| `PATCH` | `/api/v1/login-background/adapters/tenants/policy` | Above roles (strict cross-tenant/cross-product `403` guard) |

---

## 4. Security Model & Hardening Summary

1. **Cryptographic Media Tokens:** HMAC-SHA256 signed base64url payloads binding `iid`, `pid`, `tid`, `od` (16-hex SHA-256 owner digest), `v` (version), and `exp` (15-minute TTL), verified with `crypto.timingSafeEqual`.
2. **Content & Polyglot Validation (`imageValidation.util.js`):** Magic-byte enforcement (JPEG `FF D8 FF`, PNG `89 50 4E 47`, WebP `RIFF..WEBP`), real header dimension parsing (`64px–8192px`), `4 MB` limit, executable (`MZ`/`ELF`) and SVG/HTML rejection, plus full-buffer active-content polyglot blocking (`<script`, `</script`, `<?php`, `<svg`, `javascript:`, `onerror=`, `onload=`).
3. **Storage & Path Isolation:** Sharded storage under `backend/data/profile_images/<productId>/<tenantId>/` (never statically served via `express.static`), guarded by `safeResolveStoragePath` path-traversal checks and PostgreSQL `BYTEA` backup for Render container restarts.
4. **Browser & Session Separation:** Account-scoped local avatar keys (`gbs_user_photo_<tenantId>_<email>`), `clearAuthStorage()` purge + `gbs_login_background_reset` event on logout, race-safe `AbortController` + monotonic sequence IDs in `useDynamicLoginBackground.js`, and Service Worker bypass of all `/api/*` requests (`sw.js` `gbs-cache-v2026.42`).
5. **Audit Logging (Section 19):** Records `PROFILE_IMAGE_UPLOAD`, `PROFILE_IMAGE_REPLACE`, `PROFILE_IMAGE_REMOVE`, `LOGIN_BACKGROUND_PREF_CHANGE`, `TENANT_LOGIN_BACKGROUND_POLICY_UPDATE`, `IMAGE_RETRIEVAL_FAILURE`, `UNAUTHORISED_IMAGE_ACCESS`, `TENANT_ISOLATION_VIOLATION`, and `IMAGE_SERVICE_ERROR` via `auditTracker` with zero base64 payload logging.

---

## 5. Integrating Future GBS Products (SDK Guide)

Any new GBS product (e.g., Hospital, Police, Examination, Network Security, Real Estate, or future product) adopts personalised HD login backgrounds in 3 steps without rebuilding backend storage or security:

1. **Sync Accounts** via `POST /api/v1/login-background/adapters/accounts/sync` using the product's `productId`, `tenantId`, `tenantCode`, and unique `accountId` + login identifiers (`email`, `username`, `staffId`).
2. **Sync Profile Photographs** via `PUT /api/v1/login-background/adapters/accounts/photo` (and `DELETE` on removal) whenever a user uploads, captures, or deletes a profile photo in that product.
3. **Wire the Frontend Login Screen** using `frontend/src/utils/gbsLoginBackgroundSdk.js`:
```js
import { createGbsLoginBackgroundClient, GBS_PRODUCTS } from "@/utils/gbsLoginBackgroundSdk";

const bgClient = createGbsLoginBackgroundClient({
  productId: GBS_PRODUCTS.HOSPITAL,
  apiBaseUrl: "https://gbs-system.onrender.com/api/v1"
});

const result = await bgClient.resolve({
  identifier: userInput,
  tenantCode: selectedHospitalCode // required when result.requiresTenantContext === true
});
// Render result.mediaUrl with filter: none when result.mode === "PERSONALISED",
// else display bgClient.getDefaultFallbackImage().
```

---

## 6. Verified Test, Security & Load Benchmark Report

### Local Automated & Live Chrome QA Results
- **Phase 3 Backend Core Suite:** `13 / 13` assertion groups passed (`PHASE3_BACKEND_VERIFICATION_PASS`).
- **Phase 6 Multi-Tenant / 7-Product Suite:** All 7 GBS products, cold-cache reload, colliding identifiers, and cross-tenant `403` blocks passed (`PHASE6_MULTITENANT_VERIFICATION_PASS`).
- **Phase 7 Performance Benchmark (1,200 accounts / 140 HD portraits):**
  - Batch sync: `1,200` accounts in `2,660.1 ms`.
  - Bounded LRU cap: `128 / 128` entries (`5.01 MB / 48 MB`).
  - 200 O(1) HTTP resolutions: `P50 = 19.38 ms`, `P95 = 92.78 ms` (hot server handler `0.30–0.78 ms`).
  - Cold-LRU 50-way concurrent burst: `50/50` `200 OK` in `258.8 ms` (`lruMisses = +1`, `singleFlightCoalesced = +49`).
  - `ETag` / `304 Not Modified` and `Cache-Control: private, max-age=31536000, immutable` verified.
- **Phase 8 Adversarial Security Suite:** `11 / 11` suites passed (`13/13` `401` unauth, `8/8` `403` RBAC, `12/12` `403` body+query IDOR, `10/10` token crypto/expiry/replay, `10/10` malicious/polyglot uploads `400`, path traversal `403`, anti-enumeration parity & 0 PII, auth independence during storage outage, deleted-token `404`, Section 19 zero-base64 audit trail, and `429` rate limit).
- **Phase 9 Multi-Institution Functional Matrix:** `9` organisations (`3` schools, `3` hospitals, `3` other GBS products) and `120` distinct accounts (`90` active HD, `15` no-photo, `15` disabled-pref) — `120/120` verified individually with `0` cross-user/cross-role/cross-tenant mismatches.
- **Phase 9 Progressive Concurrency Load Waves (Measured Single-Node Capacity):**
  - Full HTTP (`resolve` + `media`): `25` (`37.3 full-flows/s`), `50` (`39.7 full-flows/s`), `100` (`39.6 full-flows/s`) — `0` errors, `0` contamination.
  - Single-Node Engine: `250` (`802.8 ops/s`, `P50 = 30.9 ms`), `500` (`399.3 ops/s`, `P50 = 63.0 ms`), `1,000` (`817.4 ops/s`, `P50 = 126.9 ms`, flat `262.6 MB` RSS) — `0` errors, `0` contamination, `0` DB-pool warnings.
  - Storage-Outage Fault Test: `20/20` simultaneous missing-storage requests degraded gracefully to `404` (`0` crashes/`500`s).
  - *Capacity Guidance:* Supporting `10,000` simultaneous concurrent users in production requires horizontal Node.js replicas behind a load balancer + CDN/object storage + PgBouncer pooling.
- **Phase 9 Live Chrome Visual QA (Desktop `1440×900`, Tablet `768×1024`, Mobile `390×844`):** `5 / 5 PASS` — unobstructed `1376×768` HD switching, persistent free-text Institution Code disambiguation on `/login` & `/login/teacher`, `200 OK` on `/profile/login-background` & `/tenants/me/login-background-policy` (`0` HTTP `500`s), clean logout/reload reset, `0px` horizontal overflow, and `0` HTML `title=` tooltips.

### Live Render Production Verification (`https://gbs-system.onrender.com`)
- **`9 / 9` Live HTTPS Checks PASSED:** `/api/v1/health` (`200`), `/api/v1/app-version` (`200`, `index-BkZliNbu.js`, `gbs-cache-v2026.42`), `/` & `/sw.js` (`200`), `/api/v1/login-background/adapters/contract` (`200`, `7/7` products), `/api/v1/auth/login-background/resolve` (`200`, `STANDARD`, `no-store`), `/media/tampered.token` (`403`), `6/6` unauth protected routes (`401`), and live authenticated read-only `/profile/login-background` + `/tenants/me/login-background-policy` (`200`).

# Security Summary

This walkthrough documents the infrastructure audit, security hardening, and decoupling changes completed for **DAR AL TAWHID** to eliminate operational dependence on Base44 and harden authentication, file handling, and audit logging.

- **OTP & Email Verification Hardening**: Removed client-side email verification bypasses (`finalizeDirectVerification`) in `src/components/EmailVerification.jsx` and enforced server-issued `sessionToken` verification across both `EmailVerification.jsx` and `src/pages/VerifyEmail.jsx`. Upgraded `server/otpManager.ts` to use HMAC-SHA256 hashing (`crypto.createHmac`) with constant-time comparison (`crypto.timingSafeEqual`), persisted single-use OTP token replay tracking to disk (`used_otp_tokens.json`), removed cross-user Gmail OAuth token caching and fake OAuth delivery success responses, stopped overwriting existing `process.env` values, and stopped leaking internal mail error details in contact responses.
- **Role & Session Protection**: Updated `src/api/base44Client.js` to block client-side privilege escalation to `role: "admin"` inside `updateMe()`, and blocked unverified email sign-in inside `signInWithVerifiedEmail()` unless verified proof (server `sessionToken` or verified Firebase account match) is present. Stripped `password_hash` from `GET /api/catalog-store/users` responses in `server.ts`.
- **PDF Upload & Path Confinement**: Replaced the dead Base44 upload endpoint in `src/lib/uploadWithProgress.js` with `/api/upload-pdf`, added minimum-size and `%PDF-` header validation on the client, and added `resolveSafePdfPath()` path confinement plus post-write byte-size verification inside `server.ts` (`/api/upload-pdf` and `DELETE /api/book-pdf/:fileId`).
- **Centralized Audit Logging & Admin Visibility**: Added `server/auditLogger.ts` with an append-only JSONL log (`runtime-data/audit_logs.jsonl`, file mode `0600`) and automatic stripping of sensitive keys (`password`, `otp`, `token`, `secret`, `key`, `authorization`, `cookie`, `credential`, `hash`). Exposed admin-only `GET /api/dev/audit-logs` (`Cache-Control: no-store`) and added a live audit log tab in `src/components/dev/DevLogs.jsx`.
- **Legacy URL & Endpoint Cleanup**: Removed all `media.base44.com` asset URLs and `/integration-endpoints/Core/UploadFile` upload targets across `src/lib/gmailService.js`, `src/lib/intelligentReader/sampleUrduBook.js`, `src/lib/intelligentReader/audioEngine.js`, and `src/lib/uploadWithProgress.js`. Existing local `base44` import aliases across 40 files point strictly to the local Firebase/Express adapter in `src/api/base44Client.js`.
- **Server Hardening & Streaming Reliability (Latest Pass)**:
  - Added per-IP rate limiting (`10 / 15 min`) on `/send-contact-message` and `/api/send-contact-message`, bounded TTL cleanup for rate-limit buckets, and proper `windowMs` enforcement in `checkProxyRateLimit`.
  - Short-circuited `guest@local` in `GET /api/auth/sessions` and `POST /api/auth/revoke-sessions` (`Cache-Control: no-store`, empty `sessions: []`) so guest sessions never leak or bloat session storage (capped at `2000`).
  - Capped batch writes on `POST /api/catalog-store/:collection` at `500` items and strictly validated `GITHUB_STORAGE_REPO` format (`owner/repo`).
  - Replaced shell `exec(...)` string interpolation in `getAabSigningFingerprint()` and `/api/download-upload-pem` with shell-free `execFile` / `spawn` pipes and `0600` file permissions.
  - Added `X-Content-Type-Options: nosniff` and a safe raster image content-type allowlist (blocking SVG) on `/api/proxy-image`.
  - Added backpressure (`drain`/`close`) and stream error handlers on `/api/multipart-media`, `/api/book-pdf/:fileId`, and `/api/proxy-pdf`, fixed a block-scoping bug releasing coalesced range waiters on error, and stopped returning raw internal error messages in `502` responses.
  - Fixed the `logAuditEvent` adapter signature passed into the competitions router.
- **Needs Follow-Up (External / Owner Actions)**:
  - Migrate local disk state (`runtime-data/live_catalog_store.json`, `otp_store.json`, `used_otp_tokens.json`, `audit_logs.jsonl`, and `data-export/books_storage/*.pdf`) to permanent Google Cloud / Firebase Storage, Firestore, and Secret Manager before multi-instance Cloud Run scaling.
  - Review and confirm ownership/billing of Firebase project `flutter-ai-playground-7ac8f` before introducing server-side Firebase Admin SDK IAM operations.
  - Review and harden `firestore.rules` before broad public launch (rules pass static ESLint checks cleanly).
  - Plan breaking upgrades for `react-router-dom` (to v7) and `postcss-selector-parser` / `zod` to clear remaining production dependency advisories.
  - Archive or delete unused legacy directories (`base44/` and `backend/`) only after verifying backups in Git.

## PoC Verification

All checks below were executed directly in the workspace against the updated code and running Express server on port `3000`.

### 1. Build, Lint & Security Rules Validation
- `compile_applet` -> **PASS** (`Build succeeded - the applet is compiled`).
- `lint_applet` -> **PASS** (`eslint . --quiet`, 0 errors).
- `npx eslint firestore.rules` -> **PASS** (0 errors, 0 warnings).

### 2. Static Residue Verification
- `grep -rnIE 'finalizeDirectVerification|media\.base44\.com|integration-endpoints/Core/UploadFile|cachedOwnerGmailToken|verifiedViaGoogleOAuth' src server server.ts` -> **PASS** (`CLEAN_NO_MATCHES`).
- `grep -rnIE 'https?://[^"'\'' ]*base44' src server server.ts` -> **PASS** (`NO_BASE44_URLS`).

### 3. Unit Tests (Isolated Temp Directories)
- **`server/auditLogger.ts`**:
  - Logged structured entries with `password`, `otp`, `token`, `secret`, `apiKey`, `password_hash`, `authorization`, and `reason`.
  - **Result**: **PASS** — `reason` retained, all 7 sensitive keys stripped before memory and disk persistence, JSONL file created with mode `600`, and filtering by `event`/`outcome` returned the exact match (`entries: 2, filtered: 1, mode: '600', keysKept: ['reason']`).
- **`server/otpManager.ts`**:
  - Tested signed OTP token creation/verification, wrong OTP rejection, wrong email rejection, expired token rejection, forged token rejection, invalid format (`400`), missing record (`400`), valid single-use acceptance (`200`), replay attack rejection (`400`), disk replay persistence (`runtime-data/used_otp_tokens.json`), and rate limiting after 5 failed attempts (`429`).
  - **Result**: **PASS** (`r1: 400, r2: 400, r3: 200, r4: 400, rateLimit: 429`).

### 4. Live Server Authorization & Health Checks (`http://127.0.0.1:3000`)
- `GET /api/health` -> **HTTP 200** (`ok: true, status: "healthy"`, `smtpConfigured: true`, `devPasswordConfigured: true`, `firebaseConfigured: true`, `storageWritable: true`, `catalogLoaded: true`, `auditLogReady: true`).
- `GET /api/dev/audit-logs` (unauthenticated) -> **HTTP 401** (`Admin authentication required.`).
- `GET /api/catalog-store/users` (unauthenticated) -> **HTTP 401** (`Admin authentication required.`).
- `POST /api/upload-pdf` (unauthenticated) -> **HTTP 401** (`Admin authentication required to upload books.`).
- `DELETE /api/book-pdf/test` (unauthenticated) -> **HTTP 401** (`Admin authentication required to delete books.`).
- `POST /api/catalog-store/books` (unauthenticated) -> **HTTP 401** (`Admin authentication required to modify this collection.`).
- `POST /api/verify-otp` (invalid code) -> **HTTP 400**.
- `runtime-data/audit_logs.jsonl` -> verified mode `600` with recorded `pdf_upload` (denied), `pdf_delete` (denied), `otp_verify` (failure), and `otp_send` (success) entries.

### 5. Data Integrity Preservation
- `runtime-data/live_catalog_store.json`: `books: 4`, `videos: 2`, `video_channels: 1`, `app_settings: 78`, `social_channels: 0`, `deletedIds: 19` (untouched).
- `data-export/*.json`: `Books.json` (4), `Videos.json` (2), `VideoChannels.json` (1), `SocialChannels.json` (0), `AppSettings.json` (78), `Favorites.json` (0) (untouched).
- `data-export/books_storage/pdf_1795399837931_uh0mc.pdf`: `32,481,711` bytes (untouched).

# Security

Single user, no sign-up, no sharing. Obscurity is only the outermost layer; every layer below it
stands on its own.

## Threat model

**Assets:** financial history, balances, receipts and documents, remittance and immigration details.

| Threat                                 | What stops it                                                                                                           |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Strangers finding the app              | Secret subdomain behind a wildcard certificate (not in CT logs), firewall host allow-list, stealth 404                  |
| Credential stuffing / brute force      | No passwords at all. Passkey or TOTP only; Postgres-backed lockout; edge rate limit on `/api/auth`                      |
| Stolen phone                           | Passkey needs Face ID / fingerprint; 30-minute idle lock; sessions can be revoked from another device                   |
| Session theft                          | `HttpOnly; Secure; SameSite=Strict; __Host-` cookie, hashed in the DB, 12 h maximum life, re-auth for sensitive actions |
| XSS                                    | Strict nonce-based CSP (`strict-dynamic`, no inline scripts), React escaping, no third-party scripts                    |
| CSRF                                   | `SameSite=Strict` plus an Origin check on every state-changing request                                                  |
| Leaked `*.vercel.app` or preview URL   | Firewall denies every host but the secret one; Vercel Authentication; the app itself 404s on a wrong host               |
| Preview deployments touching real data | Only `main` deploys; production env vars are Production-only; separate `ledger-dev` database                            |
| Loss of the database                   | Neon point-in-time restore + nightly `age`-encrypted off-site dump + tested restore drill                               |
| My own mistakes                        | Undo on every edit, soft deletes, audit log, backups                                                                    |

## Layers (outside → in)

1. **Hidden host** — only `*.chakradharishiva.xyz` is added to the project, so the certificate log
   shows the wildcard, never the secret name.
2. **Vercel Firewall** — host allow-list, rate limit on `/api/auth`, scanner-path deny.
3. **Vercel Authentication** — Deployment Protection, all deployments.
4. **Stealth proxy** (`src/proxy.ts`, rules in `src/server/proxy-logic.ts`) — wrong host, wrong
   origin or no session → the same bare 404 for every path. The unlock screen lives at a secret path
   and is the only page that answers; it issues a 10-minute pre-auth cookie without which even the
   sign-in API and static assets are 404.
5. **App authentication** — see below.
6. **Data protection** — field-level AES-256-GCM, encrypted receipts in a private store, encrypted
   backups, append-only audit log.

## Authentication

- **First run** needs the one-time `SETUP_TOKEN`. Once setup completes, the setup endpoints return
  404 forever (`user.setup_completed_at`). Delete `SETUP_TOKEN` from Vercel afterwards.
- **Passkeys (WebAuthn)** — user verification required, discoverable credentials, RP ID is the apex
  domain so the secret host is not stored in password managers; the expected origin is the secret
  host only.
- **TOTP** — secret encrypted at rest, ±1 step window, the last accepted step is stored so a code
  can never be replayed (also enforced with a conditional update against races).
- **Recovery codes** — 10 single-use codes, shown once, stored as Argon2id hashes.
- **Sessions** — 256-bit random token; only its SHA-256 is stored. Idle timeout 30 min
  (configurable 5–60), absolute 12 h. The cookie also carries an HMAC so forgeries are rejected
  before any database work.
- **Re-auth** — adding/removing passkeys, changing TOTP, regenerating recovery codes, exports and
  bulk deletes need a passkey/TOTP check within the last 5 minutes.
- **Lockout** — per IP: 5 failures → 15 min, doubling per further 5 (max 24 h). Global: 20 failures
  since the last success → 1 h. Lockouts are written to the audit log.
- **Break-glass** — `pnpm admin:reset-auth` (run locally with the production database URL) clears
  all sign-in methods and prints a new one-time setup token. Data is untouched.

## What is and isn't encrypted in the database

Encrypted per field (AES-256-GCM, key in `APP_ENCRYPTION_KEY`, version prefix for rotation): the TOTP
secret, account nicknames and last-4 digits, transaction notes, document numbers. Receipts are
encrypted before upload.

**Not** field-encrypted: amounts, dates, categories, payee names. They must stay queryable for
budgets, search and reports to be fast. They are still protected by Neon's disk encryption, TLS, and
every access layer above. This is a deliberate trade-off.

## Never stored

Bank usernames, passwords, PINs, CVVs, full card or account numbers (last 4 only).

## Logging

Logs and the audit log never contain amounts, notes, codes, tokens or secrets.

## Review against OWASP ASVS (Level 2) — 2026-11-23

Reviewed by reading the code and by the automated tests named below. "n/a" = does not apply to a
single-user app without passwords.

| Area (ASVS chapter)      | Status | Evidence                                                                                                                                                                                                                                                                       |
| ------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| V1 Architecture          | ✅     | Layered model above; one auth module (`src/server/auth`); pure, tested gate rules (`proxy-logic.ts`)                                                                                                                                                                           |
| V2 Authentication        | ✅     | No passwords. WebAuthn with user verification; TOTP with replay protection; Argon2id recovery codes; lockout 5/15 min with back-off and a global lock; setup token is single-use — `auth-flow.test.ts`, `totp.test.ts`, `ratelimit.test.ts`, `auth.spec.ts`                    |
| V3 Session management    | ✅     | 256-bit random tokens, stored hashed; `__Host-` cookie, HttpOnly, Secure, SameSite=Strict; 30 min idle / 12 h absolute; server-side revocation on lock; re-auth for sensitive actions — `auth-flow.test.ts`, `session.test.ts`                                                 |
| V4 Access control        | ✅     | Every page calls `requireSession()`, every Server Action `requireSessionForAction()` / `requireFreshAuth()`, every API route checks the session or the job secret (audited 2026-11-23: 46 actions, 6 routes, all guarded). Anything else is a bare 404 — `proxy-logic.test.ts` |
| V5 Validation & encoding | ✅     | Zod on every server input; Drizzle parameterised queries only; React escaping; CSV export neutralises formula cells — `receipts.test.ts`                                                                                                                                       |
| V6 Cryptography          | ✅     | AES-256-GCM with random 96-bit IVs and key versions; HMAC-SHA256 with purpose separation; constant-time comparisons; Node's CSPRNG — `crypto.test.ts`                                                                                                                          |
| V7 Errors & logging      | ✅     | No stack traces or framework names shown; nothing is written to logs by the app; the audit log holds actions only, never amounts, notes, codes or tokens                                                                                                                       |
| V8 Data protection       | ✅     | Field encryption for names, last-4, notes, document numbers; receipts encrypted before storage; `Cache-Control: no-store` on every page and file; service worker never caches pages or data                                                                                    |
| V9 Communication         | ✅     | HTTPS only (Vercel), HSTS 2 years incl. subdomains                                                                                                                                                                                                                             |
| V10 Malicious code       | ✅     | Lockfile committed; `pnpm audit` in CI (a transitive zod advisory was fixed with an override); gitleaks on every commit and in CI; no third-party scripts at runtime                                                                                                           |
| V11 Business logic       | ✅     | Split totals, transfer pairs and budget maths enforced server-side inside DB transactions; idempotent imports, jobs and offline sync                                                                                                                                           |
| V12 Files                | ✅     | Type from magic bytes (jpeg/png/webp/heic/pdf), 4 MB cap, images re-encoded (EXIF/GPS stripped), random names, served with `nosniff` and a sandboxed CSP — `receipts.test.ts`, `transfer.spec.ts`                                                                              |
| V13 API                  | ✅     | Origin check on every state-changing request; JSON body size cap on auth endpoints; unknown routes and methods → 404                                                                                                                                                           |
| V14 Configuration        | ✅     | Strict nonce CSP with `strict-dynamic`, no `unsafe-inline`/`unsafe-eval` in production; `frame-ancestors 'none'`; COOP/CORP same-origin; Permissions-Policy; no `X-Powered-By`; source maps off — `auth.spec.ts`, `pnpm check:headers`                                         |

### Known limitations (accepted)

- **Amounts, dates, payees and categories are not field-encrypted** (see above) — they rely on Neon's
  encryption at rest and on access control.
- **Offline queue:** a handful of unsynced entries sit in the browser's storage in plain text until synced.
- **Global lockout can be triggered by anyone who reaches the sign-in API** — which requires passing
  the hidden host, the Vercel login and knowing the unlock path first. Recovery: wait an hour, or the
  break-glass script.
- **Passkey RP ID is the apex domain**, so a passkey could technically be offered to any subdomain of
  `chakradharishiva.xyz`; the server only accepts assertions for the exact secret origin.
- **`style-src-attr 'unsafe-inline'`** is allowed because charts and animations set inline style
  attributes; inline `<style>` and all scripts still need the per-request nonce.
- **Not verifiable before deployment (M2):** Vercel Firewall rules, Deployment Protection, the wildcard
  certificate / CT-log check, and the installed-PWA behaviour on iOS.

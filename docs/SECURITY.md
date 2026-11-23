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

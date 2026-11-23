# Progress

## Done

- **M0 — Project setup.** Next.js 16 + TypeScript strict, Tailwind v4 tokens, Vitest, Playwright,
  Drizzle/PGlite, gitleaks pre-commit hook, GitHub Actions CI.
- **M1 — Auth & security core.** Setup-token wizard, passkeys, TOTP, recovery codes, sessions with
  re-auth, lockout, audit log, stealth proxy with CSP nonces, job-endpoint secret, privacy mode,
  auto-lock, Security settings. 88 unit/integration tests, 20 browser tests.
- **M3 — Accounts & transactions.** Money maths in integer minor units, accounts (encrypted names and
  last-4), default categories, payees that learn their category, transactions with splits, tags and
  status, linked transfers (incl. cross-currency), search with filters, bulk edit, undo, history,
  reconciliation, category settings.

## Next

- **M4 — Daily check-in, quick-add & PWA** (M2 is waiting on Shiva; development continues locally).

## Blockers

- **M2 (first deployment)** needs Shiva: Vercel login, Neon, Namecheap DNS. Guide: `docs/DEPLOY.md`.

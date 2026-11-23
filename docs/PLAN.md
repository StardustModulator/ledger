# Ledger — build plan

The full specification lives in [PROMPT.md](./PROMPT.md). This file tracks milestones.
Each milestone ends with: lint + type-check + tests green → `docs/PROGRESS.md` updated → commit → push.

Legend: `[x]` done · `[ ]` to do · 👤 needs Shiva (a dashboard click, a login, a phone).

## M0 — Project setup

- [x] Private GitHub repo, Next.js 16 (App Router) + TypeScript strict + pnpm
- [x] Tailwind v4 design tokens (dark default + light), UI primitives
- [x] ESLint, Prettier, Vitest, Playwright
- [x] Drizzle + Postgres (PGlite for local dev and tests, Neon in production)
- [x] gitleaks pre-commit hook (lefthook), GitHub Actions CI (lint, typecheck, test, build, audit)
- [x] `.env.example`, `vercel.json`, `docs/`

## M1 — Auth & security core

- [x] Setup-token wizard (one-time, locks permanently)
- [x] Passkeys (WebAuthn), TOTP, recovery codes (Argon2id)
- [x] Sessions (hashed tokens, idle + absolute timeouts), re-auth for sensitive actions
- [x] Postgres-backed rate limiting and lockout, audit log
- [x] Security headers + CSP nonces, stealth proxy (host allow-list, secret unlock path, 404 otherwise)
- [x] Job endpoint secret check, noindex everywhere, privacy blur, auto-lock
- [x] Unit tests + Playwright E2E with a virtual authenticator, header check script

## M2 — First deployment 👤

Everything here needs your accounts; the step-by-step guide is [DEPLOY.md](./DEPLOY.md).

- [ ] 👤 Back up Namecheap DNS records; choose DNS option A or B
- [ ] 👤 `vercel login`; new Vercel project `ledger` (region `iad1`, only `main` deploys)
- [ ] 👤 Neon prod database + `ledger-dev` + read-only backup role
- [ ] 👤 Private Blob stores `ledger-receipts` and `ledger-backups`
- [ ] 👤 Production env vars (Sensitive), run migrations
- [ ] 👤 Wildcard domain `*.chakradharishiva.xyz` only; Deployment Protection; Firewall rules
- [ ] 👤 GitHub Actions secrets, `age` key pair, first run of jobs + backup
- [ ] 👤 First-run wizard on the real URL, remove `SETUP_TOKEN`, install PWA

## M3 — Accounts & transactions

- [x] Accounts, institutions, categories (seeded), payees
- [x] Transactions with splits, tags, status; transfers; search & filters; undo; history

## M4 — Daily check-in, quick-add & PWA

- [x] Today screen, quick-add sheet + keypad, natural-language parser, suggestions, streaks
- [x] PWA manifest, icons, service worker, offline queue, optional web-push reminder

## M5 — Budgets, recurring, rules, goals

- [x] Zero-based and limit modes, rollover, assign/move money
- [x] Recurring schedules + detection, rules engine with learned suggestions, goals

## M6 — Multi-currency & FX

- [x] Daily FX (Frankfurter) with cache + manual override, base-currency switch
- [x] Cross-currency transfers, net worth in USD/INR/native, number formatting

## M7 — Import / export / receipts / backups UI

- [x] CSV wizard with bank profiles, duplicate detection, undo import; OFX; PDF (experimental)
- [x] JSON/CSV export (re-auth), encrypted receipts, backup status + download

## M8 — Reports, net worth, runway

- [x] Spending, cash flow, Sankey, net worth, runway, currency & remittance cost; period selector

## M9 — F-1 Hub

- [x] Tuition, I-20 funds, remittances with LRS/TCS, work hours, paystubs, documents, credit builder, tax pack, India side, rules config

## M10 — Hardening & polish

- [x] ASVS L2 review, dependency audit, a11y + performance pass, runbook, user guide

### Left for after deployment (needs the live site)

- [ ] 👤 "Used daily for 3 days with no blockers"
- [ ] 👤 Restore drill from a real `ledger-backups` file (the drill itself is tested locally)
- [ ] 👤 Installed PWA on iPhone: Face ID unlock, push reminder

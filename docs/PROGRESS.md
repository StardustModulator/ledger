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
- **M4 — Daily check-in, quick-add & PWA.** Keypad-first quick-add sheet with one-tap suggestions,
  natural text entry ("chai 40", "uber 14.5 visa"), Today screen with month spend in the base
  currency, attention cards, streaks and "Nothing else today", installable PWA (manifest, icons,
  service worker), offline queue with an offline capture page, optional daily push reminder.
  Exchange-rate backend (Frankfurter, cached daily, lazy fallback job) landed early because Today needs it.
- **M5 — Budgets, recurring, rules, goals.** Zero-based ("ready to assign") and limits modes with
  per-category rollover, assign / move money / copy last month (all undoable), recurring items with an
  RRULE subset that post as pending when due, detection of recurring payments from history, a rules
  engine with learned suggestions, goals with monthly amount needed. Today now shows left-to-spend,
  bills due soon and tight budget categories.
- **M6 — Multi-currency & FX.** Daily ECB rates with previous-business-day lookup, manual rates (per
  day and per transaction), base-currency switch that never rewrites stored data, net worth in
  USD / INR / native with a split by currency, profile and exchange-rate settings.
- **M7 — Import / export / receipts / backups.** Statement import (CSV with nine built-in bank layouts
  and saved custom ones, OFX/QFX, experimental PDF) with duplicate detection and whole-import undo;
  CSV / JSON / age-encrypted exports behind re-auth; encrypted receipts with EXIF stripping; hourly job
  and nightly backup workflows; restore drill tested locally; Data & backups page.
- **M8 — Reports.** Spending by category (donut + table), budget vs actual, top payees, daily heat
  map, cash flow by month, Sankey, net-worth trend, burn rate & runway, spending by currency and the
  cost of cross-currency transfers vs mid-market. Periods: month, semester, academic year, Indian FY,
  US tax year. Every chart has a table view, CSV export and print-to-PDF. (The Lighthouse check is
  part of M10.)

## Next

- **M9 — F-1 Hub**, then **M10 — Hardening & polish**.

## Blockers

- **M2 (first deployment)** needs Shiva: Vercel login, Neon, Namecheap DNS. Guide: `docs/DEPLOY.md`.
- Testing the installed PWA on a real iPhone (Face ID, push) can only happen after M2.
- The GitHub workflows (`jobs.yml`, `backup.yml`) skip themselves until their secrets exist (DEPLOY §15).

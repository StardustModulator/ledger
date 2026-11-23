# Progress

_Last updated 2026-11-23._

## Done

- **M0 — Project setup.** Next.js 16 + TypeScript strict, Tailwind v4, Vitest, Playwright, Drizzle/PGlite,
  gitleaks pre-commit hook, GitHub Actions CI.
- **M1 — Auth & security core.** Setup-token wizard, passkeys, TOTP, recovery codes, sessions with re-auth,
  lockout, audit log, stealth proxy with CSP nonces, privacy mode, auto-lock.
- **M3 — Accounts & transactions.** Splits, tags, transfers (incl. cross-currency), search, bulk edit, undo,
  history, reconciliation.
- **M4 — Daily check-in, quick-add & PWA.** Keypad, typed entries ("chai 40"), streaks, offline queue,
  optional push reminder.
- **M5 — Budgets, recurring, rules, goals.**
- **M6 — Multi-currency & FX.** Daily ECB rates, manual rates, base-currency switch, net worth in USD/INR.
- **M7 — Import / export / receipts / backups.** Statement import, encrypted receipts, exports behind
  re-auth, hourly job + nightly backup workflows, restore drill tested locally.
- **M8 — Reports.** Spending, cash flow, Sankey, net worth, runway, currencies; every chart with a table,
  CSV and print.
- **M9 — F-1 Hub.** Tuition, I-20 funds, remittances with LRS/TCS, work hours, paychecks (FICA flag),
  documents & dates, credit builder, tax season pack (CSV + print), editable rules with "last verified".
- **M10 — Hardening & polish.** ASVS L2 review (`SECURITY.md`), dependency audit clean, accessibility scans
  (axe) of 30 screens in both themes, Lighthouse mobile 99–100 performance / 100 accessibility, command
  palette and keyboard shortcuts, error pages, runbook, user guide.

Checks at this point: 577 unit/integration tests, 68 browser tests, lint, type-check and audit all green.

## Next (needs Shiva)

- **M2 — First deployment.** Follow `docs/DEPLOY.md` from the top; it pauses at every dashboard step.
  Roughly: back up Namecheap DNS → choose DNS option A or B → `vercel login` → new Vercel project →
  Neon databases → Blob stores → secrets → migrate → wildcard domain → Deployment Protection → Firewall →
  first-run wizard → GitHub secrets for jobs and backups (§15).

## Blockers / cannot be verified before M2

- Vercel Firewall rules, Deployment Protection, wildcard certificate and the crt.sh check.
- The GitHub workflows `jobs.yml` and `backup.yml` (they skip themselves until their secrets exist) and the
  real Blob calls.
- The installed PWA on a real iPhone (Face ID, whether Vercel Authentication disturbs it, push).
- HEIC receipts depend on the server's image library; if one fails the app asks for JPEG.

# Build Prompt: "Ledger" — My Private Personal-Finance Web App (Vercel + Namecheap edition)

> Paste this whole file into Claude Code as your first message (or save it as `docs/PROMPT.md` in an empty folder and tell Claude Code: "Read docs/PROMPT.md and start").
> Replace `<YOUR_GITHUB_USERNAME>` and `<YOUR_EMAIL>` when Claude Code asks.

---

## 0. Who you are and what we're building

You are my senior full-stack engineer, security engineer and product designer, working inside Claude Code on my computer. I am **Shiva Karri**, an Indian student (Telangana) moving to Baltimore in **January 2027** to do an **MSE in Robotics at Johns Hopkins University** on an **F-1 visa**. I'm **not an experienced developer**, so you must do the work end to end, explain each step in plain English, and tell me exactly what to click or type whenever something needs me (accounts, DNS, logins).

**Goal:** a private, beautiful, fast web app (installable on my phone as a PWA) where I log in every day and track **every rupee and dollar** I spend, earn, move or own: my Indian bank accounts (INR), my new US accounts (USD), cash, cards, remittances, tuition, and on-campus job income. It runs on a **hard-to-guess subdomain of my domain `chakradharishiva.xyz`** and **only I can get in** (Vercel Authentication as an outer gate + passkey + authenticator-app TOTP inside the app).

**My setup today:** the domain `chakradharishiva.xyz` is registered at **Namecheap**; my existing website is deployed on **Vercel**. I am **not** using Cloudflare. This finance app must be a **separate Vercel project** from my existing site (so its protection settings, env vars and database never touch the public site).

**Single user. No sign-up page. No sharing. No ads, no analytics, no third-party trackers.**

My details (ask me for these when you need them, don't guess):
- Domain: `chakradharishiva.xyz` (registrar: Namecheap; site hosted on Vercel)
- Secret subdomain: you will generate one (see §3.2)
- GitHub username: `<YOUR_GITHUB_USERNAME>` — repo must be **private**
- My email (for Vercel account / alerts): `<YOUR_EMAIL>`
- Base currency: default **USD**, switchable to INR any time

---

## 1. How you must work (rules for Claude Code)

1. **Plan first.** Before writing code, create `docs/PLAN.md` (milestones from §8 with checkboxes) and `docs/DECISIONS.md` (short notes on every important choice). Show me the plan and wait for "go".
2. **Work milestone by milestone.** At the end of each milestone: run lint, type-check and all tests; fix failures; update `docs/PROGRESS.md` (done / next / blockers); **commit** with a clear message (Conventional Commits, e.g. `feat(transactions): quick-add sheet`); **push** to my private GitHub repo (which auto-deploys to Vercel from `main`); then give me a 5-line summary and what I should try.
3. **Tests are part of "done".** Unit tests (Vitest) for all money math, currency conversion, budgeting, import parsers, auth logic and F-1 rules. End-to-end tests (Playwright) for the main flows. Never mark a milestone done with failing tests, and never push failing code to `main` (it deploys to production).
4. **Never commit secrets.** Use `.env.local` (git-ignored) locally and **Vercel Environment Variables** (marked *Sensitive*) in production; commit only `.env.example`. Add a pre-commit secret scan (e.g. `gitleaks` via `lefthook`). If you ever spot a secret in git history, stop and tell me.
5. **Ask before anything destructive or costly:** deleting files/data, rewriting git history, force-pushing, dropping tables, running migrations on production, changing DNS or nameservers, changing Vercel protection/firewall settings, or anything that spends money. Explain what will happen and wait for my "yes".
6. **Explain like I'm smart but new.** When I must do something (Namecheap/Vercel dashboard clicks, scanning a QR code), give numbered steps with exact button names, and tell me what I should see when it worked. Prefer the Vercel CLI (`vercel`) for things you can do yourself after I log in.
7. **Keep it small and finished.** Prefer fewer, polished features over many half-done ones. No dead code, no placeholder screens in production.
8. **Accessibility and performance matter:** WCAG AA contrast, keyboard navigation, screen-reader labels, Lighthouse ≥ 95 on mobile.
9. **Pace for usage limits.** If you're near a Claude usage limit, finish the current small task, commit, write where you stopped in `docs/PROGRESS.md`, and stop cleanly.
10. **Rules and tax numbers are configurable, not hard-coded.** Put all limits/rates (LRS, TCS, work hours, standard deduction, sales tax, tuition) in a `rules` config table with a "last verified" date, and show a gentle banner in the app if a rule is older than 12 months. Tax/visa logic is **informational only** — the app should say "verify with JHU OIS / a tax professional" next to anything legal.
11. **Verify platform facts.** Vercel features and plan limits change. Before relying on one (Deployment Protection scopes, Firewall rule counts, Schedules/Cron limits, Blob/Neon free tiers), check the current Vercel/Neon docs (`npx vercel@latest docs search "<topic>"`) and note what you found in `DECISIONS.md`.

---

## 2. Product spec

### 2.1 Core concepts
- **Accounts:** type (checking, savings, credit card, cash, wallet/UPI, forex card, investment/FD, loan, asset, liability), currency (INR/USD/other), institution, last-4 digits only, opening balance + date, credit limit (cards), statement day and due day (cards), interest rate (FD/loan), "on budget" vs "tracking only", archived flag, colour/icon.
- **Transactions:** date, amount, payee/merchant, category, account, notes, tags, receipt(s), status (pending/cleared/reconciled), split lines (one payment, several categories), optional **original foreign amount + currency** (e.g. a USD card swipe in INR account), location (optional, off by default).
- **Transfers:** a linked pair between two accounts (never counted as income or spending). Cross-currency transfers store both amounts → effective exchange rate.
- **Income:** salary/stipend (on-campus job), family support, freelance, interest, refunds, scholarships — each with its own category so tax reports work.
- **Categories:** two-level groups (e.g. *Housing → Rent, Utilities (BGE), Internet*). Sensible defaults for Baltimore student life (see §2.6), fully editable, archive instead of delete.
- **Payees & rules:** auto-categorise by payee/description matching (like Actual Budget / Firefly III rules): "if description contains `SAFEWAY` → Groceries". The app learns: when I re-categorise a payee twice, offer to create a rule.
- **Budgets:** monthly, per category, in base currency. Support **zero-based "give every dollar a job"** (YNAB-style: money available to assign = income − assigned) *and* a simple "spending limit" mode; I pick in settings. Rollover of unused/overspent amounts per category. Clear colours: on track / close / over.
- **Recurring items:** rent, phone, subscriptions, insurance, tuition instalments, salary. Schedule (monthly/weekly/semester/custom), amount (fixed or estimated), auto-create as "upcoming" and remind me; detect likely recurring payments from history and suggest them.
- **Goals / sinking funds:** target amount + date (e.g. "Spring 2027 tuition", "Winter jacket", "Emergency fund 3 months", "Flight home Dec 2027"); show monthly amount needed and progress.
- **Net worth:** all assets − liabilities, converted to base currency at the date's rate; trend chart; split by currency (INR vs USD) and by country.
- **Reconciliation:** enter the bank's statement balance → app shows the difference and helps find missing items; mark as reconciled.
- **Search & filters:** instant search across payee, notes, amount (`>500`, `=12.99`), category, tag, account, date range, currency; saved filters.
- **Receipts:** attach photos/PDFs from the phone camera; compressed, stored privately, encrypted at rest; thumbnail on the transaction.
- **Audit/undo:** every edit is undoable for 10 seconds (toast with Undo) and recorded in history.

### 2.2 The daily check-in (must take < 60 seconds)
This is the heart of the app. When I open it:
1. Unlock with **passkey (Face ID / fingerprint)** — one tap.
2. **Today screen** shows: money left to spend this month (big number), today's spend, a streak counter, and anything needing attention (uncategorised imports, bills due in 3 days, budget categories over 90%).
3. Big **"+ Add"** button opens a bottom sheet with a **numeric keypad first**, then one-tap chips for my most-used payees/categories (smart suggestions by time of day and location of last use), account defaulting to the last one used, currency following the account.
4. **Natural quick-add text** box: typing `chai 40` → ₹40, Food › Snacks, Cash INR; `uber 14.5 visa` → $14.50, Transport › Rideshare, Visa card. Parse locally with simple rules (no AI service needed).
5. **"Nothing else today"** button closes the day, bumps the streak, and shows a small celebration (confetti-lite, respectful of reduced-motion).
6. Optional daily reminder at a time I choose (web push for the installed PWA; email fallback optional and off by default).

### 2.3 Reports & charts
- Spending by category (donut + table), month over month (bars), income vs expenses (cash flow), **Sankey** income → categories, budget vs actual, top payees, daily spending heat-map calendar.
- **Burn rate & runway:** average monthly spend → "your funds last until <month year>", compared with my graduation date.
- **INR vs USD view:** how much I spent in each currency and the cost of my remittances (fees + exchange-rate spread vs mid-market).
- Every chart has a table view and CSV export. All periods selectable (month, semester, academic year, Indian FY Apr–Mar, US calendar/tax year Jan–Dec).

### 2.4 F-1 Student module ("F-1 Hub")
Informational helpers, each with a "verify with JHU OIS / tax professional" note:
- **Tuition & fees tracker:** semester bills (seed defaults from JHU WSE 2026-27: tuition $34,335/semester, non-resident fee $3,434/semester, matriculation fee $500 one-time, student health insurance ~$3,292–3,624/year — all editable, "verify against your SIS bill"), due dates, payments made, outstanding balance, how each was paid (wire, Flywire/other, card).
- **I-20 proof of funds:** enter the I-20's estimated expenses and listed funding sources (personal, family sponsor, loan, scholarship). Show "funds available vs required" using live balances of linked accounts; store references to supporting documents (bank letters, loan sanction) with issue dates; remind me before travel/visa renewal to refresh them.
- **Remittance log (India → US) with LRS/TCS tracking:**
  - Fields: date, remitter (me or a parent — **TCS and the LRS limit go by the remitter's PAN**), purpose (education / maintenance / other), source of funds (education loan from a specified financial institution vs self-funded), INR debited, USD received, bank/provider (e.g. HDFC, SBI, Wise, Flywire), fees, GST, TCS collected, mid-market rate on that date → **effective rate and total cost %**.
  - Per remitter per **Indian financial year (Apr–Mar)**: running total vs **LRS ceiling USD 250,000** and vs the **₹10 lakh TCS-free threshold**. Current rules (from 1 Apr 2026, Finance Act 2026): education funded by a loan from a specified financial institution → **nil TCS**; self-funded education or medical → **nil up to ₹10 lakh, 2% above**; most other purposes → **20% above ₹10 lakh**. The ₹10 lakh threshold is **cumulative across all purposes and banks** for that PAN. Show estimated TCS before I send, and a "TCS to claim back in ITR" total (TCS is credited against Indian income tax when the remitter files their ITR).
- **Work-hour log:** on-campus job hours per week. F-1 on-campus work is limited to **20 hours/week while school is in session** (full-time allowed during official breaks). Warn at 18 h, block-style red alert above 20 h; academic-calendar aware (I enter session/break dates). Off-campus work needs CPT/OPT authorisation — the app only lets me log off-campus income if I've entered an authorisation with dates.
- **Paycheck checker:** log each paystub (gross, federal, Maryland state, local, FICA). Flag if **FICA (Social Security/Medicare) was withheld** — nonresident F-1 students are generally exempt, so this is a common payroll error to ask about.
- **Status & document timeline:** passport expiry, visa expiry, I-20 end date, travel signature date, SSN (needed once I get an on-campus job; ITIN only if needed for tax without SSN), CPT eligibility (usually after one academic year), OPT window (apply from 90 days before to 60 days after programme end) — reminders, no immigration advice.
- **US credit builder:** secured card tracker — statement date vs due date, utilisation % (aim < 10–30%), "pay in full" reminder, credit score log by month, card upgrade/graduation note.
- **Tax season pack (US):** for each calendar year: did I have US wages? → checklist: **Form 8843** (every nonresident F-1, even with zero income; due June 15 if no wages), **Form 1040-NR** if there was taxable US income (due April 15 if wages), W-2 / 1042-S received checkboxes, **India–US treaty Article 21**: (1) money from India for maintenance/education isn't US-taxable; (2) Indian students may claim the **standard deduction** (2026: $16,100 — configurable), Maryland state return reminder, suggestion to use the tax software JHU provides (e.g. Sprintax if offered). Export: income by type, withholding totals, days-in-US counter (from my entry/exit log), treaty notes → PDF + CSV.
- **India side:** reminders to tell my Indian banks about my change of residence (resident savings accounts typically need converting to NRO under FEMA — "confirm with your bank"), Indian interest income per FY (for ITR), FD maturity dates, and a 5-calendar-year counter showing when I'd stop being an "exempt individual" in the US (when FBAR/FATCA rules would start to matter).

### 2.5 Import, export & backups
- **CSV import** with a column-mapping wizard, saved per-bank profiles (HDFC, SBI, ICICI, Axis, Kotak; Chase, Bank of America, Capital One, Discover, etc.), date-format and amount-sign detection, **duplicate detection** (same date ± 2 days + amount + similar payee), preview before commit, and undo of a whole import.
- **PDF statement import (best-effort):** extract text with `pdfjs-dist` and parse with per-bank parsers; always show a review screen. Mark as experimental.
- **OFX/QFX import** if cheap to add.
- **Export:** full CSV per table, a single JSON backup of everything, and per-report CSV/PDF.
- **Backups:** Neon point-in-time restore + nightly `age`-encrypted database dump and receipt archive to private storage (see §3.6); one-click "download encrypted backup" in settings; documented, tested **restore** command.
- **No bank passwords, ever.** The app never asks for or stores bank usernames, passwords, PINs, CVVs, full card numbers or full account numbers (last 4 only). Optional later: **SimpleFIN Bridge** (cheap, read-only, US banks) or **Plaid** for US account sync, behind a feature flag. India's **Account Aggregator** framework requires a regulated FIU licence, so it's out of scope; use statement imports for Indian banks.

### 2.6 Default categories (editable)
- **Housing:** Rent, Security deposit, Renters insurance, Utilities (BGE electric/gas), Water, Internet, Furniture & setup
- **Food:** Groceries, Eating out, Coffee/snacks, Campus dining
- **Transport:** MTA/transit, JHU shuttle, Rideshare, Bike/scooter, Flights, Car (if any)
- **Education:** Tuition, Non-resident fee, Matriculation, Books & supplies, Software, Lab/robotics parts, Application/exam fees
- **Health:** Student health insurance, Pharmacy, Doctor/dental/vision
- **Personal:** Phone plan, Clothing (incl. winter gear), Haircuts, Toiletries, Gifts, Entertainment, Subscriptions
- **Visa & admin:** SEVIS, Visa fee, Documents/notary, Shipping
- **Money:** Bank fees, Forex/remittance fees, TCS (recoverable — tracked separately, not as spending), Interest paid
- **India:** Family, Indian subscriptions, Indian phone, EMI
- **Income:** On-campus job, CPT/OPT wages, Family support, Scholarship, Freelance, Interest, Refunds, Prize money
- Sales tax note: Maryland charges sales tax (6% standard, at time of writing) — store totals as paid; optional "tax" split line.

---

## 3. Security architecture (layered — obscurity is only the outer layer)

### 3.1 Threat model (write it into `docs/SECURITY.md`)
Protect against: strangers finding the app, credential stuffing/brute force, stolen phone, session theft, XSS/CSRF, a leaked `*.vercel.app` or preview URL, preview deployments touching real data, loss of the database, and my own mistakes (accidental deletes). Assets: financial history, balances, documents.

Layers, outside → in:
1. **Hidden host** (secret subdomain behind a wildcard certificate, so the name isn't in public certificate logs).
2. **Vercel Firewall** custom rule: anything that isn't the secret host is denied at the edge.
3. **Vercel Authentication** (Deployment Protection, scope *All Deployments*): only my logged-in Vercel account gets through — on the custom domain, `*.vercel.app` URLs and previews.
4. **App "stealth" middleware:** unknown host or no session → plain 404, as if nothing exists.
5. **App authentication:** passkey or TOTP, recovery codes, short sessions, re-auth for sensitive actions.
6. **Data protection:** field-level encryption, private Blob storage, encrypted backups, audit log.

### 3.2 Layer 1 — Hidden subdomain and Certificate Transparency (CT)

**The problem.** Every publicly trusted TLS certificate is published in Certificate Transparency logs (searchable on crt.sh). If I add `q7m3x9vk2t.chakradharishiva.xyz` to a Vercel project as a normal domain (a CNAME at Namecheap), Vercel issues a Let's Encrypt certificate **for that exact name**, and anyone searching crt.sh for `chakradharishiva.xyz` sees it within minutes.

**The fix: a wildcard domain.** If the project instead has the wildcard domain `*.chakradharishiva.xyz`, Vercel issues **one wildcard certificate** that covers every first-level subdomain, so the log shows only `*.chakradharishiva.xyz`, not my secret name. Vercel can only issue and renew wildcard certificates through a DNS challenge, so it needs either **Vercel's nameservers** or a **delegated `_acme-challenge` record**. Rules:
- The secret name must be **one level deep** (`abc.chakradharishiva.xyz`, not `abc.def.chakradharishiva.xyz`).
- **Never add the secret hostname itself as a separate domain** in Vercel, and never create a certificate for it anywhere else (e.g. on another host). Only the wildcard is added; the app decides which host it serves.
- Generate the label randomly: ≥ 10 lowercase letters/digits, no words ("money", "bank", "finance", "admin", "vault"). Example shape: `q7m3x9vk2t`.
- Bonus: with a wildcard DNS record, **every** subdomain resolves, so DNS brute-forcing reveals nothing — the firewall denies every name except mine.

**Option A — Move DNS to Vercel (PRIMARY, Vercel's recommended method).**
- At Namecheap: Domain List → Manage → Nameservers → **Custom DNS** → `ns1.vercel-dns.com`, `ns2.vercel-dns.com` → ✓ save once, then wait (usually 30–90 min, up to 48 h).
- **Before switching**, export/screenshot every record in Namecheap → Advanced DNS (A/CNAME for the existing site, `www`, **MX**, **TXT/SPF/DKIM/DMARC**, verification records, any other subdomains) and recreate them in Vercel → Domains → `chakradharishiva.xyz` → DNS Records. Records left only at Namecheap stop working once the nameservers change.
- **Email warning:** Namecheap's free **email forwarding** only works with Namecheap's own DNS. If I use it, it will stop after the switch — either recreate my mail provider's MX records in Vercel DNS, move to another forwarder, or choose Option B.
- My existing site keeps its exact domains (`chakradharishiva.xyz`, `www`) in its own project; the finance project gets only `*.chakradharishiva.xyz`. Vercel routes exact domains ahead of the wildcard — **verify** that apex and `www` still load the old site after setup.

**Option B — Keep Namecheap DNS, delegate only certificate validation (fallback).**
- Use this if I don't want to move nameservers (e.g. I rely on Namecheap email forwarding).
- In Vercel: add `*.chakradharishiva.xyz` to the finance project; on the team Domains page select `chakradharishiva.xyz` → DNS Records → **Enable Vercel DNS**, but keep Namecheap as nameservers.
- At Namecheap → Advanced DNS add: `NS` record host `_acme-challenge` → `ns1.vercel-dns.com.` and another → `ns2.vercel-dns.com.`; plus a wildcard `CNAME` host `*` → `cname.vercel-dns-0.com.` (use the exact value Vercel shows). Keep the NS records forever so renewals work. (If Namecheap's UI won't accept NS records for a subdomain, tell me and we use Option A.)
- Vercel's docs warn this delegation blocks other providers from issuing certs via the same challenge name — fine for me, since only Vercel serves this domain.

**Option C — Plain CNAME for the secret name (not recommended).** Simplest, but the name becomes public in CT logs within minutes. Only acceptable if I decide to rely purely on layers 2–6. Record the choice in `DECISIONS.md`.

**Also, in all options:** `robots.txt` → `Disallow: /`; `<meta name="robots" content="noindex,nofollow">` and `X-Robots-Tag: noindex, nofollow, noarchive` on every response; `Referrer-Policy: no-referrer`; never put the URL in public repos, link previews, emails to others or browser sync on shared devices.

### 3.3 Layer 2 — Vercel Firewall (free on Hobby)
Hobby allows **3 custom rules per project**, and **one** of them may be a rate-limit rule (fixed window, keyed by IP/JA4; 1M allowed requests included). Use them like this:
1. **Host allow-list:** *If Hostname does not equal `<secret>.chakradharishiva.xyz` → Deny.* This blocks random wildcard subdomains and the project's `*.vercel.app` production/deployment URLs at the edge. (Previews become unreachable too — that's intended; preview testing happens locally, see §3.7.)
2. **Rate limit auth:** *If Path starts with `/api/auth` → Rate limit 10 requests / 60 s per IP → 429.*
3. **Block obvious scanners:** *If Path matches `/wp-|\.php$|/\.env|/\.git` → Deny.*
Firewall-denied traffic doesn't count toward usage. Test each rule in **Log** mode first, then switch to Deny/Rate-limit and Publish.

### 3.4 Layer 3 — Vercel Deployment Protection
Verified plan facts (re-check docs before enabling):
- **Vercel Authentication** is available on **all plans, including Hobby**, and the **"All Deployments"** scope (which also covers production custom domains and generated `*.vercel.app` URLs) is available on all plans. Only logged-in Vercel users with access to the project get through — on Hobby that's just me.
- **Password Protection** is **not available on Hobby** (Pro add-on, $20/month per project). **Trusted IPs** are **Enterprise-only**. Don't use them.
- Deployment Protection runs **before** my middleware, and it blocks automated requests (cron, webhooks) unless they send a **Protection Bypass for Automation** secret (`x-vercel-protection-bypass` header).

Setup:
- Project → Settings → Deployment Protection → **Vercel Authentication: On**, scope **All Deployments**.
- Secure my **Vercel account** itself with a passkey and/or TOTP 2FA (it is now a key to the app).
- Create one **Protection Bypass for Automation** secret named `github-actions` (used only by scheduled jobs, §4/§5); store it as a GitHub Actions secret, never in code.
- Turn off: Vercel Toolbar/Comments on all environments, Web Analytics, Speed Insights (no telemetry), and don't ship production browser source maps.
- **PWA caveat — test in M2:** the Vercel Authentication cookie is scoped to one URL, and an iPhone home-screen app may keep cookies separately from Safari. If the Vercel login redirect breaks the installed PWA (redirect loop or login on every launch), fall back to: Deployment Protection **Standard Protection** (previews and `*.vercel.app` stay protected), and rely on Firewall rule 1 + stealth middleware + app auth for the production host. Record the outcome in `DECISIONS.md`. For the web manifest, use `<link rel="manifest" crossorigin="use-credentials">` so it loads behind protection.

### 3.5 Layer 4 — Stealth middleware (Next.js `middleware.ts`)
- If `Host` ≠ `ALLOWED_HOST` (env) → return a bare **404** (no app HTML, no headers that name the framework; strip `x-powered-by`).
- **Stealth mode (default on):** visitors without a valid session see a generic 404 page on every path. The unlock screen lives at a secret path `/${UNLOCK_PATH}` (random 16+ chars, env var), which I bookmark / open from the PWA start URL. Auth API routes respond 404 unless the request carries the short-lived pre-auth cookie set by the unlock page.
- Job endpoints (`/api/jobs/*`) accept only `Authorization: Bearer ${CRON_SECRET}` (constant-time compare) and are otherwise 404.

### 3.6 Layer 5 — App authentication (single user)
- **First-run setup** is only possible with a one-time `SETUP_TOKEN` env var; after I register, setup is permanently locked (flag in DB) and the route returns 404. Then delete `SETUP_TOKEN` from Vercel env.
- **Primary: WebAuthn passkeys** (`@simplewebauthn/server` + `@simplewebauthn/browser`), user verification required, multiple passkeys (phone + laptop), rename/revoke in settings. **RP ID = `chakradharishiva.xyz`** (the registrable apex) so password managers list the passkey under my main domain and the secret host isn't stored there; expected origin = `https://<secret>.chakradharishiva.xyz` only.
- **Fallback: TOTP** (authenticator app — 2FAS, Aegis, Google Authenticator, 1Password) via `otplib`; QR shown once; secret encrypted at rest; ±1 step window; reject reused codes.
- **Recovery codes:** 10 single-use codes, shown once, stored hashed (Argon2id via `@node-rs/argon2`). Tell me to print them / save in a password manager.
- **Break-glass:** a local script `pnpm admin:reset-auth` that I run on my laptop with the production `DATABASE_URL` (pulled via `vercel env pull`) to clear passkeys/TOTP and set a new setup token. Document it in the runbook.
- **Login policy:** unlock with a **passkey** (device + Face ID/fingerprint = two factors) **or** a **TOTP code**. Recovery codes are only for when both are lost. Sensitive actions (export, bulk delete, add/remove passkey, change TOTP, view/regenerate recovery codes) need a fresh re-auth within the last 5 minutes.
- **Sessions:** random 256-bit token stored hashed in Postgres; cookie `__Host-session`, `HttpOnly; Secure; SameSite=Strict; Path=/`; idle timeout 30 min (configurable), absolute 12 h; "lock now" button; list and revoke sessions. Client auto-lock blurs amounts after inactivity; "privacy mode" blurs all numbers until tapped.
- **Rate limiting & lockout (app level, in Postgres — no extra service):** per IP and global counters on auth endpoints (5 attempts / 15 min, exponential back-off, lock after 20 failures + alert), in addition to the Firewall rule. (Upstash Redis is an optional later swap if needed.)
- **CSRF:** SameSite=Strict + Origin/Host check on all mutating requests (Server Actions already check Origin; keep it).

### 3.7 Layer 6 — App hardening, data protection & environments
- Strict **CSP** with per-request nonces set in middleware (`default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`), **HSTS** (`max-age=63072000; includeSubDomains`), `X-Content-Type-Options: nosniff`, `Permissions-Policy` (camera only on receipt capture, everything else off), `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`.
- All input validated with **Zod** on the server; parameterised queries only (Drizzle). Uploads limited by type (jpeg/png/heic/webp/pdf) and size (10 MB), images re-encoded with EXIF/GPS stripped (`sharp`), random file names.
- **Encryption at rest:** Neon and Vercel Blob already encrypt their disks; on top of that, **field-level AES-256-GCM** for secrets (TOTP secret) and sensitive free text (notes, account nicknames, last-4) using `APP_ENCRYPTION_KEY` (32 bytes, Sensitive env var, key-version prefix for rotation). **Receipts are encrypted in the function before upload** to a **private Vercel Blob store** and decrypted only when streamed back through an authenticated route (`Content-Disposition`, no inline HTML). Amounts/dates/categories stay unencrypted so queries are fast — document the trade-off.
- **Environment isolation (previews must never see real data):**
  - Production env vars (`DATABASE_URL`, `APP_ENCRYPTION_KEY`, Blob store) are scoped to **Production only**.
  - Don't use Neon's automatic "preview branch per deployment" for this project — those branches are copies of production data. Use a separate **`ledger-dev`** Neon project (fake seed data) for local dev and, if ever needed, Preview.
  - Only `main` deploys: set `"git": { "deploymentEnabled": { "main": true, "*": false } }` in `vercel.json` (or an Ignored Build Step) — verify the syntax in current docs. Firewall rule 1 blocks preview hosts anyway.
  - Turn on **Git Fork Protection**; the repo is private.
- **Audit log** (append-only table): logins, failed logins, new passkey/TOTP, session revokes, exports, imports, bulk deletes, settings changes, rule changes; viewable in Settings → Security.
- Dependencies: `pnpm audit` in CI, Dependabot/Renovate, lockfile committed, minimal packages. Logging never includes amounts, notes or tokens.
- Optional alert (off by default): email (e.g. Resend free tier) or ntfy push on new-device login / lockout.

### 3.8 Backups & disaster recovery
- **Neon instant restore** (free plan: up to 6 hours of point-in-time history) covers "oops" mistakes; plus take a **manual Neon snapshot** before every production migration.
- **Nightly encrypted backup via GitHub Actions** (`.github/workflows/backup.yml`, cron ~03:00 America/New_York):
  `pg_dump` (Neon **unpooled** URL from a GitHub secret, read-only DB role) → `gzip` → encrypt with **`age`** using my **public key** (repo variable) → upload to a **separate private Vercel Blob store** `ledger-backups` (via `BLOB_READ_WRITE_TOKEN` scoped to that store) → also list and copy new receipt blobs (already encrypted) into the backup store. Keep 30 daily + 12 monthly; prune older ones.
- The **`age` private key stays only with me** (password manager + printed copy) — never in GitHub or Vercel.
- **Monthly restore drill** — run **locally on my laptop**, never in CI (the private key must not leave my machine): `pnpm backup:restore-drill` downloads the latest backup, decrypts it with my local `age` key, restores into the `ledger-dev` Neon project, and runs integrity checks (row counts, balance totals). Use a `pg_dump`/`pg_restore` version matching Neon's Postgres major version. Document everything in `docs/RUNBOOK.md`.
- Settings → Backups shows the last backup time/size (written by the workflow via the job endpoint) and offers "download encrypted backup now".

---

## 4. Tech stack (one primary path, ~$0/month)

| Layer | Choice | Why |
|---|---|---|
| Framework | **Next.js (latest stable, App Router) + TypeScript (strict)** | First-class on Vercel; one codebase for UI + server; Server Actions; Claude Code knows it deeply |
| Runtime | Node.js LTS (Vercel Functions, Node runtime), **pnpm** | Stable; `sharp`, Argon2 and crypto need Node, not Edge |
| Hosting | **Vercel Hobby (free)**, separate project, function region **`iad1` (Washington, D.C.)** | Free, auto-deploys from GitHub; Hobby is for personal, non-commercial use, which this is; `iad1` is next to Baltimore |
| Database | **Neon Postgres (free plan)** in **AWS us-east-1**, added via the Vercel Marketplace (or connected manually) | Serverless Postgres with no server to manage; free plan: 1 GB storage, 100 CU-hours/month, scales to zero, 6-hour point-in-time restore — far more than one person's ledger needs |
| DB driver/ORM | **Drizzle ORM + drizzle-kit** with `@neondatabase/serverless` (WebSocket `Pool` driver so real transactions work) | Type-safe, lightweight, SQL-like, migrations in git |
| Local DB & tests | **PGlite** (in-process Postgres) for unit/integration tests; `ledger-dev` Neon project or Docker Postgres for local dev | Fast tests with real Postgres semantics, no prod data |
| File storage | **Vercel Blob — private store** (`ledger-receipts`), OIDC auth from functions; separate private store `ledger-backups` | Private blobs can't be read via public URL; free on Hobby within 1 GB storage / 2K uploads / 10K reads a month |
| Rate limiting | Postgres counters (app) + **Vercel Firewall** rate-limit rule (edge) | No extra service needed |
| Scheduled jobs | **GitHub Actions scheduled workflows** calling `/api/jobs/*` with `CRON_SECRET` + Vercel protection-bypass header; app also runs jobs **lazily** on first open of the day | See note below |
| UI | **Tailwind CSS + shadcn/ui (Radix)**, **lucide-react** icons, **Motion** for animation | Beautiful accessible components you own |
| Charts | **Recharts** (+ `d3-sankey` for the Sankey) | Good-looking, simple |
| Forms/validation | **React Hook Form + Zod** | Shared schemas client/server |
| Auth | **@simplewebauthn**, **otplib**, **@node-rs/argon2**, own session code | Small, auditable single-user auth |
| Money | Integer minor units (paise/cents) as `bigint` + a tiny `money.ts` helper; `Intl.NumberFormat` (`en-IN` for lakh/crore, `en-US` for USD) | No floating-point bugs |
| FX rates | **Frankfurter API** (free, ECB reference rates incl. INR), cached daily in DB; manual override per transaction | Free, no key; actual remittance rates always stored as entered |
| PWA | Web app manifest + service worker (e.g. Serwist), offline queue for quick-adds | Install on phone, works on bad connections |
| Tests | **Vitest**, **Playwright** (incl. virtual WebAuthn authenticator), Testing Library | Unit + E2E |
| Quality/CI | ESLint, Prettier, TypeScript strict, gitleaks, **GitHub Actions** CI (lint, typecheck, test, build) | Catches mistakes before `main` deploys |
| DNS/TLS | **Vercel DNS** (Option A) with a **wildcard domain** `*.chakradharishiva.xyz` → one wildcard certificate | Keeps the secret name out of CT logs |

**Why scheduled jobs run from GitHub Actions, not Vercel Cron (verified in current docs):**
- Vercel **Cron Jobs** on Hobby run **at most once per day** with ±59-minute timing, and Vercel now labels Cron Jobs "legacy", to be migrated to **Vercel Schedules** (beta; on Hobby: at most every 15 minutes, 15-minute jitter, 5,000 runs per billing period).
- With Deployment Protection on, Vercel's docs say automated requests such as Cron Jobs are blocked unless they send a bypass secret, and a `path` schedule can't send a custom header without putting the secret in `vercel.json`.
- So: a GitHub Actions workflow (`jobs.yml`, hourly) calls `POST https://<secret>.chakradharishiva.xyz/api/jobs/run` with `x-vercel-protection-bypass: ${{ secrets.VERCEL_BYPASS }}` and `Authorization: Bearer ${{ secrets.CRON_SECRET }}`. The endpoint is idempotent: fetch today's FX rates if missing, create due recurring items, send due reminders (web push), snapshot net worth, record heartbeat. Hourly runs use ~720 of the 2,000 free GitHub Actions minutes a month on a private repo; if CI pushes past that, drop to every 2 hours.
- **Lazy fallback:** when I open the app and today's FX/recurring work hasn't run, do it inline, so nothing depends on the scheduler being on time.
- Optional later: once Vercel Schedules leaves beta, a schedule targeting a **private function** (`schedule/v1beta` trigger, no public URL) can replace the GitHub workflow — note it in `DECISIONS.md`.

Cost target: Vercel Hobby $0 + Neon Free $0 + Vercel Blob (Hobby included) $0 + GitHub private repo/Actions free tier $0 + domain (already owned) = **~$0/month**. If I ever exceed Hobby/Neon free limits, the app should degrade gracefully and tell me — never auto-upgrade a paid plan without asking.

---

## 5. System design

### 5.1 Architecture diagram
```mermaid
flowchart LR
  subgraph Me["My devices"]
    P["Phone PWA<br/>(passkey: Face ID)"]
    L["Laptop browser<br/>(passkey / TOTP)"]
  end

  subgraph DNS["DNS"]
    NC["Namecheap (registrar)<br/>nameservers → Vercel DNS"]
    VDNS["Vercel DNS<br/>*.chakradharishiva.xyz → wildcard cert<br/>(secret name not in CT logs)"]
  end

  subgraph Vercel["Vercel (Hobby, separate project, iad1)"]
    FW["Firewall<br/>1) host ≠ secret → deny<br/>2) /api/auth rate limit<br/>3) scanner paths → deny"]
    DP["Deployment Protection<br/>Vercel Authentication<br/>(All Deployments)"]
    MW["Next.js middleware<br/>host check · stealth 404 · CSP nonce · session"]
    FN["Next.js functions<br/>passkey/TOTP auth · Server Actions<br/>audit log · AES-GCM fields"]
    JOB["/api/jobs/run<br/>(CRON_SECRET)"]
    BLOB[("Vercel Blob (private)<br/>ledger-receipts (encrypted)")]
    BAK[("Vercel Blob (private)<br/>ledger-backups (age-encrypted)")]
  end

  NEON[("Neon Postgres (us-east-1)<br/>prod · 6h point-in-time restore")]
  DEV[("Neon ledger-dev<br/>fake data · restore drills")]
  FX["Frankfurter API<br/>(ECB FX rates)"]

  subgraph GH["GitHub (private repo)"]
    CI["Actions: CI on push"]
    CRON["Actions: hourly jobs<br/>(bypass header + CRON_SECRET)"]
    BK["Actions: nightly pg_dump → age → Blob"]
  end

  P --> VDNS
  L --> VDNS
  NC -.delegates.-> VDNS
  VDNS --> FW --> DP --> MW --> FN
  FN --> NEON
  FN --> BLOB
  FN --> FX
  CRON --> JOB --> FN
  BK --> NEON
  BK --> BAK
  CI -->|push to main| FN
  DEV -.local dev / drills.- FN
```

### 5.2 Request flow
Browser → Vercel edge (TLS with the wildcard cert) → Firewall (host allow-list, rate limit) → Deployment Protection (Vercel Authentication cookie) → Next.js middleware (host check, stealth 404 if no session, CSP nonce, security headers) → Server Action / route handler → Drizzle → Neon Postgres (pooled connection) / private Blob.

### 5.3 Data model (Postgres via Drizzle)
Conventions: IDs are `text` ULIDs (or `uuid`); **all money is `bigint` in minor units** (paise/cents) of the row's currency; FX rates are `numeric(20,10)`; dates are `date`; timestamps are `timestamptz` (stored UTC); enums use `pgEnum`; flexible blobs use `jsonb`; encrypted fields are `text` (base64 `v1:iv:ciphertext:tag`). Add foreign keys with `on delete restrict`, indexes on `(account_id, date)`, `(date)`, `payee_id`, `import_hash`, and a `CHECK` that split totals equal the transaction amount (enforced in a DB transaction + test). Use soft deletes (`deleted_at`) for transactions.

- **user** — id, display_name, base_currency, locale, timezone (Asia/Kolkata → America/New_York switch), budget_mode (`zero_based`|`limits`), setup_completed_at, created_at
- **passkey** — id, credential_id (unique), public_key (bytea), counter (bigint), transports (text[]), device_name, created_at, last_used_at
- **totp_secret** — id, secret_enc, confirmed_at, last_used_step (bigint)
- **recovery_code** — id, code_hash, used_at
- **session** — id, token_hash (unique), created_at, last_seen_at, expires_at, ip_hash, user_agent, auth_method, reauth_at
- **auth_attempt** — id, ip_hash, kind, success, created_at (index on ip_hash, created_at) — powers rate limiting/lockout
- **audit_log** — id, at, actor, action, entity, entity_id, meta (jsonb; no amounts/notes)
- **institution** — id, name, country (IN/US), logo
- **account** — id, name_enc, type (enum), currency (char(3)), institution_id, last4_enc, opening_balance (bigint), opening_date, credit_limit (bigint), statement_day, due_day, interest_rate_bps (int), on_budget (bool), is_archived, sort_order, color, icon
- **category_group** — id, name, sort_order, is_income
- **category** — id, group_id, name, icon, color, is_archived, is_transfer_like (e.g. TCS recoverable), tax_tag (e.g. `us_wages`, `in_interest`)
- **payee** — id, name, default_category_id, last_used_at, use_count
- **transaction** — id, account_id, date, amount (bigint, signed, account currency), payee_id, notes_enc, status (enum), is_transfer, transfer_group_id, orig_amount (bigint), orig_currency, fx_rate (numeric), import_batch_id, import_hash, recurring_id, created_at, updated_at, deleted_at
- **transaction_split** — id, transaction_id, category_id, amount (bigint), memo
- **tag** / **transaction_tag** — many-to-many
- **attachment** — id, transaction_id (nullable), document_kind, blob_pathname (private Blob), mime, size, sha256, enc_key_version, created_at
- **rule** — id, priority, match (jsonb: field/op/value), actions (jsonb: set category/payee/tag), enabled, hit_count
- **budget_month** — id, month (date, first of month), category_id, assigned (bigint), rollover_mode
- **recurring** — id, name, account_id, payee_id, category_id, amount (bigint), is_estimate, schedule_rrule, next_date, remind_days_before, active
- **goal** — id, name, target_amount (bigint), currency, target_date, linked_account_id, category_id, created_at, achieved_at
- **fx_rate** — date, base, quote, rate (numeric), source (`frankfurter`|`manual`); PK (date, base, quote)
- **net_worth_snapshot** — date, base_currency, assets (bigint), liabilities (bigint), by_currency (jsonb)
- **import_batch** — id, account_id, source (`csv`|`pdf`|`ofx`), profile_id, file_sha256, row_count, created_at, undone_at
- **import_profile** — id, bank_name, mapping (jsonb), date_format, sign_rule
- **reconciliation** — id, account_id, statement_date, statement_balance (bigint), cleared_balance (bigint), completed_at
- **checkin** — date (PK), completed_at, streak
- **push_subscription** — id, endpoint, keys (jsonb), device_name, created_at (for web-push reminders)
- **job_run** — id, job, started_at, finished_at, ok, detail (jsonb) — heartbeat + backup status shown in Settings
- **rules_config** — key, value (jsonb), source_note, last_verified (LRS ceiling, TCS slabs, work-hour cap, standard deduction, sales tax, tuition defaults)
- **F-1 tables:**
  - **remittance** — id, date, remitter_name, remitter_pan_last4_enc, purpose, source_of_funds, inr_amount (bigint), usd_amount (bigint), provider, fees_inr, gst_inr, tcs_inr (bigint), mid_market_rate, effective_rate (numeric), from_account_id, to_account_id, transfer_group_id, indian_fy (text, e.g. `2026-27`)
  - **tuition_bill** — id, term, item, amount (bigint), due_date, paid_amount, paid_date, method
  - **i20_funding** — id, i20_issue_date, est_total (bigint), source_kind, source_amount (bigint), document_attachment_id, document_date
  - **work_shift** — id, date, employer, hours (numeric(4,2)), is_on_campus, term_status (`in_session`|`break`)
  - **work_authorization** — id, type (`on_campus`|`CPT`|`OPT`|`STEM_OPT`), employer, start, end, notes
  - **paystub** — id, pay_date, employer, gross, federal_wh, state_wh, local_wh, fica_ss, fica_medicare, net (all bigint)
  - **travel_day** — id, date_in, date_out (US presence counter for Form 8843)
  - **immigration_doc** — id, kind (passport, visa, I-20, travel signature, EAD, SSN card), number_last4_enc, issue_date, expiry_date, remind_days_before
  - **credit_score** — id, date, score, source

Derived values (balances, budget available, runway) come from SQL views/queries, cached per request; don't store balances. Keep the number of DB round-trips per page small (Neon scales to zero; first query after idle has a short cold start — show skeletons, not spinners).

---

## 6. UI / UX direction

### 6.1 Feel
Calm, premium, fast — "Copilot Money meets Linear". Numbers are the hero. Dark mode by default with an equally polished light mode. Mobile-first; desktop gets a sidebar and denser tables. Every primary action reachable with the thumb.

### 6.2 Design tokens (CSS variables, Tailwind theme)
- **Font:** Inter (UI) with tabular numbers (`font-variant-numeric: tabular-nums`) for all amounts; optional JetBrains Mono for IDs.
- **Colours (dark):** background `#0B0D10`, surface `#12151A`, elevated `#1A1E25`, border `#262B33`, text `#E8EAED`, muted `#9AA3AE`, **accent indigo** `#6366F1`, positive/income `#22C55E`, negative/spend `#F43F5E`, warning `#F59E0B`, INR tag `#F97316` (saffron), USD tag `#38BDF8`. Light mode mirrors with AA contrast.
- **Radius:** 12 px cards, 20 px sheets, full for chips. **Spacing:** 4-px scale. **Elevation:** subtle shadows + 1-px borders, no heavy gradients.
- **Motion:** 150–250 ms ease-out; spring for bottom sheets; respect `prefers-reduced-motion`.

### 6.3 Navigation
- **Mobile bottom tab bar:** Today · Transactions · **[+]** (centre FAB) · Budget · More (Reports, Accounts, Goals, F-1 Hub, Settings).
- **Desktop:** left sidebar with the same items + account list with balances; **Command palette (⌘K / Ctrl+K)** for search, jump to account, quick-add; keyboard shortcuts (`n` new, `/` search, `g t` transactions…).

### 6.4 Screens
1. **Unlock** — logo, "Unlock with passkey" button, "Use authenticator code" link, recovery link.
2. **First-run setup wizard** — setup token → register passkey → set up TOTP (QR + confirm) → save recovery codes (must tick "I saved them") → base currency & timezone → add first accounts (template list of common Indian/US banks) → categories preset → done.
3. **Today** — left-to-spend hero, today's list, attention cards, streak, "Nothing else today".
4. **Quick-add sheet** — keypad, currency toggle, payee/category chips, account picker, date (defaults today), note, camera button for receipt, split button.
5. **Transactions** — grouped by day, sticky day headers with daily totals, swipe left = delete (with undo), swipe right = categorise, multi-select bulk edit, filters bar, search.
6. **Transaction detail** — all fields, splits, receipt viewer, history.
7. **Accounts** — grouped by country/type, balances in native currency + base currency, sparkline; account detail with register, reconcile button, import button.
8. **Budget** — month switcher, "Ready to assign" banner (zero-based mode), category rows with progress bars, tap to assign/move money, rollover indicators.
9. **Recurring & bills** — calendar and list, upcoming 30 days total.
10. **Goals** — cards with progress rings and "₹/$ per month needed".
11. **Reports** — tabs: Spending, Cash flow, Sankey, Net worth, Runway, Currency & remittance cost; period selector; export.
12. **F-1 Hub** — tiles: Tuition, I-20 funds, Remittances & LRS/TCS, Work hours, Paychecks, Documents & dates, Credit builder, Tax season.
13. **Import** — upload → choose profile/map columns → preview with duplicates flagged → confirm → summary with undo.
14. **Settings** — profile, currency & locale, budget mode, categories, rules, payees, tags, import profiles, security (passkeys, TOTP, recovery codes, sessions, audit log, privacy mode, auto-lock), backups (status, download, restore guide), rules config ("last verified" dates), about.

### 6.5 Micro-interactions & polish
Number roll-up animation on totals, haptic-style button press feedback, skeleton loaders (no spinners on main screens), optimistic updates with undo toasts, empty states with friendly illustrations and one clear action, inline validation, formatted inputs (₹1,25,000 vs $125,000.00), pull-to-refresh on mobile, offline banner + queued quick-adds that sync later.

---

## 7. Money & currency rules (implement exactly, test thoroughly)
- Store amounts as **integers in minor units** of the account's currency. Never use floats for money.
- Every transaction lives in its account's currency. Conversions to the base currency use the **rate on the transaction date** (Frankfurter daily rate; nearest previous business day on weekends/holidays), unless a manual rate is stored on the transaction.
- **Cross-currency transfers / remittances** store both sides exactly as the banks reported them; effective rate = USD received ÷ INR debited (all-in, including fees); cost vs mid-market shown as % and in INR.
- Net worth and reports can be shown in USD or INR (toggle), plus "native" view.
- Indian number formatting (lakh/crore) for INR, US formatting for USD.
- Transfers and recoverable TCS never count as spending or income.
- Rounding: banker's rounding only at display/conversion; keep a test suite of tricky cases.

---

## 8. Milestones (each ends with tests passing, commit, push, summary)

**M0 — Project setup**
- Create repo, Next.js + TS strict, pnpm, Tailwind, shadcn/ui, ESLint/Prettier, Vitest, Playwright, Drizzle + Postgres (PGlite for tests), gitleaks hook, GitHub Actions CI (lint, typecheck, test, build), `.env.example`, `vercel.json`, `docs/` files.
- Walk me through creating the **private GitHub repo** and authenticating (`gh auth login` with browser/device code — never ask me to paste a token in chat), and installing/logging in to the **Vercel CLI** (`vercel login`).
- ✅ Acceptance: `pnpm dev` shows a styled placeholder; CI green on GitHub; secret scan blocks a fake key in a test commit (then revert).

**M1 — Auth & security core**
- Setup-token wizard, passkey registration/login (RP ID `chakradharishiva.xyz`), TOTP, recovery codes, sessions, re-auth for sensitive actions, Postgres-backed rate limiting/lockout, audit log, security headers + CSP nonces, stealth middleware (host allow-list, secret unlock path, 404 for everything else without a session), job-endpoint secret check, noindex everywhere, privacy blur mode, auto-lock.
- ✅ Acceptance & tests: unit tests for token hashing, TOTP window & replay, recovery code single-use, lockout timing, host check (wrong host → 404), stealth mode (no session → 404 on every path except the unlock path), job endpoint rejects missing/wrong secret; E2E with Playwright virtual authenticator for passkey login; header check script passes; setup route returns 404 after setup.

**M2 — First deployment (deploy early, behind every lock)**
Guide me step by step, pausing for each dashboard action:
1. **Back up DNS:** I screenshot/export every record in Namecheap → Domain List → `chakradharishiva.xyz` → Advanced DNS (A, CNAME, `www`, MX, TXT/SPF/DKIM/DMARC, other subdomains). You list which ones must be recreated.
2. **Choose DNS option** (§3.2): A (move nameservers to Vercel, primary) or B (keep Namecheap, delegate `_acme-challenge`). Ask me; warn about Namecheap email forwarding.
3. **Vercel project:** import the GitHub repo as a **new project** (`ledger`, not my existing site's project), framework Next.js, function region `iad1`. Production branch `main`; disable non-`main` deployments (§3.7).
4. **Neon:** create the prod database (Vercel Marketplace → Neon, region AWS us-east-1) **with automatic preview branching off** — or create it on neon.com and paste the connection strings into Vercel env vars yourself. Create a second Neon project `ledger-dev` for local dev/drills. Create a read-only role for backups.
5. **Blob:** create private Blob stores `ledger-receipts` (connected to the project, OIDC) and `ledger-backups` (token only for the backup workflow).
6. **Env vars** (Vercel → Settings → Environment Variables, **Production only**, marked **Sensitive**): `DATABASE_URL` (pooled), `DATABASE_URL_UNPOOLED` (migrations), `APP_ENCRYPTION_KEY`, `SESSION_SECRET`, `SETUP_TOKEN`, `ALLOWED_HOST=<secret>.chakradharishiva.xyz`, `UNLOCK_PATH`, `WEBAUTHN_RP_ID=chakradharishiva.xyz`, `WEBAUTHN_ORIGIN=https://<secret>.chakradharishiva.xyz`, `CRON_SECRET`, push keys (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`). Generate secrets locally with `openssl rand -base64 32` and show me how to paste them; never print them in chat logs or commit them.
7. **Migrations:** a `pnpm db:migrate` step that runs against `DATABASE_URL_UNPOOLED` — run it from my laptop (or a manual GitHub Actions workflow) **after asking me**, with a Neon snapshot first. Don't run migrations automatically during the Vercel build.
8. **DNS:**
   - **Option A:** Vercel → team Domains → add `chakradharishiva.xyz` → Enable Vercel DNS → recreate every saved record (MX/TXT etc.) → Namecheap → Nameservers → **Custom DNS** `ns1.vercel-dns.com` / `ns2.vercel-dns.com` → save once → wait. Then confirm the existing site's project still has `chakradharishiva.xyz` + `www` assigned.
   - **Option B:** add the two `_acme-challenge` NS records and the `*` CNAME at Namecheap (values from Vercel).
   - Both: add **only** `*.chakradharishiva.xyz` to the `ledger` project. **Do not** add the secret host itself.
9. **Protection:** Deployment Protection → Vercel Authentication **On**, scope **All Deployments**; create bypass secret `github-actions`; secure my Vercel account with passkey/2FA; turn off Toolbar/Comments/Analytics/Speed Insights.
10. **Firewall:** create the 3 custom rules from §3.3 in Log mode, check the traffic view, then switch to Deny/Rate-limit and Publish.
11. **GitHub Actions secrets:** `VERCEL_BYPASS`, `CRON_SECRET`, `APP_URL`, `BACKUP_DATABASE_URL` (read-only role), `BACKUP_BLOB_TOKEN`; repo variable `AGE_PUBLIC_KEY`. Add `jobs.yml` (hourly) and `backup.yml` (nightly). Generate the `age` key pair **on my laptop**; private key → my password manager + printed copy.
12. Open `https://<secret>.chakradharishiva.xyz/<UNLOCK_PATH>` → Vercel login → setup wizard → register passkey + TOTP → save recovery codes → remove `SETUP_TOKEN` from Vercel and redeploy.
- ✅ Acceptance:
  - crt.sh search for `chakradharishiva.xyz` shows `*.chakradharishiva.xyz` but **no entry for the secret name**.
  - `https://<random-other>.chakradharishiva.xyz` and the project's `*.vercel.app` URL → denied by Firewall (403) or 404.
  - Secret host in a fresh private window → Vercel login first; after that, any path except the unlock path → 404 without an app session.
  - The installed PWA on my iPhone opens and unlocks with Face ID (if Vercel Authentication breaks this, apply the §3.4 fallback and record it).
  - My existing site at `chakradharishiva.xyz` / `www` still works, and email still arrives (send a test).
  - `jobs.yml` run succeeds (heartbeat visible in Settings); `backup.yml` run uploads an encrypted file; the local restore drill restores it into `ledger-dev`.
  - Preview/branch pushes do not deploy and can't reach the prod DB.

**M3 — Accounts & transactions**
- Accounts CRUD, institutions, categories (seed defaults), payees, transactions with splits/tags/status, transfers, search & filters, undo, history.
- ✅ Tests: balance math, split totals must equal transaction amount, transfer pairs stay in sync on edit/delete, filter parser (`>500`, date ranges).

**M4 — Daily check-in, quick-add & PWA**
- Today screen, quick-add sheet with keypad, natural-language parser, smart suggestions, streaks, "Nothing else today", PWA manifest/icons/service worker, offline queue, optional web-push reminder.
- ✅ Acceptance: on my phone I can install the app and log a ₹40 chai in under 10 seconds from unlock; E2E test of the full check-in under 60 s; parser unit tests (≥ 30 cases incl. INR/USD, decimals, account aliases).

**M5 — Budgets, recurring, rules, goals**
- Zero-based and limit modes, rollover, assign/move money, recurring schedules + reminders + detection, rules engine with "learned rule" suggestions, goals/sinking funds.
- ✅ Tests: budget available math across months & rollovers, RRULE next-date generation, rule priority/matching.

**M6 — Multi-currency & FX**
- Daily FX job (Frankfurter) with cache + manual overrides, base currency switch, cross-currency transfers, net worth in USD/INR/native, Indian/US number formatting.
- ✅ Tests: conversions on weekends/holidays, effective-rate calc, base switch doesn't change stored data, formatting snapshots.

**M7 — Import / export / receipts / backups UI**
- CSV wizard with bank profiles, duplicate detection, undo import, PDF (experimental) + OFX, full JSON/CSV export (re-auth required), encrypted receipts with EXIF stripping, backup status page and download.
- ✅ Tests: parser fixtures for at least 3 Indian and 3 US bank CSV formats (fake data), duplicate detection, import undo, upload type/size enforcement, export re-auth.

**M8 — Reports, net worth, runway**
- All charts in §2.3 with table views, period selector (month/semester/academic year/Indian FY/US tax year), runway vs graduation date, remittance cost analysis.
- ✅ Tests: aggregation queries vs hand-computed fixtures; Lighthouse ≥ 95 mobile.

**M9 — F-1 Hub**
- Tuition tracker, I-20 funds, remittance log with LRS/TCS per remitter per Indian FY, work-hour log with 20 h/week warnings and session/break calendar, paystub FICA check, document & date timeline with reminders, credit builder, tax season pack with PDF/CSV export, India-side reminders, rules config with "last verified" banners and disclaimers.
- ✅ Tests: TCS calculation (nil ≤ ₹10 lakh cumulative; 2% education self-funded above; nil for loan-funded; 20% other purposes above; threshold shared across purposes for one PAN), FY boundary on 31 Mar/1 Apr, work-hour week boundaries and break exemption, FICA flag, days-in-US counter.

**M10 — Hardening & polish**
- Security review against OWASP ASVS L2 checklist (write results in `docs/SECURITY.md`), dependency audit, CSP report-only → enforce, error pages, empty states, accessibility pass (axe), performance pass (watch Neon cold starts and function duration), `docs/RUNBOOK.md` (deploy, roll back via Vercel "Instant Rollback", migrate, restore, rotate `APP_ENCRYPTION_KEY`/secrets/bypass token, reset auth, check DNS/Firewall/Deployment Protection settings, what to do if a Hobby/Neon free limit is hit), and a short **user guide** for me.
- ✅ Acceptance: a restore drill from the latest `ledger-backups` file into `ledger-dev` succeeds following only the runbook; all E2E green; I've used it daily for 3 days with no blockers.

**Later (feature-flagged, ask me first):** SimpleFIN/Plaid sync for US banks, receipt OCR, AI-free spending insights, monthly email summary, moving jobs to Vercel Schedules private functions once out of beta.

---

## 9. Deployment & DNS checklist (what you'll guide me through in M2)
1. **Save current DNS:** Namecheap → Domain List → `chakradharishiva.xyz` → Manage → Advanced DNS → screenshot/export all records (A, CNAME, `www`, MX, TXT/SPF/DKIM/DMARC, verification, other subdomains). Note whether I use Namecheap email forwarding.
2. **Pick DNS option:** **A (primary)** move nameservers to Vercel DNS; **B (fallback)** keep Namecheap and delegate `_acme-challenge` to Vercel; C (plain CNAME) only if I accept the name becoming public.
3. **Vercel account:** enable passkey/TOTP 2FA. Install the CLI (`npm i -g vercel`), `vercel login`.
4. **New Vercel project `ledger`** from the private GitHub repo; region `iad1`; only `main` deploys; Git Fork Protection on; Toolbar/Comments/Analytics/Speed Insights off.
5. **Neon:** prod DB in AWS us-east-1 (no automatic preview branches) + `ledger-dev` project + read-only backup role.
6. **Vercel Blob:** private stores `ledger-receipts` (connected, OIDC) and `ledger-backups`.
7. **Env vars:** Production-only, Sensitive (list in M2 step 6). `vercel env pull` locally only for the break-glass script, then delete the file.
8. **DNS changes:**
   - **Option A:** add domain in Vercel → Enable Vercel DNS → recreate saved records → Namecheap → Nameservers → **Custom DNS** → `ns1.vercel-dns.com`, `ns2.vercel-dns.com` → ✓ once → check propagation (`dig NS chakradharishiva.xyz +short` or dnschecker.org) → confirm old site and email.
   - **Option B:** Namecheap Advanced DNS → `NS _acme-challenge → ns1.vercel-dns.com.`, `NS _acme-challenge → ns2.vercel-dns.com.`, `CNAME * → cname.vercel-dns-0.com.` (exact value from Vercel) → keep forever.
   - Add **only** `*.chakradharishiva.xyz` to `ledger`; wait for "Valid Configuration" and the wildcard certificate.
9. **Deployment Protection:** Vercel Authentication, **All Deployments**; bypass secret `github-actions`.
10. **Firewall:** host allow-list deny, `/api/auth` rate limit, scanner-path deny (Log → verify → enforce → Publish).
11. **GitHub Actions:** secrets + `age` public key; enable `jobs.yml` and `backup.yml`; run each once manually.
12. **First run:** open `https://<secret>.chakradharishiva.xyz/<UNLOCK_PATH>` → Vercel login → setup wizard → passkey + TOTP + recovery codes → delete `SETUP_TOKEN` → redeploy → install as PWA on my phone.
13. **Verify:** crt.sh shows only the wildcard; other subdomains and `*.vercel.app` denied; stealth 404 without session; headers grade A (securityheaders.com, opened from my logged-in browser — or the header check script); old site + email OK; backup + restore drill OK.
14. **Save in my password manager:** the secret URL + unlock path, recovery codes, `age` private key, a copy of the env var values, Vercel/Neon/GitHub/Namecheap logins.

Cost: Vercel Hobby, Neon Free, Vercel Blob (included), GitHub free tier, domain already owned → **~$0/month**.

---

## 10. Definition of done (whole project)
- I can open the secret URL on my phone, get past Vercel Authentication, unlock with Face ID, log the day's spending in under 60 seconds, and see where every rupee and dollar went.
- INR and USD accounts, remittances, tuition, work hours and tax-season info are all tracked correctly with tests proving the math.
- Nobody can discover or enter the app: the secret name isn't in certificate logs, every other host is denied, and getting in needs my Vercel login **and** my passkey/TOTP; bank passwords are never stored.
- Previews never touch production data; data is backed up encrypted off-site and I've restored it once successfully.
- Code is clean, documented and pushed to my private GitHub repo; `docs/` explains how to run, deploy, restore and extend it.
- My existing website and email on `chakradharishiva.xyz` still work.

**Start now:** read this, ask me any questions you truly need answered (GitHub username, email, DNS option A or B, whether I use Namecheap email forwarding), then write `docs/PLAN.md` and wait for my "go".

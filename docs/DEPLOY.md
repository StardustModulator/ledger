# Deploying Ledger for the first time

This guide takes you from "the code is on GitHub" to "the app is live on a hidden address, behind
every lock". Follow the sections in order. Each step ends with **You should see:** so you know it
worked before moving on.

Platform facts in this guide were checked against the official Vercel, Neon and Namecheap
documentation on 2026-11-23. Dashboards change; if a button has a slightly different name, look for
the closest match and carry on. Where the docs differ from what `docs/PROMPT.md` assumed, there is a
short **Note:**.

Placeholders used throughout — replace them with your own values, and never write the real ones in
this file, in chat, or in a commit:

| Placeholder       | Meaning                                                              |
| ----------------- | -------------------------------------------------------------------- |
| `<label>`         | The random first part of the secret address, e.g. `q7m3x9vk2t4b`     |
| `<secret-host>`   | `<label>.chakradharishiva.xyz` — the only address the app answers on |
| `<UNLOCK_PATH>`   | The secret path of the unlock screen (generated in section 7)        |
| `<bypass-secret>` | The Vercel "Protection Bypass for Automation" secret (section 10)    |

---

## 0. What you need before starting

1. Logins for **Namecheap** (where `chakradharishiva.xyz` is registered), **GitHub**
   (`StardustModulator`), and **Vercel** (the same account that hosts your existing website).
2. A **Neon** account at <https://neon.com> (free; you can sign up with GitHub).
3. A **password manager** open and ready. You will save about a dozen values in it.
4. An **authenticator app** on your phone (2FAS, Aegis, Google Authenticator, 1Password…).
5. On your laptop, in the project folder, these commands should all print a version number:

   ```bash
   node --version    # v22 or newer
   pnpm --version
   git --version
   ```

6. The code is pushed to the private repo `StardustModulator/ledger`, on the `main` branch, and CI
   is green.
7. About 60–90 minutes, plus waiting time for DNS (minutes for option B, up to 48 hours for
   option A).

**You should see:** all three version numbers, and a green check next to the latest commit on
GitHub.

**Three rules for the whole guide**

- The secret address must never appear anywhere public: not in a commit, a screenshot, a chat, an
  email, or a link preview.
- **Never add `<secret-host>` itself as a domain in Vercel** (or anywhere else). Only the wildcard
  `*.chakradharishiva.xyz` is ever added. Section 9 explains why.
- If a step fails, stop and fix it before continuing. Nothing here is urgent.

---

## 1. Back up your Namecheap DNS records

Your existing website and email depend on these records. Save them before touching anything.

1. Sign in at <https://www.namecheap.com>. In the left sidebar choose **Domain List**, then click
   **Manage** next to `chakradharishiva.xyz`.
2. On the **Domain** tab, find the **Nameservers** row and write down what it says (most likely
   **Namecheap BasicDNS**).
3. Open the **Advanced DNS** tab.
4. Screenshot the whole **Host Records** section, and also copy every row into a note in your
   password manager: **Type**, **Host**, **Value**, **TTL** (and **Priority** for MX rows). Typical
   rows: `A` / `CNAME` / `ALIAS` for `@` and `www`, `TXT` rows (SPF, DKIM, DMARC, site
   verification), and any other subdomains.
5. Scroll to **Mail Settings** on the same tab. Write down the selected option (**Email
   Forwarding**, **Custom MX**, **Private Email**, **No Email Service**…). If it is **Email
   Forwarding**, open the **Domain** tab → **Redirect Email** and copy every alias and where it
   forwards to.
6. From your laptop, save what the internet currently sees (this file contains nothing secret):

   ```bash
   for t in NS A AAAA MX TXT CAA; do echo "== $t"; dig +short $t chakradharishiva.xyz; done
   dig +short www.chakradharishiva.xyz
   ```

   Paste the output into the same note.

**You should see:** a note in your password manager with every record, the nameserver setting, the
mail setting, and screenshots. You could rebuild the whole DNS setup from that note alone.

---

## 2. Choose a DNS option

The app hides behind a **wildcard domain** (`*.chakradharishiva.xyz`). Vercel can only create the
wildcard certificate if it can answer a DNS challenge for your domain. There are two officially
documented ways to allow that.

|                         | **Option A — move nameservers to Vercel**                   | **Option B — keep Namecheap, delegate only `_acme-challenge`** |
| ----------------------- | ----------------------------------------------------------- | -------------------------------------------------------------- |
| What changes            | All DNS for the domain is managed in Vercel from now on     | Three new records at Namecheap; everything else stays put      |
| Existing records        | You must recreate **every** record from section 1 in Vercel | Untouched                                                      |
| Namecheap email forward | **Stops working**                                           | Keeps working                                                  |
| Waiting time            | Up to 24–48 hours                                           | Usually under an hour                                          |
| Vercel's view           | Recommended method                                          | Documented workaround "if you can't change nameservers"        |

**Email warning.** Namecheap's Email Forwarding (and its URL redirects and host records) only work
while the domain uses Namecheap's own nameservers (BasicDNS, PremiumDNS or FreeDNS). The moment you
switch to Vercel's nameservers, forwarding stops. If section 1 step 5 said **Email Forwarding**,
either pick **Option B**, or first move your mail to a forwarder that works with plain MX records
(for example ImprovMX or Forward Email) and only then pick Option A.

**How to decide:**

- You use Namecheap Email Forwarding, or you are unsure about your email setup → **Option B**.
- You use no email on this domain, or your mail provider only needs MX/TXT records you saved in
  section 1, and you are happy managing DNS in Vercel → **Option A**.

Write your choice in `docs/DECISIONS.md` later (a one-line note is enough). You carry it out in
section 9.

**You should see:** a decision, A or B, written down.

> There is also an "Option C" (a plain CNAME just for the secret name). Do not use it: the name
> would be published in public certificate logs within minutes.

---

## 3. Vercel account security and the Vercel CLI

Your Vercel login is about to become one of the keys to the app, so lock it down first.

1. Open <https://vercel.com/account/settings/authentication>.
2. Under two-factor authentication, set up **Authenticator App (TOTP)**: scan the QR code with your
   authenticator app, enter the six-digit code, and **save the recovery codes** in your password
   manager.
3. Under **Sign-in Methods**, click **Add** next to **Passkeys**, then **Continue**, and follow your
   device's prompts.

   **You should see:** 2FA shown as **Active**/**Enabled**, **Authenticator App (TOTP)** shown as
   enrolled, and your passkey in the list.

4. Install the Vercel command-line tool and sign in:

   ```bash
   npm i -g vercel
   vercel --version
   vercel login
   ```

   `vercel login` opens your browser; approve the sign-in there. Never paste a Vercel token into a
   chat or a file.

5. Check who you are signed in as:

   ```bash
   vercel whoami
   ```

**You should see:** a version number, then your Vercel username.

> Note: Vercel's docs say every user must have an authenticator app set up by January 20, 2027, even
> if they already use a passkey — so do both.

---

## 4. Create the Vercel project `ledger`

This is a **new, separate project**. Do not touch your existing website's project.

1. Open <https://vercel.com/new>.
2. Under **Import Git Repository**, find `StardustModulator/ledger` and click **Import**.
   - If the repo is not listed, click **Adjust GitHub App Permissions** (or **Configure GitHub
     App**), give the Vercel GitHub App access to **only** the `ledger` repository, save, and return
     to the import screen.
3. On the configure screen: **Project Name** = `ledger`, **Framework Preset** = **Next.js**. Leave
   the build settings alone. Do not add environment variables yet.
4. Click **Deploy** and wait for it to finish.

   **You should see:** a finished deployment. If you open its `…vercel.app` address you get a plain
   "404 Not Found". That is correct: with no settings yet, the app refuses every request on purpose.
   (If the build itself fails, read the error, but do not worry yet — section 7 ends with a fresh
   deploy.)

5. Check the function region: project → **Settings** → **Functions** → **Function Regions**. It
   should show **Washington, D.C., USA (iad1)**. The repo's `vercel.json` already says
   `"regions": ["iad1"]`, which is also Vercel's default; Hobby allows exactly one region.
6. Check the production branch: **Settings** → **Environments** → **Production** → **Branch
   Tracking** should say `main`.
7. Only `main` deploys. This is already handled by `vercel.json`
   (`"git": { "deploymentEnabled": { "main": true, "*": false } }`), so there is nothing to click.
   Vercel's rule is "if a branch matches several patterns and at least one is `true`, it deploys":
   `main` matches `main: true`; every other branch only matches `"*": false`.
8. Git Fork Protection: **Settings** → **Security**. Make sure **Git Fork Protection** is
   **Enabled** (it is on by default — just do not turn it off).
9. Turn off the toolbar and comments: **Settings** → **General** → **Vercel Toolbar**. Set both
   **Pre-Production Deployments** and **Production Deployments** to **Off**, then save. (Comments
   live inside the toolbar, so this switches them off too.)
10. Web Analytics and Speed Insights: open **Analytics** and then **Speed Insights** in the project
    sidebar. Each should show an **Enable** button — that means it is off. **Leave them off.**

**You should see:** a project named `ledger` in your dashboard, region `iad1`, production branch
`main`, Git Fork Protection enabled, toolbar Off/Off, analytics not enabled. Your old website's
project is unchanged.

> Until section 10, the `…vercel.app` address of this project may be reachable by anyone who guesses
> it. That is harmless — the app returns 404 until it is configured — but if you want, you can do
> section 10 step 1–3 right now.

---

## 5. Neon: production database, `ledger-dev`, and a read-only backup role

You will create the databases directly at Neon and paste the connection strings into Vercel
yourself. That keeps things simple: nothing can create copies of your production data
automatically.

> Note: `docs/PROMPT.md` suggested the Vercel Marketplace as the first choice. The current Neon docs
> show that the Marketplace install turns on extras by default (an "Auth" service, and variables
> sent to the **Preview** environment as well as Production). Automatic preview branching is
> **off** unless you tick a box, which is good, but the direct route below has fewer things to get
> wrong. If you still prefer the Marketplace, see the box at the end of this section.

### 5.1 Production project

1. Sign in at <https://console.neon.tech> and click **New Project**.
2. **Project name:** `ledger`. **Region:** **AWS US East (N. Virginia)** (`aws-us-east-1`) — the
   same place as Vercel's `iad1`. The region cannot be changed later.
3. Under **Services**, keep only **Postgres database** switched on (leave Object storage,
   Functions, AI gateway and Neon Auth off). Keep the default Postgres version.
4. Click **Create project**.
5. Click **Connect**. You need two connection strings; copy each into your password manager:
   - With **Connection pooling** switched **on** → save as `DATABASE_URL`. The host name contains
     `-pooler`.
   - With **Connection pooling** switched **off** → save as `DATABASE_URL_UNPOOLED`. No `-pooler`
     in the host name.

**You should see:** a Neon project `ledger` in US East (N. Virginia), and two strings starting with
`postgresql://` saved in your password manager — one with `-pooler` in it, one without.

### 5.2 Development project

1. Back on the Neon projects page, click **New Project** again.
2. **Project name:** `ledger-dev`, same region, same services. **Create project**.
3. Save its two connection strings in your password manager under a clearly different name
   ("ledger-dev"). These are for experiments and restore drills only; they never go into Vercel's
   Production settings.

**You should see:** two Neon projects, `ledger` and `ledger-dev`.

### 5.3 Read-only role for backups

Nightly backups (section 15) should connect with an account that can read but never change
anything.

1. Make a long random password on your laptop and save it in your password manager:

   ```bash
   openssl rand -hex 24
   ```

2. In the Neon Console open the **`ledger`** project (not `ledger-dev`) → **SQL Editor**.
3. Paste the SQL below, replace `<backup-password>` with the password from step 1, and click
   **Run**. If your database is not called `neondb` (the Neon default — it is the last part of your
   connection string, before the `?`), change that word too.

   ```sql
   -- A login that can only read.
   CREATE ROLE ledger_backup WITH LOGIN PASSWORD '<backup-password>';
   GRANT CONNECT ON DATABASE neondb TO ledger_backup;

   -- The app's tables live in "public"; the migration history lives in "drizzle".
   CREATE SCHEMA IF NOT EXISTS drizzle;
   GRANT USAGE ON SCHEMA public, drizzle TO ledger_backup;

   -- Read everything that exists now…
   GRANT SELECT ON ALL TABLES IN SCHEMA public, drizzle TO ledger_backup;
   GRANT SELECT ON ALL SEQUENCES IN SCHEMA public, drizzle TO ledger_backup;

   -- …and everything created later by migrations.
   ALTER DEFAULT PRIVILEGES IN SCHEMA public, drizzle GRANT SELECT ON TABLES TO ledger_backup;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public, drizzle GRANT SELECT ON SEQUENCES TO ledger_backup;
   ```

4. Build the backup connection string: take your `DATABASE_URL_UNPOOLED` and replace the user name
   and password (the part between `postgresql://` and `@`) with `ledger_backup:<backup-password>`.
   Save it in your password manager as `BACKUP_DATABASE_URL`. You will need it in section 15.

**You should see:** the SQL Editor reporting success for every statement, with no red errors.

### 5.4 Things to know about Neon's free plan

- 1 GB of storage per project and 100 compute-hours per project per month. The database goes to
  sleep after 5 minutes of no use and wakes on the next request (the first page load after a break
  can take a second or two).
- **Instant restore** reaches back up to **6 hours** (and up to 1 GB of changes).
- **One manual snapshot** at a time. To take a new one you first delete the old one.
- Up to 10 branches per project.

> **If you use the Vercel Marketplace instead:** in the "connect to project" dialog, under
> **Environments** untick **Preview** and **Development** (keep only **Production**); under
> **Create database branch for deployment** leave **both** boxes unticked (that is the automatic
> preview branching — it must stay off); leave **Sensitive** on; and switch the optional **Auth**
> service off when creating the database. The integration then adds `DATABASE_URL` and
> `DATABASE_URL_UNPOOLED` for you, so skip those two in section 7. To read the values later, use
> the Neon Console → **Connect**, because Vercel will not show them.

---

## 6. Vercel Blob: two private stores

Receipts and backups are stored as files in Vercel Blob. Both stores must be **Private**: a private
store refuses every read that does not prove who it is.

### 6.1 `ledger-receipts` (used by the app)

1. In the Vercel dashboard open the `ledger` project → **Storage** in the sidebar.
2. Click **Create Storage** → **Blob** → **Continue**.
3. Set access to **Private**. Name: `ledger-receipts`. Region: **Washington, D.C., USA (iad1)**
   (cannot be changed later).
4. When asked which environments to connect, tick **Production only** (untick Preview and
   Development).
5. Leave **Add a read-write token env var to this connection** **unticked**.
6. Create the store.

**You should see:** a store `ledger-receipts` marked Private. In the project's **Settings** →
**Environment Variables** there is now a `BLOB_STORE_ID` entry for Production. There is **no**
`BLOB_READ_WRITE_TOKEN`.

How the app proves who it is: code running on Vercel gets a short-lived identity token
(`VERCEL_OIDC_TOKEN`) that Vercel issues and rotates by itself. The Blob library pairs it with
`BLOB_STORE_ID`. No long-lived password exists, so none can leak. `BLOB_STORE_ID` is just an
identifier, not a secret.

### 6.2 `ledger-backups` (used only by the nightly backup, later)

1. Go to your **team/account** dashboard (not inside a project) → **Storage** → **Create
   Storage** → **Blob** → **Continue**.
2. Access **Private**, name `ledger-backups`, region **Washington, D.C., USA (iad1)**.
3. **Do not connect this store to the `ledger` project.** If the dialog offers to connect a
   project, skip or cancel that part. (Two stores connected to one project would both try to set
   `BLOB_STORE_ID`.)

**You should see:** two Blob stores in the team **Storage** list, both Private; only
`ledger-receipts` shows the `ledger` project under its **Projects** tab.

The access token for `ledger-backups` is created in section 15, when the backup job is set up.

> Note: Hobby includes 1 GB of Blob storage, 10,000 "simple operations" (reads that miss the cache)
> and 2,000 "advanced operations" (uploads, copies, listings) per month. Browsing a store in the
> dashboard also counts as advanced operations, so do not click around in it for fun.

---

## 7. Generate the secrets and add the environment variables

### 7.1 Pick the secret address

1. On your laptop, generate a random label:

   ```bash
   openssl rand -hex 6
   ```

   This prints 12 random characters such as `3fa9c07be21d` (do not use this example).

2. Rules for the label: at least 10 characters, only lowercase letters and digits, generated by a
   machine. **No words** — not "money", "bank", "finance", "ledger", "admin", "vault", your name, or
   anything else guessable. Exactly one level deep: `<label>.chakradharishiva.xyz`, never
   `a.b.chakradharishiva.xyz`.
3. Your secret address is `<label>.chakradharishiva.xyz`. Save it in your password manager now.
   From here on this guide calls it `<secret-host>`.

**You should see:** a 12-character label and the full secret address saved in your password
manager — and nowhere else.

> **Never add `<secret-host>` as its own domain** in Vercel, at Namecheap, or with any other
> service. Adding it would create a certificate with that exact name, and certificates are
> published in public logs. The wildcard added in section 9 already covers it invisibly.

### 7.2 Generate the secrets

1. In the project folder run (with your real secret address in place of the placeholder):

   ```bash
   pnpm secrets --production <secret-host>
   ```

2. The command prints eight lines: `APP_ENCRYPTION_KEY`, `SESSION_SECRET`, `SETUP_TOKEN`,
   `ALLOWED_HOST`, `UNLOCK_PATH`, `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN`, `CRON_SECRET`.
3. Copy all eight lines **straight into a secure note in your password manager**. Do not save them
   to a file, do not paste them into a chat.
4. Check three of them by eye: `ALLOWED_HOST` is exactly `<secret-host>`; `WEBAUTHN_RP_ID` is
   `chakradharishiva.xyz`; `WEBAUTHN_ORIGIN` is `https://<secret-host>`.
5. Clear the terminal (`clear`, then close the window).

**You should see:** eight `NAME=value` lines in your password manager.

> Run this command **once**. Every run invents new values. In particular `APP_ENCRYPTION_KEY` must
> never change after the app holds data — data encrypted with the old key could not be read again.

### 7.3 Add them to Vercel

1. Open the `ledger` project → **Settings** → **Environment Variables**.
2. For each of the ten variables below, add one entry:
   - **Key:** the name. **Value:** the value (the part after `=`; no quotes, no spaces).
   - **Type:** **Secret**.
   - **Environments:** tick **Production** only. Untick **Preview** and **Development**.
   - Click **Save**.

   | Key                     | Where the value comes from                 |
   | ----------------------- | ------------------------------------------ |
   | `DATABASE_URL`          | Section 5.1 — pooled (`-pooler` in host)   |
   | `DATABASE_URL_UNPOOLED` | Section 5.1 — direct (no `-pooler`)        |
   | `APP_ENCRYPTION_KEY`    | `pnpm secrets` output                      |
   | `SESSION_SECRET`        | `pnpm secrets` output                      |
   | `SETUP_TOKEN`           | `pnpm secrets` output (deleted in sec. 12) |
   | `ALLOWED_HOST`          | `pnpm secrets` output                      |
   | `UNLOCK_PATH`           | `pnpm secrets` output                      |
   | `WEBAUTHN_RP_ID`        | `pnpm secrets` output                      |
   | `WEBAUTHN_ORIGIN`       | `pnpm secrets` output                      |
   | `CRON_SECRET`           | `pnpm secrets` output                      |

3. Redeploy so the new values take effect: **Deployments** → the newest deployment → **⋯** →
   **Redeploy** → confirm.

**You should see:** ten of your own variables in the list, each labelled **Secret** and
**Production**, plus `BLOB_STORE_ID` from section 6. The redeploy finishes successfully. The
`…vercel.app` address still shows a 404 — correct, because the app only answers on
`<secret-host>`, which does not exist in DNS yet.

> Note: `docs/PROMPT.md` calls these "Sensitive" variables. Vercel has since renamed the choice: you
> now pick a **Type** of **Config** (readable later) or **Secret** (write-only — can never be shown
> again, only replaced). "Secret" is the old "Sensitive". That is why your password manager copy
> matters: Vercel will not show you these values again.
>
> The web-push keys (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`) are optional and are added in the
> milestone that introduces notifications.

---

## 8. Create the database tables (migrations)

Migrations are run by you, from your laptop, on purpose — never automatically during a Vercel
build.

1. **Safety copy first.** Neon Console → `ledger` project → **Backup & Restore** → **Create
   snapshot**. (If the page looks different, switch on **Enhanced view**. The free plan keeps one
   manual snapshot, so delete the previous one first when you repeat this in future.)

   **You should see:** a new entry labelled **Manual snapshot**. The very first time the database
   is empty, so this is mostly practice — but make it a habit before every future migration.

2. In a terminal in the project folder, load the **direct** connection string without it landing in
   your shell history. Run this, then paste the `DATABASE_URL_UNPOOLED` value when asked (nothing
   is shown while you paste) and press Enter:

   ```bash
   read -s "DATABASE_URL_UNPOOLED?Paste DATABASE_URL_UNPOOLED: " && export DATABASE_URL_UNPOOLED
   ```

3. Run the migrations:

   ```bash
   pnpm db:migrate
   ```

   **You should see:**

   ```text
   Migrating database on host ep-….us-east-1.aws.neon.tech …
   Migrations are up to date.
   ```

   Check that the host shown belongs to the **`ledger`** project (not `ledger-dev`) and does
   **not** contain `-pooler`.

4. Forget the connection string again:

   ```bash
   unset DATABASE_URL_UNPOOLED
   ```

5. Make sure the backup role can read the new tables. Neon Console → `ledger` → **SQL Editor**,
   run:

   ```sql
   GRANT SELECT ON ALL TABLES IN SCHEMA public, drizzle TO ledger_backup;
   GRANT SELECT ON ALL SEQUENCES IN SCHEMA public, drizzle TO ledger_backup;
   ```

   **You should see:** success, and under **Tables** in the Neon Console a list of the app's tables.

The short form of steps 2–4, as written in `scripts/migrate.ts`, is
`DATABASE_URL_UNPOOLED=… pnpm db:migrate` — it does the same thing but leaves the connection string
in your shell history, so prefer the steps above.

---

## 9. DNS: point the wildcard at the `ledger` project

Do **either** 9A **or** 9B, according to your choice in section 2. Then do 9C.

**In both options, the only domain you ever add to the `ledger` project is
`*.chakradharishiva.xyz`.** Not the secret address. Not the bare domain. Not `www`.

Why a wildcard: every publicly trusted certificate is published in public logs (searchable at
crt.sh). A wildcard certificate is logged as `*.chakradharishiva.xyz` — which reveals nothing. A
certificate for `<secret-host>` would reveal the address to anyone who looks.

### 9A. Option A — move the nameservers to Vercel

1. In Vercel, go to your **team/account** dashboard → **Domains** in the sidebar → click
   `chakradharishiva.xyz`. (If it is not listed, add it there first.)
2. Under **DNS Records**, click **Enable Vercel DNS**.
3. Recreate **every** record from your section 1 backup, one at a time, with the record form
   (**Name**, **Type**, **Value**, **TTL**, plus **Priority** for MX):
   - all `MX` rows (email delivery);
   - all `TXT` rows (SPF, DKIM, DMARC, verification codes);
   - any `CNAME`/`A` rows for subdomains served by something other than Vercel;
   - a `CAA` row only if you had one — and then make sure Let's Encrypt is allowed
     (`0 issue "letsencrypt.org"`).

   You do **not** need to recreate the rows for `@` and `www` if your existing website is a Vercel
   project: once Vercel runs the DNS, it creates those automatically for domains assigned to a
   project. If the existing site is hosted elsewhere, recreate those rows too.

   **You should see:** every row from your backup note now also present in Vercel's DNS Records
   list. Compare them line by line. This is the step that protects your email.

4. At Namecheap: **Domain List** → **Manage** next to `chakradharishiva.xyz` → in the
   **Nameservers** row open the drop-down and choose **Custom DNS**. Enter:

   ```text
   ns1.vercel-dns.com
   ns2.vercel-dns.com
   ```

   Click the **green checkmark** to save. Do this once and do not switch back and forth.

5. Wait. Check progress from your laptop every so often:

   ```bash
   dig NS chakradharishiva.xyz +short
   ```

   **You should see:** eventually, exactly `ns1.vercel-dns.com.` and `ns2.vercel-dns.com.` Usually
   30–90 minutes; Namecheap says up to 24 hours, Vercel says up to 48.

6. In the `ledger` project: **Settings** → **Domains** → **Add Existing** → type
   `*.chakradharishiva.xyz` → add it.

   **You should see:** the wildcard listed with **Valid Configuration** and, a few minutes later, a
   certificate issued.

### 9B. Option B — keep Namecheap, delegate only the certificate check

1. In the `ledger` project: **Settings** → **Domains** → **Add Existing** → type
   `*.chakradharishiva.xyz` → add it. It will show as not configured yet; that is expected. Vercel
   will suggest switching nameservers — **do not**.
2. In your **team/account** dashboard → **Domains** → `chakradharishiva.xyz` → under **DNS
   Records** click **Enable Vercel DNS**. Leave the nameservers at Namecheap exactly as they are.
3. At Namecheap: **Domain List** → **Manage** → **Advanced DNS** → **Host Records** → **Add New
   Record**, three times:

   | Type           | Host              | Value                     | TTL       |
   | -------------- | ----------------- | ------------------------- | --------- |
   | `NS Record`    | `_acme-challenge` | `ns1.vercel-dns.com.`     | Automatic |
   | `NS Record`    | `_acme-challenge` | `ns2.vercel-dns.com.`     | Automatic |
   | `CNAME Record` | `*`               | `cname.vercel-dns-0.com.` | Automatic |

   Save each row with its green checkmark. In **Host**, type only the short name shown — Namecheap
   adds `.chakradharishiva.xyz` itself. If the Vercel **Domains** page shows a different CNAME
   target for the wildcard, use the value Vercel shows.

   If you already have a `*` row (for example a URL redirect), remove it first; there can be only
   one. If Namecheap refuses the `NS Record` rows, stop and use Option A instead.

4. Check from your laptop:

   ```bash
   dig NS _acme-challenge.chakradharishiva.xyz +short
   ```

   **You should see:** `ns1.vercel-dns.com.` and `ns2.vercel-dns.com.` (allow up to 30–60 minutes).

5. Back in the `ledger` project → **Settings** → **Domains**, refresh.

   **You should see:** the wildcard with **Valid Configuration** and a certificate issued.

**Keep the two `NS` rows forever.** Vercel uses them every couple of months to renew the
certificate; deleting them breaks the app's HTTPS at the next renewal. Vercel's docs also warn that
this delegation stops other hosting companies from issuing certificates for your domain through the
same DNS check — fine here, since nobody else should.

### 9C. Checks for both options

1. A made-up subdomain should now reach Vercel. Use a throwaway name, not your secret one:

   ```bash
   dig +short test-$(openssl rand -hex 3).chakradharishiva.xyz
   ```

   **You should see:** an answer pointing at Vercel (a `…vercel-dns…` name and/or IP addresses).

2. Open your existing website at `https://chakradharishiva.xyz` and `https://www.chakradharishiva.xyz`.

   **You should see:** your old site, exactly as before.

3. Send a test email to an address on the domain (if you use email there).

   **You should see:** it arrives.

4. In the `ledger` project → **Settings** → **Domains**, the list contains exactly **one** custom
   entry: `*.chakradharishiva.xyz`.

> Note: `docs/PROMPT.md` states that Vercel serves an exact domain on one project ahead of a
> wildcard on another. That is how it is expected to work, but the current Vercel docs do not say
> so in writing — which is why check 2 matters. If the old site ever shows the Ledger 404 instead,
> remove the wildcard from the `ledger` project (that instantly restores the old behaviour) and
> ask for help before trying again.

---

## 10. Deployment Protection and the bypass secret

This adds the Vercel login in front of the app: only your signed-in Vercel account gets through, on
the secret address and on every `…vercel.app` address.

1. `ledger` project → **Settings** → **Deployment Protection**.
2. In the **Vercel Authentication** section, switch the toggle **on**.
3. In the drop-down next to it choose **All Deployments** (not "Standard Protection" — that one
   leaves production custom domains open). Click **Save**.

   **You should see:** Vercel Authentication enabled for All Deployments. Open the project's
   `…vercel.app` address in a private browser window: you are sent to a Vercel login page instead
   of the app.

4. On the same page find **Protection Bypass for Automation**. Create a secret and give it the
   name/note `github-actions`. Copy the generated value into your password manager as
   `VERCEL_BYPASS`. This is `<bypass-secret>`: it lets the scheduled jobs (section 15) and the
   header check (section 13) through the Vercel login by sending the header
   `x-vercel-protection-bypass`.
5. Redeploy once (**Deployments** → newest → **⋯** → **Redeploy**) so the deployment knows the new
   secret.

**You should see:** one bypass secret listed. Treat it like a password: it goes into your password
manager and (later) GitHub Actions secrets — never into code.

Facts checked in the Vercel docs: Vercel Authentication, the **All Deployments** scope, and
Protection Bypass for Automation are all available on the free Hobby plan. Password Protection (Pro,
paid add-on) and Trusted IPs (Enterprise) are not — ignore them.

---

## 11. Firewall rules

Hobby allows **3 custom rules** per project, one of which may be a rate-limit rule. You create all
three in **Log** mode (they only record what they _would_ do), check, and then switch them to
enforce.

Do this section only after section 9 shows a valid certificate.

### 11.1 Create the rules in Log mode

1. `ledger` project → **Firewall** in the sidebar → **⋯** (top right) → **Configure**.
2. Click **Add New…** → **Rule** (on some screens the button reads **+ New Rule**). Ignore the
   "describe your rule" text box and fill in the form by hand.

**Rule 1 — Host allow-list**

- Name: `Host allow-list`
- **If:** `Hostname` — `Does not equal` — `<secret-host>` (type your real secret address)
- **Then:** `Log`
- **Save Rule**

**Rule 2 — Rate limit auth**

- Name: `Rate limit auth`
- **If:** `Request Path` — `Starts with` — `/api/auth`
- **Then:** `Rate Limit` (the first time, a **Rate Limiting Pricing** dialog appears → **Continue**;
  Hobby includes 1,000,000 allowed requests, far more than you will use)
- Strategy: **Fixed Window**. **Time Window:** `60` seconds. **Request Limit:** `10`. Key: **IP
  Address**.
- Follow-up action (the second **Then**): `Log` for now
- **Save Rule**

**Rule 3 — Block scanners**

- Name: `Block scanners`
- **If:** `Request Path` — `Matches expression` — `/wp-|\.php$|/\.env|/\.git`
- **Then:** `Log`
- **Save Rule**

3. Make sure the order is 1, 2, 3 (drag to reorder if needed). Click **Review Changes** (top
   right) → **Publish**.

**You should see:** three rules listed as active, all logging. Changes apply immediately; no
redeploy is needed.

### 11.2 Check what the rules catch

1. In a browser, visit (a) the project's `…vercel.app` address, (b) a made-up subdomain such as
   `https://nothing-here.chakradharishiva.xyz`, and (c) `https://<secret-host>/wp-login.php`.
2. Go back to **Firewall** (the overview page) and pick each rule from the traffic drop-down.
   The view covers roughly the last 10 minutes.

**You should see:** (a) and (b) counted under `Host allow-list`; (c) counted under `Block
scanners`; and **no** request to `<secret-host>` counted under `Host allow-list`. If your secret
address shows up under rule 1, the hostname in the rule has a typo — fix it before going on.

### 11.3 Switch to enforcing

1. **Firewall** → **⋯** → **Configure**. Open each rule and change:
   - Rule 1: **Then** → `Deny`
   - Rule 2: follow-up action → `Too Many Requests (429)`
   - Rule 3: **Then** → `Deny`
2. **Save Rule** on each, then **Review Changes** → **Publish**.

**You should see:** the `…vercel.app` address and any made-up subdomain now show a Vercel
"Forbidden"-style block page; `https://<secret-host>/` still gets as far as the Vercel login.

Good to know:

- Requests blocked by the firewall do not count against your Hobby usage.
- Preview and `…vercel.app` addresses are now unreachable for everyone, including you. That is
  intended; testing happens on your laptop.
- If you lock yourself out, you can always edit the rules in the Vercel dashboard — the dashboard
  is not behind this firewall.
- The wildcard certificate renews through DNS, not through a web request, so rule 1 cannot break
  renewals.

---

## 12. First run

1. On your laptop, in a normal browser window, open:

   ```text
   https://<secret-host>/<UNLOCK_PATH>
   ```

   Type or paste it straight into the address bar. Do not send it to yourself through a chat app
   or email (those generate link previews).

2. Vercel asks you to log in (or lets you straight through if you already are).

   **You should see:** a page titled **Set up Ledger** asking for a setup token. If you see a plain
   404 instead, check: is the address exactly right, including the unlock path? Do `ALLOWED_HOST`,
   `UNLOCK_PATH` and `WEBAUTHN_ORIGIN` in Vercel match your password manager? Did you redeploy after
   adding them?

3. Work through the five wizard steps:
   1. **Set up Ledger** — paste `SETUP_TOKEN` from your password manager.
   2. **Create a passkey** — name the device (e.g. "MacBook") and approve with Touch ID / Face ID.
   3. **Add an authenticator app** — click **Show QR code**, scan it with your authenticator app,
      enter the six-digit code.
   4. **Save your recovery codes** — copy all ten into your password manager, and print them. They
      are shown only once.
   5. **Almost done** — pick your preferences.

   **You should see:** the app's home screen.

4. Lock the app, open the unlock address again, and unlock with your passkey. Then try once with
   an authenticator code.

   **You should see:** both ways let you in.

5. **Delete the setup token.** Vercel → `ledger` → **Settings** → **Environment Variables** → find
   `SETUP_TOKEN` → **⋯** → **Delete**. Then **Deployments** → newest → **⋯** → **Redeploy**.

   **You should see:** `SETUP_TOKEN` gone from the list, a fresh deployment, and the unlock address
   now showing the normal unlock screen (never the setup wizard again). Delete `SETUP_TOKEN` from
   your password manager note too — it is useless now.

6. On your phone, open the same unlock address in the browser, log in to Vercel, unlock with the
   authenticator code, then go to **Settings → Security** in the app and add a passkey for the
   phone.

> **If the Vercel login misbehaves on your phone** (asks you to log in on every launch, or loops
> forever — this can happen once the app is installed to the home screen in a later milestone,
> because the Vercel login cookie is tied to one address and one browser storage area): go to
> **Settings** → **Deployment Protection** and change the scope from **All Deployments** to
> **Standard Protection**. The `…vercel.app` addresses stay behind the Vercel login, and the secret
> address is then protected by firewall rule 1, the app's stealth 404 and your passkey. Record the
> outcome in `docs/DECISIONS.md`.

---

## 13. Verification checklist

Tick these off one by one.

1. **Certificate logs show only the wildcard.** Open <https://crt.sh/?q=chakradharishiva.xyz> (search
   for the bare domain — **never type your secret label into crt.sh or any other website**).

   **You should see:** entries for `chakradharishiva.xyz`, `www.chakradharishiva.xyz` and
   `*.chakradharishiva.xyz` — and no entry containing your secret label. New certificates can take
   a few minutes to appear.

2. **Other subdomains are denied.**

   ```bash
   curl -sI https://nothing-here.chakradharishiva.xyz | head -n 1
   ```

   **You should see:** a `403` status line.

3. **The `…vercel.app` address is denied.** Open the project's `…vercel.app` address in a private
   window.

   **You should see:** a blocked/forbidden page, not the app and not a login form.

4. **No session means nothing is there.** In a private window where you are logged in to Vercel but
   not unlocked in Ledger, open `https://<secret-host>/` and `https://<secret-host>/settings`.

   **You should see:** a plain 404 on both. Only the full unlock address shows anything.

5. **Security headers.** Load the bypass secret without it landing in your shell history, then run
   the check (paste `<bypass-secret>` when asked):

   ```bash
   read -s "VERCEL_BYPASS?Paste the Vercel bypass secret: " && export VERCEL_BYPASS
   pnpm check:headers https://<secret-host>/<UNLOCK_PATH>
   unset VERCEL_BYPASS
   ```

   **You should see:**

   ```text
   HTTP 200
   ✓ All security headers look right.
   ```

   Afterwards remove that line from your shell history (it contains the secret address), e.g. close
   the terminal and delete the matching line from `~/.zsh_history`.

6. **Old website still works.** `https://chakradharishiva.xyz` and
   `https://www.chakradharishiva.xyz` load your existing site.
7. **Email still works.** Send a message to an address on the domain and confirm it arrives. If you
   use Namecheap Email Forwarding, test every alias.
8. **Only `main` deploys.** In Vercel → `ledger` → **Deployments**, every deployment is marked
   **Production** from branch `main`; there are no Preview deployments.
9. **Production settings are Production-only.** In **Settings** → **Environment Variables**, every
   variable shows **Production** only.
10. **Domains list.** `ledger` → **Settings** → **Domains** shows `*.chakradharishiva.xyz` and
    nothing else of yours.

If any check fails, fix it before you start entering real financial data.

---

## 14. What to save in your password manager

Create one entry (or folder) called "Ledger" containing:

- The full secret address and unlock link: `https://<secret-host>/<UNLOCK_PATH>`
- The app's **ten recovery codes** (also keep a printed copy somewhere safe)
- All environment variable values from section 7 — Vercel can never show them to you again:
  `APP_ENCRYPTION_KEY`, `SESSION_SECRET`, `ALLOWED_HOST`, `UNLOCK_PATH`, `WEBAUTHN_RP_ID`,
  `WEBAUTHN_ORIGIN`, `CRON_SECRET`, `DATABASE_URL`, `DATABASE_URL_UNPOOLED`
- `BACKUP_DATABASE_URL` (the read-only `ledger_backup` connection string) and its password
- `VERCEL_BYPASS` (the Protection Bypass for Automation secret)
- The `ledger-dev` connection strings (clearly labelled as development)
- Your DNS backup from section 1 (records, nameserver setting, mail setting, screenshots)
- Which DNS option you chose (A or B), and for B a reminder: "never delete the two
  `_acme-challenge` NS rows"
- Logins and 2FA recovery codes for **Vercel**, **Neon**, **GitHub** and **Namecheap**
- Later (section 15): the `age` **private** key for backups

The most important single item is `APP_ENCRYPTION_KEY`. Without it, encrypted fields and receipts
in a restored backup cannot be read.

---

## 15. Scheduled jobs and backups

Two GitHub Actions workflows look after the app from outside:

- **`jobs.yml`** calls the app once an hour so that exchange rates, recurring items and reminders
  happen even when you do not open the app.
- **`backup.yml`** makes an encrypted copy of the database every night and stores it in the
  `ledger-backups` Blob store.

Both skip quietly (green, with a "Skipped" notice) until the values below exist, so nothing turns
red while you work through this section. How backups work and how to restore one is explained in
`docs/RUNBOOK.md`.

You need the GitHub command-line tool. `gh secret set NAME` asks you to paste the value and shows
nothing, so secrets never land in your shell history:

```bash
brew install gh age
gh auth login          # choose GitHub.com → HTTPS → Login with a web browser
gh repo view --json nameWithOwner --jq .nameWithOwner
```

**You should see:** `StardustModulator/ledger` (run all `gh` commands from the project folder).

### 15.1 Create the backup key pair (on your laptop only)

Backups are locked with a **public** key, which may be known to anyone, and can only be opened with
the matching **private** key, which must never leave your hands.

1. Create the key pair:

   ```bash
   mkdir -p ~/.config/ledger && chmod 700 ~/.config/ledger
   age-keygen -o ~/.config/ledger/age-key.txt
   ```

   **You should see:** one line, `Public key: age1…`. The file `~/.config/ledger/age-key.txt` now
   holds the private key (a line starting with `AGE-SECRET-KEY-`).

2. Store the **private** key in two more places, now:
   - Password manager, entry "Ledger", field `age private key`: run
     `pbcopy < ~/.config/ledger/age-key.txt` and paste (this copies the whole file, three lines).
   - On paper: `lpr ~/.config/ledger/age-key.txt`, or write the `AGE-SECRET-KEY-…` line down by
     hand. Keep it with your recovery codes.

   The private key goes **nowhere else**: not into GitHub, not into Vercel, not into a chat or an
   email. If it is lost, every existing backup is unreadable forever (RUNBOOK → "Lost the age
   private key").

3. Give GitHub the **public** key as a repository _variable_ (not a secret — it is not sensitive):

   ```bash
   gh variable set AGE_PUBLIC_KEY --body "$(age-keygen -y ~/.config/ledger/age-key.txt)"
   gh variable list
   ```

   **You should see:** `AGE_PUBLIC_KEY` with a value starting `age1`.

### 15.2 Check the Postgres version

`pg_dump` must be at least as new as the database it copies.

1. Neon Console → `ledger` project → **SQL Editor** → run `SHOW server_version;`.
2. Look at the number before the dot (for example `17.5` → **17**).
3. If it is not 17, open `.github/workflows/backup.yml`, change `PG_MAJOR: "17"` to your number,
   commit and push. Use the same number wherever this guide or the runbook says `postgres:17`.
4. Do the same check in the `ledger-dev` project. Its number must be the same or higher, otherwise
   a backup cannot be restored into it.

### 15.3 Get the access token for the `ledger-backups` store

The backup job runs on GitHub, outside Vercel, so it cannot use the password-less login the app
uses. It needs a **read-write token** for the store. Vercel's documented way to get one is to
_connect_ the store to a project and ask for a token to be added to that connection; the token
appears as an environment variable, which you then copy into GitHub.

You will connect `ledger-backups` to the `ledger` project's **Development** environment only.
Development variables are never given to the deployed app, so the running app never holds this
token, and the prefix `BACKUPS` keeps the variable from clashing with the receipts store's
`BLOB_STORE_ID`.

1. In Terminal, update the Vercel CLI (the `storage` commands are recent), make a scratch folder
   and link it to the project:

   ```bash
   npm i -g vercel@latest
   mkdir ~/ledger-token-tmp && cd ~/ledger-token-tmp
   vercel link --yes --project ledger
   ```

2. Preview the connection, then create it:

   ```bash
   vercel storage connect ledger-backups --environment development --auth token --add-rw-token --prefix BACKUPS --dry-run
   vercel storage connect ledger-backups --environment development --auth token --add-rw-token --prefix BACKUPS --yes
   ```

   **You should see:** the preview listing one environment (`development`) and one variable to add
   whose name ends in `READ_WRITE_TOKEN` (expected: `BACKUPS_READ_WRITE_TOKEN`).

   _Dashboard alternative:_ **Storage** → `ledger-backups` → **Projects** tab → **Connect to
   Project** → project `ledger` → untick **Production** and **Preview**, tick **Development** →
   tick **Add a read-write token env var to this connection** → **Custom Environment Variable
   Prefix**: `BACKUPS` → connect.

3. Download the Development variables into a file and confirm the token is there:

   ```bash
   vercel env pull .env.token --environment=development
   grep -c 'READ_WRITE_TOKEN=' .env.token
   grep 'READ_WRITE_TOKEN=' .env.token | cut -d= -f2- | tr -d '"\n' | wc -c
   ```

   **You should see:** `1`, and then a number well above 40 (the length of the token; the token
   itself is not shown). If the second number is tiny, the file holds a placeholder instead of the
   real value: stop here and do not continue with an empty token.

4. Save the token in your password manager as `BACKUP_BLOB_TOKEN` (you need it again for every
   restore drill). This copies it to the clipboard without showing it:

   ```bash
   grep 'READ_WRITE_TOKEN=' .env.token | cut -d= -f2- | tr -d '"\n' | pbcopy
   ```

   Paste it into the password manager. It is one long random-looking string.

5. Give it to GitHub straight from the file, then delete the scratch folder:

   ```bash
   grep 'READ_WRITE_TOKEN=' .env.token | cut -d= -f2- | tr -d '"\n' | gh secret set BACKUP_BLOB_TOKEN --repo StardustModulator/ledger
   cd ~ && rm -rf ~/ledger-token-tmp
   ```

6. Check that Production is untouched: Vercel → `ledger` project → **Settings** → **Environment
   Variables**. `BLOB_STORE_ID` (Production) is still there, and the new `BACKUPS_…` variable is
   listed for **Development** only.

Keep the connection in place. Treat the token like a password: anyone holding it can read, replace
or delete the (encrypted) backup files — but cannot decrypt them.

> Source for this procedure: <https://vercel.com/docs/vercel-blob/using-blob-sdk#read-write-tokens>
> ("select **Add a read-write token env var to this connection** … The checkbox appears … in the
> store's **Projects** tab when you select **Connect to Project**"), <https://vercel.com/docs/vercel-blob>
> ("When to use a read-write token": code that runs outside Vercel, such as a CI job) and
> <https://vercel.com/docs/cli/storage> (`connect --auth token --add-rw-token --prefix`). The docs
> describe no way to create a token for a store without a project connection.

### 15.4 Add the remaining GitHub secrets

Run each command in the project folder, paste the value from your password manager when asked, and
press Enter. Nothing is shown while you paste.

```bash
gh secret set APP_URL
gh secret set VERCEL_BYPASS
gh secret set CRON_SECRET
gh secret set BACKUP_DATABASE_URL
```

| Secret                | Value to paste                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------- |
| `APP_URL`             | `https://<secret-host>` — with `https://`, without a path and without a slash at the end      |
| `VERCEL_BYPASS`       | the Protection Bypass for Automation secret from section 10                                   |
| `CRON_SECRET`         | exactly the `CRON_SECRET` you put into Vercel in section 7                                    |
| `BACKUP_DATABASE_URL` | the read-only `ledger_backup` connection string from section 5.3 (host **without** `-pooler`) |
| `BACKUP_BLOB_TOKEN`   | already added in 15.3                                                                         |

```bash
gh secret list
```

**You should see:** five secrets — `APP_URL`, `BACKUP_BLOB_TOKEN`, `BACKUP_DATABASE_URL`,
`CRON_SECRET`, `VERCEL_BYPASS`. GitHub never shows their values again, and it replaces them with
`***` if they ever appear in a log. `APP_URL` is a secret because the address itself is one; the
workflows additionally throw away everything `curl` prints.

**Optional — also back up receipt files.** Receipts live in the `ledger-receipts` store and are
already encrypted by the app. To copy new ones into `ledger-backups` every night, get a token for
`ledger-receipts` the same way as in 15.3 (same commands, with `ledger-receipts` instead of
`ledger-backups`, prefix `RECEIPTS`, and again **Development only** so Production keeps using its
password-less login) and store it as the secret `RECEIPTS_BLOB_TOKEN`. Without this secret the
backup simply skips receipts.

### 15.5 Run each workflow once by hand

1. Scheduled jobs:

   ```bash
   gh workflow run jobs.yml
   sleep 5 && gh run watch
   ```

   **You should see:** a green tick and the log line `Jobs ran (HTTP 200).` In the app, **Settings**
   shows a fresh "last run" time for the scheduled jobs.

   If it fails, the log names the HTTP status: `401`/`403` → `VERCEL_BYPASS` is wrong (or section 10
   step 5, the redeploy, was skipped); `404` → `CRON_SECRET` or `APP_URL` is wrong; `000` →
   `APP_URL` is misspelt. Set the secret again with `gh secret set …` and re-run.

2. Backup:

   ```bash
   gh workflow run backup.yml
   sleep 5 && gh run watch
   ```

   **You should see:** a green tick, and in the log `Created ledger-….dump.age (… bytes, encrypted)`,
   `Uploaded daily/ledger-….dump.age`, `Copied to monthly/…` (first run of a month) and `Reported to
the app (HTTP 200).` In the app, **Settings → Data & backups** shows the new backup.

   If the "Dump and encrypt" step fails with `permission denied for table …`, run the SQL from
   section 5.3 again (without the `CREATE ROLE` line). If it complains about a `server version
mismatch`, redo 15.2.

From now on both run by themselves: jobs every hour, the backup every night at 08:15 UTC (about
3 a.m. US Eastern). On github.com the same buttons are under **Actions** → workflow name → **Run
workflow**. GitHub emails you if a run fails.

> Hourly jobs use roughly 720 of the 2,000 free GitHub Actions minutes a private repository gets
> each month. If CI ever pushes you over, change `17 * * * *` to `17 */2 * * *` in `jobs.yml`.

### 15.6 Run the first restore drill

A backup only counts once it has been restored. Do the drill now, and then once a month:
`docs/RUNBOOK.md` → **Restore drill (monthly)**. In short:

```bash
read -s "RESTORE_DATABASE_URL?Paste the ledger-dev connection string (the one WITHOUT -pooler): " && export RESTORE_DATABASE_URL && echo
read -s "BACKUP_BLOB_TOKEN?Paste BACKUP_BLOB_TOKEN: " && export BACKUP_BLOB_TOKEN && echo
export PG_BIN_DOCKER_IMAGE=postgres:17     # needs Docker Desktop running; or: brew install libpq (see runbook)
pnpm backup:restore-drill --yes
```

**You should see:** a summary of row counts and balance totals ending in `RESTORE DRILL PASSED`. If
you have not created any account in the app yet, add `--allow-empty`.

Finally, add to your password manager entry (section 14): the `age` private key and
`BACKUP_BLOB_TOKEN`.

---

## Appendix: where each fact was checked

| Topic                                        | Official page                                                                                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deployment Protection scopes and plans       | <https://vercel.com/docs/deployment-protection>                                                                                                         |
| Vercel Authentication                        | <https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication>                                                    |
| Protection Bypass for Automation             | <https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation>                                    |
| Firewall custom rules, limits, rate limiting | <https://vercel.com/docs/vercel-firewall/vercel-waf/custom-rules>, `/usage-and-pricing`, `/rate-limiting`, `/rule-configuration`                        |
| Wildcard domains and `_acme-challenge`       | <https://vercel.com/docs/domains/working-with-domains/add-a-domain>                                                                                     |
| Nameservers and DNS records                  | <https://vercel.com/docs/domains/managing-nameservers>, <https://vercel.com/docs/domains/managing-dns-records>                                          |
| `git.deploymentEnabled`                      | <https://vercel.com/docs/project-configuration/git-configuration>                                                                                       |
| Function regions                             | <https://vercel.com/docs/functions/configuring-functions/region>                                                                                        |
| Private Blob stores, OIDC, pricing           | <https://vercel.com/docs/vercel-blob/private-storage>, <https://vercel.com/docs/vercel-blob/usage-and-pricing>                                          |
| Config / Secret environment variables        | <https://vercel.com/docs/environment-variables/sensitive-environment-variables>                                                                         |
| Git Fork Protection                          | <https://vercel.com/docs/project-configuration/security-settings>                                                                                       |
| Toolbar and comments                         | <https://vercel.com/docs/vercel-toolbar/managing-toolbar>                                                                                               |
| Two-factor authentication and passkeys       | <https://vercel.com/docs/two-factor-authentication>                                                                                                     |
| Neon plans, snapshots, restore window        | <https://neon.com/docs/introduction/plans>, <https://neon.com/docs/guides/backup-restore>                                                               |
| Neon read-only roles                         | <https://neon.com/docs/manage/database-access>                                                                                                          |
| Neon + Vercel Marketplace integration        | <https://neon.com/docs/guides/vercel-managed-integration>                                                                                               |
| Namecheap host records (incl. NS)            | <https://www.namecheap.com/support/knowledgebase/article.aspx/434/2237/how-do-i-set-up-host-records-for-a-domain/>                                      |
| Namecheap nameserver change                  | <https://www.namecheap.com/support/knowledgebase/article.aspx/767/10/how-to-change-dns-for-a-domain/>                                                   |
| Namecheap email redirect needs Namecheap DNS | <https://www.namecheap.com/support/knowledgebase/article.aspx/323/46/why-cant-i-modify-email-domain-redirect-and-host-records-in-my-namecheap-account/> |

# Ledger — Runbook

What to do, step by step, when something needs looking after. Written for the owner of the app, not
for a developer: every step says where to click or which command to paste.

Words used below:

- **Terminal** — the Terminal app on your Mac, opened in the project folder.
- **`<…>`** — a placeholder. Replace it, including the angle brackets, with your own value.
- **Password manager** — where section 14 of `docs/DEPLOY.md` told you to keep the secret values.

---

## Backups: how they work

There are two independent safety nets.

**1. Neon instant restore (covers the last 6 hours).** Neon, the database provider, remembers every
change for 6 hours on the free plan. If you delete or break something and notice quickly, you can
rewind the whole database to a moment before the mistake. Nothing needs to be set up for this.

**2. A nightly encrypted backup (covers the last 30 days, plus 12 months of monthly copies).**

1. Every night at about 3 a.m. US Eastern time (08:15 UTC; 4 a.m. in summer), GitHub runs the
   workflow `.github/workflows/backup.yml`.
2. It connects to the production database with the **read-only** account `ledger_backup` and
   exports everything with `pg_dump`.
3. The export is encrypted immediately with `age`, using your **public** key. A public key can only
   lock; it cannot unlock. The matching **private** key exists only on your laptop, in your
   password manager and on paper. Nobody at GitHub or Vercel — and nobody who breaks into either —
   can read a backup.
4. The encrypted file, named like `ledger-2026-11-23T0815Z.dump.age`, is uploaded to the private
   Vercel Blob store **`ledger-backups`**:
   - `daily/` — every night's backup. The newest **30** are kept; older ones are deleted.
   - `monthly/` — the first backup of each month. The newest **12** are kept.
   - `receipts/` — copies of receipt files (already encrypted by the app). Only if the optional
     secret `RECEIPTS_BLOB_TOKEN` was added.
5. The workflow tells the app the result, which you can see in the app under **Settings →
   Backups** (time and size of the last backup).

**How you notice a problem:** GitHub emails you when a workflow run fails, and the app's **Settings
→ Backups** page stops showing a fresh backup. You can also look at the repository's **Actions** tab
→ **Nightly backup**: every night should have a green tick.

**What a backup does _not_ contain:** your `APP_ENCRYPTION_KEY`. Account names, notes and receipts
are encrypted inside the database with that key, so a restored backup is only readable by an app
that has the same key. Keep it in your password manager (DEPLOY.md section 14).

**To run a backup right now** (for example before a risky change):

```bash
gh workflow run backup.yml
gh run watch
```

or on github.com: **Actions** → **Nightly backup** → **Run workflow** → **Run workflow**.

---

## Restore drill (monthly)

A backup that has never been restored is only a hope. Once a month — put a reminder in your
calendar — run the drill. It downloads the newest backup, decrypts it with your private key, loads
it into the **`ledger-dev`** practice database, and checks that the numbers are consistent. It never
touches the real database, and it refuses to run if you point it at the real one by mistake.

It runs **only on your laptop**, never on GitHub, because it needs the private key. It takes about
two minutes.

### What you need (one-time)

1. The `age` program and your private key file:

   ```bash
   brew install age
   ls -l ~/.config/ledger/age-key.txt
   ```

   **You should see:** one line ending in `age-key.txt`. If the file is missing (new laptop), create
   the folder and put the key back from your password manager:

   ```bash
   mkdir -p ~/.config/ledger && chmod 700 ~/.config/ledger
   pbpaste > ~/.config/ledger/age-key.txt    # after copying the key text from the password manager
   chmod 600 ~/.config/ledger/age-key.txt
   ```

2. The Postgres tools `pg_restore` and `psql`, in **one** of these two ways:
   - **Docker (nothing to install if Docker Desktop is already there):** start Docker Desktop, and
     in step 3 below also run `export PG_BIN_DOCKER_IMAGE=postgres:17`. The drill then borrows the
     tools from that Docker image.
   - **Homebrew:**

     ```bash
     brew install libpq
     export PATH="$(brew --prefix libpq)/bin:$PATH"
     pg_restore --version
     ```

     Run the `export PATH=…` line again in every new Terminal window before the drill.

   The number (`17`) must be the same as, or higher than, your Neon database's Postgres version
   (`PG_MAJOR` in `.github/workflows/backup.yml`).

3. The project's packages: `pnpm install`.

### The drill

1. Open Terminal in the project folder.
2. Give the drill the two secret values **without** typing them into the command line (so they do
   not end up in your shell history). Run each line, paste the value from your password manager
   when asked, and press Enter. Nothing is shown while you paste.

   ```bash
   read -s "RESTORE_DATABASE_URL?Paste the ledger-dev connection string (the one WITHOUT -pooler): " && export RESTORE_DATABASE_URL && echo
   read -s "BACKUP_BLOB_TOKEN?Paste BACKUP_BLOB_TOKEN: " && export BACKUP_BLOB_TOKEN && echo
   ```

3. Only if you use Docker for the Postgres tools:

   ```bash
   export PG_BIN_DOCKER_IMAGE=postgres:17
   ```

4. Run it. `--yes` confirms that everything currently in `ledger-dev` may be replaced.

   ```bash
   pnpm backup:restore-drill --yes
   ```

5. Read the summary. **You should see** something like this, ending in `RESTORE DRILL PASSED`:

   ```text
   Backup file: ledger-2026-11-23T0815Z.dump.age (48453 bytes, still encrypted)
   Restore finished without errors.

   What the restored database contains
     Accounts:            3
     Categories:          42
     Transactions:        518
     Transaction splits:  530
     Newest transaction:  2026-11-22
   Balance totals per currency (opening balances + all transactions)
     INR          250,000.00   across 1 account(s)
     USD            5,954.01   across 2 account(s)
   Checks
     Splits add up to each transaction amount:  ok
     Every transfer has exactly two sides:      ok
     Backup is not empty:                       ok

   RESTORE DRILL PASSED
   ```

6. Sanity-check three things yourself:
   - the date in the file name is last night's (or today's);
   - "Newest transaction" is the last day you entered something;
   - the balance totals look like what the app shows (they include every account, archived ones
     too, so small differences from the net-worth screen are normal).

7. Close the Terminal window. That forgets the two secret values.

### If the drill fails

| Message                                                  | What it means and what to do                                                                                                                                                                                                  |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Decryption failed`                                      | The key file is not the one the backup was locked with, or the file is damaged. Check that `~/.config/ledger/age-key.txt` matches the key in your password manager. If the key is gone, see "Lost the age private key" below. |
| `"pg_restore" is not installed`                          | Do step 2 of "What you need" again (Docker running, or the `export PATH=…` line).                                                                                                                                             |
| `pg_restore reported errors` mentioning a version        | The Postgres tools are older than the database. Use a higher number in `PG_BIN_DOCKER_IMAGE`, or `brew upgrade libpq`.                                                                                                        |
| `points at the same database host as DATABASE_URL`       | You pasted the **production** connection string. Paste the `ledger-dev` one.                                                                                                                                                  |
| `The backup store has no backups under daily/ yet`       | No nightly backup has succeeded yet. Run one by hand (see the previous section) and look at the Actions tab.                                                                                                                  |
| `splits do not add up` / `do not have exactly two sides` | The backup restored, but the data inside is inconsistent. The same problem is in the live database: do not ignore it. Note the message and investigate (or ask a developer) before entering more data.                        |
| `The backup contains no accounts`                        | The backup is empty. If you really have not created any account yet, run `pnpm backup:restore-drill --yes --allow-empty`. Otherwise treat it as a failed backup.                                                              |

To practise on a backup file you already have on disk (no download, no token needed):

```bash
pnpm backup:restore-drill --yes --file <path-to-file.dump.age>
```

---

## Restoring for real after data loss

Stay calm and do not enter new data until you are done — anything typed in after the moment you
restore to will be lost. Pick the first method that fits.

### Method 1 — Neon instant restore (the mistake happened less than 6 hours ago)

This rewinds the production database to a moment you choose. It is fast, and Neon keeps the
"before" state so you can undo it.

1. Work out the time just **before** things went wrong (for example "today 14:20"). When unsure,
   go a few minutes earlier.
2. Sign in at <https://console.neon.tech> and open the **`ledger`** project (not `ledger-dev`).
3. In the sidebar open **Backup & restore**.
4. Click the date and time selector, choose your time, and click **Restore**.
5. In the window that opens, click **Preview data** if you want to look first (the **Tables** view
   lets you browse the data as it was), then click **Restore** to confirm.

   **You should see:** the restore finishing within seconds. On the **Branches** page there is now
   an extra branch named `production_old_<timestamp>` (or `main_old_…`): that is the state from
   just before the restore, kept by Neon in case you change your mind.

6. Open the app and check that the data is right. You may have to unlock again.
7. When you are sure, delete the `…_old_…` branch (**Branches** → **⋯** → **Delete**), because the
   free plan's storage and branch count are limited.

If the time you need is more than 6 hours ago, Neon cannot help: use method 2.

### Method 2 — the encrypted nightly backup

Use this when the mistake is older than 6 hours, or the Neon project itself is gone. You go back to
the state at about 3 a.m. of the chosen day.

**Step A — prove the backup is good, on `ledger-dev`.** Run the restore drill from the previous
section. If it does not end in `RESTORE DRILL PASSED`, stop and fix that first. To restore an
older night instead of the newest, list the files, download the one you want, and run the drill
with `--file`:

```bash
vercel blob list --prefix daily/ --limit 40 --rw-token "$BACKUP_BLOB_TOKEN"
vercel blob get daily/<file> --access private --rw-token "$BACKUP_BLOB_TOKEN" --output <file>
pnpm backup:restore-drill --yes --file <file>
```

(Use `monthly/` instead of `daily/` to go further back.)

**Step B — get the backup file onto your laptop.** In the same Terminal window (the token is still
set):

```bash
pnpm backup:restore-drill --download-only
```

**You should see:** `Saved ledger-….dump.age (… bytes, still encrypted)`, and that file in the
project folder. (Skip this if you already downloaded a specific file in step A.)

**Step C — keep a copy of the broken state** (skip if the database no longer exists). Neon Console
→ `ledger` project → **Backup & restore** → **Create snapshot**. The free plan allows one manual
snapshot, so delete the old one first if asked.

**Step D — if the Neon project is gone entirely,** create it again exactly as in `docs/DEPLOY.md`
section 5.1, put the two new connection strings into Vercel (**Settings → Environment Variables**:
`DATABASE_URL`, `DATABASE_URL_UNPOOLED`) and your password manager, and redeploy. Otherwise skip
this step.

**Step E — restore into production.** This replaces everything in the production database.

1. Paste the production **owner** connection string — `DATABASE_URL_UNPOOLED` from your password
   manager, **not** the `ledger_backup` one, which can only read:

   ```bash
   read -s "PROD_URL?Paste DATABASE_URL_UNPOOLED (production): " && export PROD_URL && echo
   ```

2. Run **one** of these, replacing `<file>` with the file name from step B.

   With Homebrew's Postgres tools:

   ```bash
   age -d -i ~/.config/ledger/age-key.txt <file> \
     | pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$PROD_URL"
   ```

   With Docker:

   ```bash
   age -d -i ~/.config/ledger/age-key.txt <file> \
     | docker run --rm -i --network host -e PROD_URL postgres:17 \
         sh -c 'pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$PROD_URL"'
   ```

   **You should see:** nothing at all, after a few seconds. No output means no errors.

**Step F — give the backup account its read permission back.** The restore recreated the tables,
so run the `GRANT …` and `ALTER DEFAULT PRIVILEGES …` lines from `docs/DEPLOY.md` section 5.3 again
in the Neon **SQL Editor** (everything in that SQL block except the `CREATE ROLE` line; if the
project was recreated in step D, run the whole block).

**Step G — check.**

1. Open the app, unlock, and look at balances and the latest transactions. Anything entered after
   the backup was made is missing; re-enter it.
2. Run a backup by hand and make sure it is green: `gh workflow run backup.yml`, then
   `gh run watch`.
3. Delete the downloaded file: `rm <file>`. Close the Terminal window.

If the app shows unreadable names or notes after a restore, the `APP_ENCRYPTION_KEY` in Vercel is
not the one the data was encrypted with. Put the original key (password manager) back and redeploy.

Receipt files live in the separate Blob store `ledger-receipts` and are not affected by a database
restore. If that store itself was lost and `RECEIPTS_BLOB_TOKEN` had been set up, the encrypted
copies are under `receipts/` in `ledger-backups`.

---

## Lost the age private key

**What it means.** Every backup made so far was locked with the matching public key and can
**never** be opened again — not by you, not by anyone. Your live data in the app is completely
unaffected. What you have lost is the ability to restore from the existing backup files, so fix it
today.

1. Look once more: password manager entry "Ledger", the printed copy, and
   `~/.config/ledger/age-key.txt` on any laptop you have used. If you find it, put it back (see
   "What you need" in the restore drill section) and stop here.
2. Make a new key pair on your laptop:

   ```bash
   mkdir -p ~/.config/ledger && chmod 700 ~/.config/ledger
   mv ~/.config/ledger/age-key.txt ~/.config/ledger/age-key.old.txt 2>/dev/null
   age-keygen -o ~/.config/ledger/age-key.txt
   ```

   **You should see:** `Public key: age1…`.

3. Save the **private** key in two places right now: copy it into the password manager
   (`pbcopy < ~/.config/ledger/age-key.txt`, then paste), and print it
   (`lpr ~/.config/ledger/age-key.txt`, or write the `AGE-SECRET-KEY-…` line down by hand).
4. Tell GitHub the new **public** key (starting with `age1`):

   ```bash
   gh variable set AGE_PUBLIC_KEY --body "$(age-keygen -y ~/.config/ledger/age-key.txt)"
   ```

5. Make a fresh backup with the new key and wait for the green tick:

   ```bash
   gh workflow run backup.yml
   gh run watch
   ```

6. Prove the new key works: run the restore drill (previous section). It must end in
   `RESTORE DRILL PASSED`.
7. The old backup files are now useless. They disappear by themselves as newer ones replace them
   (30 days for `daily/`, 12 months for `monthly/`). Leaving them there does no harm.

**If the key was stolen or exposed rather than lost** (for example it was pasted somewhere public):
do steps 2–6 as well, then delete **all** older files in `ledger-backups` by hand (Vercel dashboard →
**Storage** → `ledger-backups`, or `vercel blob delete <path> --rw-token "$BACKUP_BLOB_TOKEN"` for
each file), because whoever has the old key could read them if they ever got hold of the files.

## Deploying a change

1. Make the change on your laptop and run the checks: `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e`.
2. Commit and `git push`. GitHub Actions runs the same checks (the **CI** workflow).
3. Vercel builds and deploys `main` automatically. Other branches never deploy (`vercel.json`).
4. Open the app and check the screen you changed.

If the change includes a new file in `drizzle/` (a database migration), do **Migrating the database**
_before_ pushing, otherwise the new code will run against the old tables.

## Rolling back

Vercel keeps every previous deployment.

1. Vercel dashboard → project `ledger` → **Deployments**.
2. Find the last deployment that worked → **⋯** → **Instant Rollback** (or **Promote to Production**).
3. You should see: the app behaves as before within a few seconds.
4. Then fix the problem in git (`git revert <commit>` and push), so `main` and production agree again.

A rollback does not undo database migrations. Migrations in this project only add things (new tables
and columns), so older code keeps working against a newer database.

## Migrating the database

Migrations are never run automatically in production.

1. Neon console → project → **Backup & Restore** → create a snapshot (the free plan keeps one manual
   snapshot: delete the previous one first).
2. On your laptop, in the project folder:

   ```bash
   read -s "DATABASE_URL_UNPOOLED?Paste the UNPOOLED production connection string: " && export DATABASE_URL_UNPOOLED
   pnpm db:migrate
   unset DATABASE_URL_UNPOOLED
   ```

3. You should see: `Migrations are up to date.`
4. Re-run the GRANT statements for the read-only backup role (DEPLOY.md §5.3) so it can read new tables.
5. Now push the code.

## Rotating secrets

| Secret                | How                                                                                    | Effect                                |
| --------------------- | -------------------------------------------------------------------------------------- | ------------------------------------- |
| `SESSION_SECRET`      | New value (`openssl rand -base64 32`) in Vercel → redeploy                             | Everyone is signed out; sign in again |
| `CRON_SECRET`         | New value in Vercel **and** in GitHub (`gh secret set CRON_SECRET`) → redeploy         | Scheduled jobs use the new value      |
| Vercel bypass secret  | Vercel → Deployment Protection → regenerate → `gh secret set VERCEL_BYPASS` → redeploy | —                                     |
| `UNLOCK_PATH`         | New value in Vercel → redeploy → update your bookmark; reinstall the home-screen app   | The old unlock address stops existing |
| `BACKUP_DATABASE_URL` | Change the role's password in Neon → `gh secret set BACKUP_DATABASE_URL`               | —                                     |
| VAPID keys            | New pair → redeploy → turn reminders off and on again on each device                   | Old push subscriptions stop working   |

### Rotating `APP_ENCRYPTION_KEY`

Encrypted fields carry a key version (`v1:…`), so the old key must stay available until everything
has been rewritten.

1. Generate a new key: `openssl rand -base64 32`.
2. In Vercel add `APP_ENCRYPTION_KEY_V1` = the **old** key, set `APP_ENCRYPTION_KEY` = the **new** key and
   `APP_ENCRYPTION_KEY_VERSION` = `2`. Redeploy.
3. New and edited records are now written with key 2; old ones are still read with key 1.
4. Keep `APP_ENCRYPTION_KEY_V1` for good unless every old record has been re-saved (there is no bulk
   re-encryption command yet). Never delete an old key you might still need: the data encrypted with it
   would be unreadable, and so would receipts stored under it.
5. Save both keys in your password manager.

## Locked out: resetting sign-in

Use this only if the passkey, the authenticator app **and** the recovery codes are all lost. It removes
every sign-in method and re-opens first-run setup; your financial data is not touched.

```bash
vercel env pull .env.production.local --environment=production
DATABASE_URL="$(grep ^DATABASE_URL_UNPOOLED .env.production.local | cut -d= -f2- | tr -d '"')" pnpm admin:reset-auth --yes
rm .env.production.local
```

The script prints a one-time setup token. Open your unlock address, enter it, and set up a passkey,
authenticator and recovery codes again. (If `vercel env pull` shows the variable as empty because it
is a Secret, copy the unpooled connection string from the Neon console instead.)

## Checking the locks

Do this after any change to DNS, domains or Vercel settings.

1. **Certificate log:** search crt.sh for `chakradharishiva.xyz`. You should see `*.chakradharishiva.xyz`
   and your public site, never the secret name. (Never type the secret name into crt.sh or any other site.)
2. **Other hosts are dead:** `curl -sI https://anything-else.chakradharishiva.xyz` and the project's
   `*.vercel.app` address → 403 or 404.
3. **Stealth:** in a private window, the secret host asks for the Vercel login; after that any path
   except the unlock path is a plain 404.
4. **Headers:** `VERCEL_BYPASS=… pnpm check:headers https://<secret-host>/<unlock-path>` → "All security headers look right."
5. **Vercel settings:** Deployment Protection = Vercel Authentication, All Deployments. Firewall = 3 rules,
   published. Git Fork Protection on. Toolbar, Analytics and Speed Insights off.
6. **Your public site and email still work.**

## Hitting a free-plan limit

Nothing here upgrades to a paid plan on its own. If a limit is reached, things slow down or pause:

- **Neon** (100 compute-hours or 1 GB per month): the database pauses until the next month. The app shows
  its error screen. Check Neon → Billing/Usage. A one-person ledger normally uses a small fraction.
- **Vercel Hobby** (function time, bandwidth): Vercel emails you and may pause the project. Check
  Vercel → Usage.
- **Vercel Blob** (1 GB, 2,000 uploads/lists a month): receipt uploads and backups start failing.
  Delete old receipts or old `daily/` backups.
- **GitHub Actions** (2,000 minutes a month for private repos): hourly jobs use roughly 300–700.
  If CI pushes you over, change the schedule in `.github/workflows/jobs.yml` to every 2 hours
  (`17 */2 * * *`). The app's lazy fallback covers the gaps.

In every case your data stays where it is; decide calmly whether to wait for the monthly reset,
clean up, or pay.

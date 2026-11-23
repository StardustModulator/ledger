/**
 * Restore drill: proves that a backup can really be restored. Run it on your own laptop,
 * never in CI — it needs the `age` private key, which must not leave your machine.
 *
 *   RESTORE_DATABASE_URL=postgresql://…ledger-dev… BACKUP_BLOB_TOKEN=… \
 *     node scripts/restore-drill.mjs --yes
 *
 * What it does:
 *   1. finds the newest file under daily/ in the `ledger-backups` store and downloads it
 *      (or uses a file you already have: --file <path>);
 *   2. decrypts it with `age` and feeds it straight into `pg_restore` — the decrypted dump
 *      is never written to disk;
 *   3. runs integrity checks on the restored database and prints a summary.
 * Exits with a non-zero status if anything fails.
 *
 * Environment:
 *   RESTORE_DATABASE_URL  target database (ledger-dev). EVERYTHING IN IT IS REPLACED.
 *   BACKUP_BLOB_TOKEN     read-write token of the backup store (not needed with --file)
 *   AGE_KEY_FILE          age private key file (default ~/.config/ledger/age-key.txt)
 *   PG_BIN_DOCKER_IMAGE   e.g. postgres:17 — run pg_restore/psql from this Docker image
 *                         instead of programs installed on the laptop
 * Flags:
 *   --yes           required: confirms that the target database may be wiped
 *   --file <path>   use this local *.dump.age file instead of downloading
 *   --allow-empty   do not fail when the backup contains no accounts (brand-new ledger)
 *   --download-only save the newest encrypted backup into the current folder and stop
 *                   (needs only BACKUP_BLOB_TOKEN; used when restoring for real)
 */
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";

const BACKUP_NAME = /^ledger-\d{4}-\d{2}-\d{2}T\d{4}Z\.dump\.age$/;

class DrillError extends Error {}

/** Host name without Neon's "-pooler" suffix, so pooled and direct URLs of one database match. */
export function databaseHostKey(url) {
  const host = new URL(url).hostname.toLowerCase();
  const [first, ...rest] = host.split(".");
  return [first.replace(/-pooler$/, ""), ...rest].join(".");
}

/**
 * Turns a postgres:// URL into libpq environment variables, so the password is never put on
 * a command line (where other programs on the machine could see it).
 */
export function libpqEnv(url) {
  const u = new URL(url);
  if (!/^postgres(ql)?:$/.test(u.protocol)) throw new DrillError("Not a postgres:// URL.");
  const env = {
    PGHOST: decodeURIComponent(u.hostname),
    PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, "")) || "postgres",
    PGCONNECT_TIMEOUT: "30",
  };
  if (u.port) env.PGPORT = u.port;
  if (u.username) env.PGUSER = decodeURIComponent(u.username);
  if (u.password) env.PGPASSWORD = decodeURIComponent(u.password);
  const known = {
    sslmode: "PGSSLMODE",
    channel_binding: "PGCHANNELBINDING",
    options: "PGOPTIONS",
    sslrootcert: "PGSSLROOTCERT",
    application_name: "PGAPPNAME",
  };
  for (const [key, value] of u.searchParams) {
    if (!known[key]) throw new DrillError(`Unsupported connection option "${key}" in the URL.`);
    env[known[key]] = value;
  }
  return env;
}

/** Formats integer minor units (cents/paise) as a decimal string without floating point. */
export function formatMinor(value) {
  const n = BigInt(value);
  const abs = n < 0n ? -n : n;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${n < 0n ? "-" : ""}${whole}.${(abs % 100n).toString().padStart(2, "0")}`;
}

function parseArgs(argv) {
  const args = { yes: false, file: null, allowEmpty: false, downloadOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--yes") args.yes = true;
    else if (a === "--allow-empty") args.allowEmpty = true;
    else if (a === "--download-only") args.downloadOnly = true;
    else if (a === "--file") args.file = argv[++i] ?? null;
    else if (a.startsWith("--file=")) args.file = a.slice("--file=".length);
    else throw new DrillError(`Unknown argument "${a}".`);
  }
  return args;
}

/** Builds the command for a Postgres client program: local binary, or `docker run`. */
function pgCommand(tool, toolArgs, pgEnv) {
  const image = process.env.PG_BIN_DOCKER_IMAGE;
  if (!image) return { cmd: tool, args: toolArgs, env: { ...process.env, ...pgEnv } };
  // `-e NAME` (without a value) passes the variable through, keeping the password out of argv.
  const pass = Object.keys(pgEnv).flatMap((k) => ["-e", k]);
  return {
    cmd: "docker",
    args: ["run", "--rm", "--network", "host", "-i", ...pass, image, tool, ...toolArgs],
    env: { ...process.env, ...pgEnv },
  };
}

function runCapture(cmd, args, env) {
  const r = spawnSync(cmd, args, { env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error) {
    throw new DrillError(
      r.error.code === "ENOENT"
        ? `"${cmd}" is not installed (or not on the PATH). See docs/RUNBOOK.md.`
        : `Could not run "${cmd}": ${r.error.message}`,
    );
  }
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function psql(sql, pgEnv) {
  const c = pgCommand("psql", ["-X", "-At", "-F", "|", "-v", "ON_ERROR_STOP=1", "-c", sql], pgEnv);
  const r = runCapture(c.cmd, c.args, c.env);
  if (r.status !== 0) throw new DrillError(`A database query failed:\n${r.stderr.trim()}`);
  return r.stdout.trim();
}

function waitFor(child, name) {
  return new Promise((resolve, reject) => {
    child.on("error", (e) =>
      reject(
        new DrillError(
          e.code === "ENOENT"
            ? `"${name}" is not installed (or not on the PATH). See docs/RUNBOOK.md.`
            : `Could not run "${name}": ${e.message}`,
        ),
      ),
    );
    child.on("close", (code) => resolve(code));
  });
}

/** age -d | pg_restore: the decrypted dump only ever exists in the pipe between the two. */
async function decryptAndRestore(file, keyFile, pgEnv) {
  const restore = pgCommand(
    "pg_restore",
    ["--clean", "--if-exists", "--no-owner", "--no-privileges", "--dbname", pgEnv.PGDATABASE],
    pgEnv,
  );
  const age = spawn("age", ["-d", "-i", keyFile, file], { stdio: ["ignore", "pipe", "pipe"] });
  const pg = spawn(restore.cmd, restore.args, {
    env: restore.env,
    stdio: ["pipe", "ignore", "pipe"],
  });
  let ageErr = "";
  let pgErr = "";
  age.stderr.on("data", (d) => (ageErr += d));
  pg.stderr.on("data", (d) => (pgErr += d));
  pg.stdin.on("error", () => {}); // pg_restore exiting early is reported through its exit code
  age.stdout.pipe(pg.stdin);
  const [ageCode, pgCode] = await Promise.all([waitFor(age, "age"), waitFor(pg, restore.cmd)]);
  if (ageCode !== 0) {
    throw new DrillError(
      `Decryption failed. Either ${keyFile} is not the key this backup was encrypted for, ` +
        `or the file is damaged.\n${ageErr.trim()}`,
    );
  }
  if (pgCode !== 0) throw new DrillError(`pg_restore reported errors:\n${pgErr.trim()}`);
}

async function downloadNewest(dir) {
  const token = process.env.BACKUP_BLOB_TOKEN;
  if (!token) throw new DrillError("Set BACKUP_BLOB_TOKEN, or pass --file <path>.");
  let blob;
  try {
    blob = await import("@vercel/blob");
  } catch {
    throw new DrillError("The @vercel/blob package is missing — run `pnpm install` first.");
  }
  const names = [];
  let cursor;
  do {
    const page = await blob.list({ token, prefix: "daily/", cursor, limit: 1000 });
    for (const b of page.blobs) names.push(b.pathname.slice("daily/".length));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  const newest = names
    .filter((n) => BACKUP_NAME.test(n))
    .sort()
    .at(-1);
  if (!newest) throw new DrillError("The backup store has no backups under daily/ yet.");
  const result = await blob.get(`daily/${newest}`, { access: "private", token, useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) {
    throw new DrillError(`Could not download daily/${newest}.`);
  }
  const file = join(dir, newest);
  await pipeline(Readable.fromWeb(result.stream), createWriteStream(file, { mode: 0o600 }));
  return file;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.downloadOnly) {
    const saved = await downloadNewest(process.cwd());
    console.log(`Saved ${basename(saved)} (${(await stat(saved)).size} bytes, still encrypted).`);
    return;
  }
  // Picks up DATABASE_URL etc. for the safety check below; real environment variables win.
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");

  const target = process.env.RESTORE_DATABASE_URL;
  if (!target || !/^postgres(ql)?:\/\//.test(target)) {
    throw new DrillError("Set RESTORE_DATABASE_URL to the ledger-dev connection string.");
  }
  // Safety: never restore over the production database.
  const targetKey = databaseHostKey(target);
  for (const name of ["DATABASE_URL", "DATABASE_URL_UNPOOLED", "BACKUP_DATABASE_URL"]) {
    const value = process.env[name];
    if (value && /^postgres(ql)?:\/\//.test(value) && databaseHostKey(value) === targetKey) {
      throw new DrillError(
        `RESTORE_DATABASE_URL points at the same database host as ${name}. ` +
          "Refusing to continue: the drill must only ever target ledger-dev.",
      );
    }
  }
  if (!args.yes) {
    throw new DrillError(
      `This replaces everything in database "${new URL(target).pathname.slice(1)}" on ` +
        `${new URL(target).hostname}. Run again with --yes to confirm.`,
    );
  }

  const keyFile = process.env.AGE_KEY_FILE ?? join(homedir(), ".config/ledger/age-key.txt");
  if (!existsSync(keyFile)) {
    throw new DrillError(`age private key not found at ${keyFile} (set AGE_KEY_FILE).`);
  }

  const pgEnv = libpqEnv(target);
  const viaDocker = Boolean(process.env.PG_BIN_DOCKER_IMAGE);
  if (
    viaDocker &&
    process.platform === "darwin" &&
    /^(localhost|127\.0\.0\.1)$/.test(pgEnv.PGHOST)
  ) {
    // Inside Docker Desktop, "localhost" is the container itself.
    pgEnv.PGHOST = "host.docker.internal";
  }

  // Fail early, with a clear message, if a tool is missing.
  const ageVersion = runCapture("age", ["--version"], process.env);
  if (ageVersion.status !== 0) throw new DrillError("`age --version` failed.");
  const probe = pgCommand("pg_restore", ["--version"], {});
  const pgVersion = runCapture(probe.cmd, probe.args, probe.env);
  if (pgVersion.status !== 0) {
    throw new DrillError(`pg_restore is not usable:\n${pgVersion.stderr.trim()}`);
  }
  console.log(
    `Tools: age ${ageVersion.stdout.trim()}, ${pgVersion.stdout.trim()}` +
      (viaDocker ? ` (Docker image ${process.env.PG_BIN_DOCKER_IMAGE})` : ""),
  );

  const tmp = await mkdtemp(join(tmpdir(), "ledger-drill-"));
  let file = args.file;
  try {
    if (file) {
      if (!existsSync(file)) throw new DrillError(`File not found: ${file}`);
    } else {
      console.log("Looking for the newest backup in the backup store …");
      file = await downloadNewest(tmp);
    }
    const { size } = await stat(file);
    console.log(`Backup file: ${basename(file)} (${size} bytes, still encrypted)`);

    console.log(`Restoring into "${pgEnv.PGDATABASE}" on ${pgEnv.PGHOST} …`);
    await decryptAndRestore(file, keyFile, pgEnv);
    console.log("Restore finished without errors.\n");
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }

  // ── Integrity checks ───────────────────────────────────────────────────────────────────
  const problems = [];
  const one = (sql) => Number(psql(sql, pgEnv));

  const counts = {};
  for (const table of ["account", "category", "transaction", "transaction_split"]) {
    counts[table] = one(`SELECT count(*) FROM "${table}"`);
  }
  if (counts.account === 0 && !args.allowEmpty) {
    problems.push(
      "The backup contains no accounts. If the ledger really is empty, run again with --allow-empty.",
    );
  }

  const badSplits = one(
    `SELECT count(*) FROM "transaction" t
      WHERE NOT t.is_transfer AND t.deleted_at IS NULL
        AND t.amount <> (SELECT coalesce(sum(s.amount), 0)
                           FROM transaction_split s WHERE s.transaction_id = t.id)`,
  );
  if (badSplits > 0) {
    problems.push(`${badSplits} transaction(s) whose splits do not add up to the amount.`);
  }

  const badTransfers = one(
    `SELECT count(*) FROM (
       SELECT transfer_group_id FROM "transaction"
        WHERE is_transfer AND deleted_at IS NULL
        GROUP BY transfer_group_id
       HAVING count(*) <> 2 OR transfer_group_id IS NULL) g`,
  );
  if (badTransfers > 0) {
    problems.push(`${badTransfers} transfer(s) that do not have exactly two sides.`);
  }

  const newest = psql(
    `SELECT coalesce(max("date")::text, 'none') FROM "transaction" WHERE deleted_at IS NULL`,
    pgEnv,
  );
  const balances = psql(
    `SELECT a.currency, count(*), sum(a.opening_balance + coalesce(t.total, 0))
       FROM account a
       LEFT JOIN (SELECT account_id, sum(amount) AS total FROM "transaction"
                   WHERE deleted_at IS NULL GROUP BY account_id) t ON t.account_id = a.id
      GROUP BY a.currency ORDER BY a.currency`,
    pgEnv,
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("|"));

  // ── Summary ────────────────────────────────────────────────────────────────────────────
  const mark = (bad) => (bad ? "FAILED" : "ok");
  console.log("What the restored database contains");
  console.log(`  Accounts:            ${counts.account}`);
  console.log(`  Categories:          ${counts.category}`);
  console.log(`  Transactions:        ${counts.transaction}`);
  console.log(`  Transaction splits:  ${counts.transaction_split}`);
  console.log(`  Newest transaction:  ${newest}`);
  console.log("Balance totals per currency (opening balances + all transactions)");
  if (balances.length === 0) console.log("  (no accounts)");
  for (const [currency, accounts, total] of balances) {
    console.log(
      `  ${currency}  ${formatMinor(total).padStart(18)}   across ${accounts} account(s)`,
    );
  }
  console.log("Checks");
  console.log(`  Splits add up to each transaction amount:  ${mark(badSplits > 0)}`);
  console.log(`  Every transfer has exactly two sides:      ${mark(badTransfers > 0)}`);
  console.log(
    `  Backup is not empty:                       ${mark(counts.account === 0 && !args.allowEmpty)}`,
  );

  if (problems.length > 0) {
    console.error("\nRESTORE DRILL FAILED");
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(
    "\nRESTORE DRILL PASSED — this backup can be decrypted and restored, and its numbers are consistent.",
  );
  console.log("Compare the balance totals above with what the app shows to be extra sure.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`\nRESTORE DRILL FAILED\n  ${e instanceof Error ? e.message : String(e)}`);
    process.exit(e instanceof DrillError ? 1 : 2);
  });
}

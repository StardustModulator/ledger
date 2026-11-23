/**
 * Uploads one encrypted database backup to the private Vercel Blob store `ledger-backups`,
 * keeps a monthly copy, and prunes old backups. Run by .github/workflows/backup.yml:
 *
 *   BACKUP_BLOB_TOKEN=… node scripts/backup-upload.mjs ledger-2026-01-31T0815Z.dump.age
 *
 * Layout of the store:
 *   daily/<name>     every nightly backup, newest 30 kept
 *   monthly/<name>   the first backup of each calendar month, newest 12 kept
 *   receipts/<path>  copies of the app's (already encrypted) receipt files — only when
 *                    RECEIPTS_BLOB_TOKEN is set
 *
 * The file is already encrypted with `age` before it gets here; this script never sees a key.
 * Nothing secret is printed: only file names, sizes and counts.
 *
 * Written against @vercel/blob 2.9.0 (private stores need >= 2.3):
 *   put(pathname, body, { access, token, contentType, allowOverwrite, multipart })
 *   copy(from, to, { access, token, contentType }), list({ prefix, cursor, limit, token }),
 *   head(pathname, { token }), get(pathname, { access, token }), del(pathnames, { token })
 */
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

export const KEEP_DAILY = 30;
export const KEEP_MONTHLY = 12;
/** Upper bound of receipt files copied per run, to stay far below Hobby's monthly operation limits. */
export const MAX_RECEIPTS_PER_RUN = 200;

/** ledger-YYYY-MM-DDTHHMMZ.dump.age — the timestamp is UTC, so names sort oldest → newest. */
export const BACKUP_NAME = /^ledger-(\d{4})-(\d{2})-(\d{2})T\d{4}Z\.dump\.age$/;

/**
 * Retention: which backups to delete so that only the newest `keep` remain.
 * Pure. Names that do not look like a backup are never selected, so a stray file is never
 * deleted by accident. Returns the names to delete, oldest first.
 */
export function selectForDeletion(names, keep) {
  if (!Number.isInteger(keep) || keep < 1) throw new Error("keep must be a positive integer");
  const backups = [...new Set(names)].filter((n) => BACKUP_NAME.test(n)).sort();
  return backups.slice(0, Math.max(0, backups.length - keep));
}

/**
 * True when `name` should also be kept as the monthly backup: no monthly backup exists yet
 * for its calendar month. On a normal schedule that is the backup made on the 1st; if that
 * night's run failed, the next successful one takes its place.
 */
export function needsMonthlyCopy(name, monthlyNames) {
  const m = BACKUP_NAME.exec(name);
  if (!m) return false;
  const month = `ledger-${m[1]}-${m[2]}-`;
  return !monthlyNames.some((n) => BACKUP_NAME.test(n) && n.startsWith(month));
}

/** Lists every blob under a prefix (follows pagination). Returns [{ pathname, size }]. */
async function listAll(blob, token, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await blob.list({ token, prefix, cursor, limit: 1000 });
    for (const b of page.blobs) out.push({ pathname: b.pathname, size: b.size });
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

async function prune(blob, token, folder, keep) {
  const names = (await listAll(blob, token, `${folder}/`))
    .map((b) => b.pathname.slice(folder.length + 1))
    .filter((n) => BACKUP_NAME.test(n));
  const doomed = selectForDeletion(names, keep);
  if (doomed.length > 0) {
    await blob.del(
      doomed.map((n) => `${folder}/${n}`),
      { token },
    );
  }
  console.log(
    `${folder}/: ${names.length - doomed.length} kept, ${doomed.length} deleted (limit ${keep}).`,
  );
  return names.filter((n) => !doomed.includes(n));
}

/**
 * Copies receipt files that the backup store does not have yet.
 * `copy()` only works inside one store, and each token belongs to exactly one store, so this
 * is download-then-upload: read with the receipts token, write with the backup token.
 * Receipts are encrypted by the app before upload, so only ciphertext passes through here.
 * Copies are never deleted: a receipt removed in the app stays in the backup store.
 */
async function copyNewReceipts(blob, backupToken, receiptsToken) {
  const source = await listAll(blob, receiptsToken, undefined);
  const have = new Set((await listAll(blob, backupToken, "receipts/")).map((b) => b.pathname));
  const missing = source.filter((b) => !have.has(`receipts/${b.pathname}`));
  const batch = missing.slice(0, MAX_RECEIPTS_PER_RUN);
  for (const item of batch) {
    const result = await blob.get(item.pathname, {
      access: "private",
      token: receiptsToken,
      useCache: false,
    });
    if (!result || result.statusCode !== 200 || !result.stream) {
      throw new Error("A receipt file listed in the receipts store could not be read.");
    }
    const body = Buffer.from(await new Response(result.stream).arrayBuffer());
    await blob.put(`receipts/${item.pathname}`, body, {
      access: "private",
      token: backupToken,
      contentType: "application/octet-stream",
      allowOverwrite: true,
    });
  }
  const left = missing.length - batch.length;
  console.log(
    `receipts/: ${batch.length} new file(s) copied, ${have.size} already there` +
      (left > 0 ? `, ${left} left for the next run.` : "."),
  );
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("Usage: node scripts/backup-upload.mjs <file.dump.age>");
  const name = basename(file);
  if (!BACKUP_NAME.test(name)) {
    throw new Error(`File name must look like ledger-YYYY-MM-DDTHHMMZ.dump.age (got "${name}").`);
  }
  const token = process.env.BACKUP_BLOB_TOKEN;
  if (!token) throw new Error("BACKUP_BLOB_TOKEN is not set.");
  const { size } = await stat(file);
  if (size === 0) throw new Error("The backup file is empty.");

  // Imported here so the pure functions above can be imported (and tested) without the SDK.
  const blob = await import("@vercel/blob");

  // 1. Upload. Multipart only for big files: each part counts as one billed operation.
  const target = `daily/${name}`;
  await blob.put(target, createReadStream(file), {
    access: "private",
    token,
    contentType: "application/octet-stream",
    allowOverwrite: true,
    multipart: size > 100 * 1024 * 1024,
  });
  const uploaded = await blob.head(target, { token });
  if (uploaded.size !== size) {
    throw new Error(`Upload size mismatch: sent ${size} bytes, the store has ${uploaded.size}.`);
  }
  console.log(`Uploaded ${target} (${size} bytes).`);

  // 2. Monthly copy (server-side copy inside the same store).
  const monthly = (await listAll(blob, token, "monthly/")).map((b) =>
    b.pathname.slice("monthly/".length),
  );
  if (needsMonthlyCopy(name, monthly)) {
    await blob.copy(target, `monthly/${name}`, {
      access: "private",
      token,
      contentType: "application/octet-stream",
    });
    console.log(`Copied to monthly/${name}.`);
  }

  // 3. Retention.
  await prune(blob, token, "daily", KEEP_DAILY);
  await prune(blob, token, "monthly", KEEP_MONTHLY);

  // 4. Optional: receipts.
  const receiptsToken = process.env.RECEIPTS_BLOB_TOKEN;
  if (receiptsToken) {
    if (receiptsToken === token) {
      throw new Error(
        "RECEIPTS_BLOB_TOKEN must belong to the receipts store, not the backup store.",
      );
    }
    try {
      await copyNewReceipts(blob, token, receiptsToken);
    } catch (e) {
      // The database backup above is safely stored; a receipts problem must not mark it failed.
      // "::warning::" shows up as a yellow annotation on the GitHub Actions run.
      const why = e instanceof Error ? e.message : String(e);
      console.log(`::warning::Receipt files were not fully copied to the backup store: ${why}`);
    }
  } else {
    console.log("receipts/: skipped (RECEIPTS_BLOB_TOKEN is not set).");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    // Message only: SDK error objects can carry request details.
    console.error("Backup upload failed:", e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}

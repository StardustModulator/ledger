import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { addDays, isISODate } from "@/lib/dates";
import {
  isDuplicate,
  payeeFromDescription,
  rowKeys,
  type Existing,
  type Mapping,
} from "@/lib/statement";
import { UserError } from "../action";
import { audit } from "../auth/audit";
import { decryptNullable } from "../crypto";
import { createTransaction } from "./transactions";

const t = schema.transaction;

const rowsInput = z
  .array(
    z.object({
      date: z.string().refine(isISODate),
      description: z.string().max(300),
      /** Signed minor units as a string (bigint doesn't survive JSON). */
      amount: z.string().regex(/^-?\d{1,15}$/),
    }),
  )
  .min(1, "There is nothing to import.")
  .max(5000, "That file is too large — import it in parts of up to 5,000 rows.");
export type ImportRow = z.input<typeof rowsInput>[number];

function parseRows(rows: unknown) {
  const parsed = rowsInput.safeParse(rows);
  if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
  return parsed.data
    .map((r) => ({ ...r, amount: BigInt(r.amount) }))
    .filter((r) => r.amount !== 0n);
}

const hashOf = (accountId: string, key: string) =>
  `imp:${createHash("sha256").update(`${accountId}|${key}`).digest("hex").slice(0, 40)}`;

export type PreviewRow = { index: number; status: "new" | "duplicate" | "imported" };

/**
 * Compares the rows of a statement with what is already in the account:
 *  - "imported": this exact line was imported before (same file imported twice)
 *  - "duplicate": an entry with the same amount within ±2 days and a similar payee already exists
 *    (typically something you logged by hand)
 */
export async function previewImport(accountId: string, input: unknown): Promise<PreviewRow[]> {
  const rows = parseRows(input);
  const db = await getDb();
  const dates = rows.map((r) => r.date).sort();
  const hashes = rowKeys(rows).map((k) => hashOf(accountId, k));
  const [existing, imported] = await Promise.all([
    db
      .select({
        date: t.date,
        amount: t.amount,
        payee: schema.payee.name,
        notesEnc: t.notesEnc,
        importHash: t.importHash,
      })
      .from(t)
      .leftJoin(schema.payee, eq(schema.payee.id, t.payeeId))
      .where(
        and(
          eq(t.accountId, accountId),
          isNull(t.deletedAt),
          gte(t.date, addDays(dates[0], -2)),
          lte(t.date, addDays(dates[dates.length - 1], 2)),
        ),
      ),
    db
      .select({ h: t.importHash })
      .from(t)
      .where(and(inArray(t.importHash, hashes), isNull(t.deletedAt))),
  ]);
  const already = new Set(imported.map((r) => r.h));
  const candidates: Existing[] = existing
    .filter((e) => !e.importHash?.startsWith("imp:") || !already.has(e.importHash))
    .map((e) => ({
      date: e.date,
      amount: e.amount,
      text: `${e.payee ?? ""} ${decryptNullable(e.notesEnc) ?? ""}`.trim(),
    }));
  return rows.map((row, index) => ({
    index,
    status: already.has(hashes[index])
      ? "imported"
      : isDuplicate(row, candidates)
        ? "duplicate"
        : "new",
  }));
}

/**
 * Imports the chosen rows as one batch. Each becomes a cleared transaction; rules and remembered
 * payee categories apply as for hand-entered ones. The original bank text is kept in the note.
 */
export async function commitImport(args: {
  accountId: string;
  rows: unknown;
  /** Indexes (into `rows`) to import. */
  selected: number[];
  source: "csv" | "pdf" | "ofx";
  profileId?: string | null;
  fileSha256: string;
}): Promise<{ batchId: string; count: number }> {
  const rows = parseRows(args.rows);
  const keys = rowKeys(rows);
  const chosen = [...new Set(args.selected)].filter(
    (i) => Number.isInteger(i) && i >= 0 && i < rows.length,
  );
  if (chosen.length === 0) throw new UserError("Select at least one row to import.");
  if (!/^[0-9a-f]{64}$/.test(args.fileSha256))
    throw new UserError("The file couldn't be fingerprinted.");
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [batch] = await tx
      .insert(schema.importBatch)
      .values({
        accountId: args.accountId,
        source: args.source,
        profileId: args.profileId ?? null,
        fileSha256: args.fileSha256,
        rowCount: chosen.length,
      })
      .returning({ id: schema.importBatch.id });
    for (const i of chosen) {
      const row = rows[i];
      const payee = payeeFromDescription(row.description);
      await createTransaction(
        {
          accountId: args.accountId,
          date: row.date,
          amount: row.amount,
          payee,
          notes: payee === row.description ? null : row.description,
          status: "cleared",
          importBatchId: batch.id,
          importHash: hashOf(args.accountId, keys[i]),
        },
        tx,
      );
    }
    await audit(
      "import.completed",
      {
        entity: "import_batch",
        entityId: batch.id,
        meta: { count: chosen.length, source: args.source },
      },
      tx,
    );
    return { batchId: batch.id, count: chosen.length };
  });
}

/** Removes everything a batch created (soft delete), e.g. after importing into the wrong account. */
export async function undoImport(batchId: string): Promise<number> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [batch] = await tx
      .update(schema.importBatch)
      .set({ undoneAt: new Date() })
      .where(and(eq(schema.importBatch.id, batchId), isNull(schema.importBatch.undoneAt)))
      .returning();
    if (!batch) throw new UserError("That import was already undone.");
    const removed = await tx
      .update(t)
      .set({ deletedAt: new Date() })
      .where(and(eq(t.importBatchId, batchId), isNull(t.deletedAt)))
      .returning({ id: t.id });
    await audit(
      "import.undone",
      { entity: "import_batch", entityId: batchId, meta: { count: removed.length } },
      tx,
    );
    return removed.length;
  });
}

export async function listImportBatches(limit = 20) {
  const db = await getDb();
  return db
    .select()
    .from(schema.importBatch)
    .orderBy(desc(schema.importBatch.createdAt))
    .limit(limit);
}

const mappingInput = z.object({
  date: z.string().min(1),
  description: z.string().min(1),
  amount: z.string().optional(),
  debit: z.string().optional(),
  credit: z.string().optional(),
  drcr: z.string().optional(),
  dateFormat: z.enum(["DMY", "MDY", "YMD"]),
  positiveIsSpending: z.boolean().optional(),
});

export async function saveImportProfile(bankName: string, mapping: Mapping) {
  const name = bankName.trim().slice(0, 60);
  const parsed = mappingInput.safeParse(mapping);
  if (!name || !parsed.success)
    throw new UserError("Give the layout a name and choose its columns.");
  const db = await getDb();
  await db.delete(schema.importProfile).where(eq(schema.importProfile.bankName, name));
  await db.insert(schema.importProfile).values({ bankName: name, mapping: parsed.data });
}

export async function listImportProfiles(): Promise<
  { id: string; bankName: string; mapping: Mapping }[]
> {
  const db = await getDb();
  const rows = await db.select().from(schema.importProfile).orderBy(schema.importProfile.bankName);
  return rows.map((r) => ({ id: r.id, bankName: r.bankName, mapping: r.mapping as Mapping }));
}

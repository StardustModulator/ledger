import "server-only";
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  sql,
  type SQL,
} from "drizzle-orm";
import { ulid } from "ulid";
import { getDb, schema, type DbOrTx } from "@/db";
import { isISODate, type ISODate } from "@/lib/dates";
import { emptyFilter, type TxFilter } from "@/lib/filter";
import { effectiveRate, parseAmount, sum } from "@/lib/money";
import { UserError } from "../action";
import { audit } from "../auth/audit";
import { decryptNullable, encryptNullable } from "../crypto";
import { listAccounts, type AccountView } from "./accounts";
import { listCategories } from "./categories";
import { touchPayee } from "./payees";
import { runRules } from "./rules";

const t = schema.transaction;
const sp = schema.transactionSplit;

export type TxStatus = (typeof schema.txStatus.enumValues)[number];
export type SplitInput = { categoryId: string | null; amount: bigint; memo?: string | null };

export type TxInput = {
  accountId: string;
  date: ISODate;
  /** Signed minor units in the account currency (negative = money out). */
  amount: bigint;
  payee?: string | null;
  notes?: string | null;
  status?: TxStatus;
  tags?: string[];
  /** One category for the whole amount. `undefined` = use the payee's usual category. */
  categoryId?: string | null;
  /** Several categories; amounts must add up to `amount`. Overrides `categoryId`. */
  splits?: SplitInput[];
  origAmount?: bigint | null;
  origCurrency?: string | null;
  /** Manual rate: 1 unit of the account currency = `fxRate` units of `fxQuote`. */
  fxRate?: string | null;
  fxQuote?: string | null;
  importBatchId?: string | null;
  importHash?: string | null;
  recurringId?: string | null;
};

export type TransferInput = {
  fromAccountId: string;
  toAccountId: string;
  date: ISODate;
  /** Positive amount leaving the source account, in its currency. */
  amount: bigint;
  /** Positive amount arriving, in the destination currency. Required when currencies differ. */
  receivedAmount?: bigint | null;
  notes?: string | null;
  status?: TxStatus;
};

/** The invariant: a transaction's splits always add up to exactly its amount. */
export function normalizeSplits(
  amount: bigint,
  splits: SplitInput[] | undefined,
  fallbackCategoryId: string | null,
): SplitInput[] {
  if (amount === 0n) throw new UserError("Amount can't be zero.");
  if (!splits || splits.length === 0)
    return [{ categoryId: fallbackCategoryId, amount, memo: null }];
  if (splits.some((s) => s.amount === 0n)) throw new UserError("A split can't be zero.");
  const total = sum(splits.map((s) => s.amount));
  if (total !== amount) {
    throw new UserError("The split amounts must add up to the transaction total.");
  }
  return splits.map((s) => ({ ...s, memo: s.memo?.trim() || null }));
}

function assertDate(date: string) {
  if (!isISODate(date)) throw new UserError("Pick a valid date.");
}

async function setTags(tx: DbOrTx, transactionId: string, names: string[] | undefined) {
  await tx
    .delete(schema.transactionTag)
    .where(eq(schema.transactionTag.transactionId, transactionId));
  const clean = [
    ...new Set((names ?? []).map((n) => n.trim().replace(/^#/, "").toLowerCase()).filter(Boolean)),
  ].slice(0, 20);
  for (const name of clean) {
    const [existing] = await tx
      .select({ id: schema.tag.id })
      .from(schema.tag)
      .where(sql`lower(${schema.tag.name}) = ${name}`);
    const tagId =
      existing?.id ??
      (
        await tx
          .insert(schema.tag)
          .values({ name: name.slice(0, 40) })
          .returning({ id: schema.tag.id })
      )[0].id;
    await tx.insert(schema.transactionTag).values({ transactionId, tagId });
  }
}

async function accountOrThrow(tx: DbOrTx, id: string) {
  const [row] = await tx.select().from(schema.account).where(eq(schema.account.id, id));
  if (!row) throw new UserError("That account no longer exists.");
  return row;
}

/** Counts hand re-categorisations per payee; two or more make the app suggest a rule. */
async function noteRecategorized(tx: DbOrTx, payeeIds: string[]) {
  for (const payeeId of new Set(payeeIds)) {
    await tx
      .update(schema.payee)
      .set({ recategorizedCount: sql`${schema.payee.recategorizedCount} + 1` })
      .where(eq(schema.payee.id, payeeId));
  }
}

/** Remember the latest category chosen for a payee, so the next entry is pre-filled. */
async function learnPayeeCategory(tx: DbOrTx, payeeId: string | null, splits: SplitInput[]) {
  if (!payeeId || splits.length !== 1 || !splits[0].categoryId) return;
  await tx
    .update(schema.payee)
    .set({ defaultCategoryId: splits[0].categoryId })
    .where(eq(schema.payee.id, payeeId));
}

export async function createTransaction(input: TxInput, outer?: DbOrTx): Promise<string> {
  assertDate(input.date);
  const run = async (tx: DbOrTx) => {
    const account = await accountOrThrow(tx, input.accountId);
    // Nothing chosen by hand → rules decide first, then the payee's usual category.
    const auto =
      input.categoryId === undefined && !input.splits
        ? await runRules(tx, {
            payee: input.payee?.trim() ?? "",
            notes: input.notes?.trim() ?? "",
            account: decryptNullable(account.nameEnc) ?? "",
            amount: input.amount < 0n ? -input.amount : input.amount,
          })
        : null;
    const payeeName = auto?.payee ?? input.payee;
    const payee = payeeName?.trim() ? await touchPayee(tx, payeeName) : null;
    const fallback =
      input.categoryId !== undefined
        ? input.categoryId
        : (auto?.categoryId ?? payee?.defaultCategoryId ?? null);
    const splits = normalizeSplits(input.amount, input.splits, fallback);
    const tags = auto?.tag ? [...(input.tags ?? []), auto.tag] : input.tags;
    const [row] = await tx
      .insert(t)
      .values({
        accountId: input.accountId,
        date: input.date,
        amount: input.amount,
        payeeId: payee?.id ?? null,
        notesEnc: encryptNullable(input.notes?.trim()),
        status: input.status ?? "cleared",
        origAmount: input.origAmount ?? null,
        origCurrency: input.origCurrency ?? null,
        fxRate: input.fxRate ?? null,
        fxQuote: input.fxRate ? (input.fxQuote ?? null) : null,
        importBatchId: input.importBatchId ?? null,
        importHash: input.importHash ?? null,
        recurringId: input.recurringId ?? null,
      })
      .returning({ id: t.id });
    await tx.insert(sp).values(splits.map((s) => ({ ...s, transactionId: row.id })));
    await setTags(tx, row.id, tags);
    if (input.categoryId !== undefined || input.splits) {
      await learnPayeeCategory(tx, payee?.id ?? null, splits);
    }
    await audit("transaction.created", { entity: "transaction", entityId: row.id }, tx);
    return row.id;
  };
  return outer ? run(outer) : (await getDb()).transaction(run);
}

export async function findByImportHash(importHash: string): Promise<string | null> {
  const db = await getDb();
  const [row] = await db.select({ id: t.id }).from(t).where(eq(t.importHash, importHash)).limit(1);
  return row?.id ?? null;
}

// ── Undo snapshots ──────────────────────────────────────────────────────────

type RowSnapshot = {
  tx: Record<string, unknown>;
  splits: { categoryId: string | null; amount: string; memo: string | null }[];
  tagIds: string[];
};
type Snapshot =
  | { kind: "created"; ids: string[] }
  | { kind: "deleted"; ids: string[] }
  | { kind: "updated"; rows: RowSnapshot[] }
  /** Budget assignments before a change (`assigned: null` = there was no row). */
  | {
      kind: "budget";
      month: string;
      rows: { categoryId: string; assigned: string | null; currency: string }[];
    };

const MONEY_COLUMNS = ["amount", "origAmount"] as const;
const TIME_COLUMNS = ["createdAt", "updatedAt", "deletedAt"] as const;

async function captureRows(tx: DbOrTx, ids: string[]): Promise<RowSnapshot[]> {
  if (ids.length === 0) return [];
  const [rows, splits, tags] = await Promise.all([
    tx.select().from(t).where(inArray(t.id, ids)),
    tx.select().from(sp).where(inArray(sp.transactionId, ids)),
    tx
      .select()
      .from(schema.transactionTag)
      .where(inArray(schema.transactionTag.transactionId, ids)),
  ]);
  return rows.map((row) => ({
    // bigint and Date are not JSON: store them as strings.
    tx: Object.fromEntries(
      Object.entries(row).map(([k, v]) => [
        k,
        typeof v === "bigint" ? v.toString() : v instanceof Date ? v.toISOString() : v,
      ]),
    ),
    splits: splits
      .filter((s) => s.transactionId === row.id)
      .map((s) => ({ categoryId: s.categoryId, amount: s.amount.toString(), memo: s.memo })),
    tagIds: tags.filter((g) => g.transactionId === row.id).map((g) => g.tagId),
  }));
}

export type { Snapshot };

export async function saveSnapshot(tx: DbOrTx, snapshot: Snapshot): Promise<string> {
  const [row] = await tx
    .insert(schema.undoSnapshot)
    .values({ kind: snapshot.kind, payload: snapshot })
    .returning({ id: schema.undoSnapshot.id });
  return row.id;
}

/** Records that these transactions were just created, so "Undo" can remove them again. */
export async function snapshotCreated(ids: string[]): Promise<string> {
  return saveSnapshot(await getDb(), { kind: "created", ids });
}

/** Reverses the change recorded by a snapshot. Each snapshot can be used once. */
export async function undo(snapshotId: string): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(schema.undoSnapshot)
      .set({ usedAt: new Date() })
      .where(and(eq(schema.undoSnapshot.id, snapshotId), isNull(schema.undoSnapshot.usedAt)))
      .returning();
    if (!claimed) throw new UserError("That change can no longer be undone.");
    const snapshot = claimed.payload as Snapshot;
    if (snapshot.kind === "created") {
      await tx.update(t).set({ deletedAt: new Date() }).where(inArray(t.id, snapshot.ids));
    } else if (snapshot.kind === "deleted") {
      await tx.update(t).set({ deletedAt: null }).where(inArray(t.id, snapshot.ids));
    } else if (snapshot.kind === "budget") {
      const b = schema.budgetMonth;
      for (const row of snapshot.rows) {
        await tx
          .delete(b)
          .where(and(eq(b.month, snapshot.month), eq(b.categoryId, row.categoryId)));
        if (row.assigned !== null) {
          await tx.insert(b).values({
            month: snapshot.month,
            categoryId: row.categoryId,
            assigned: BigInt(row.assigned),
            currency: row.currency,
          });
        }
      }
    } else {
      for (const row of snapshot.rows) {
        const values: Record<string, unknown> = { ...row.tx };
        for (const c of MONEY_COLUMNS)
          values[c] = values[c] == null ? null : BigInt(values[c] as string);
        for (const c of TIME_COLUMNS)
          values[c] = values[c] == null ? null : new Date(values[c] as string);
        const id = values.id as string;
        delete values.id;
        await tx.update(t).set(values).where(eq(t.id, id));
        await tx.delete(sp).where(eq(sp.transactionId, id));
        if (row.splits.length > 0) {
          await tx.insert(sp).values(
            row.splits.map((s) => ({
              transactionId: id,
              categoryId: s.categoryId,
              amount: BigInt(s.amount),
              memo: s.memo,
            })),
          );
        }
        await tx.delete(schema.transactionTag).where(eq(schema.transactionTag.transactionId, id));
        if (row.tagIds.length > 0) {
          await tx
            .insert(schema.transactionTag)
            .values(row.tagIds.map((tagId) => ({ transactionId: id, tagId })));
        }
      }
    }
    await audit(
      snapshot.kind === "budget" ? "budget.undo" : "transaction.undo",
      { meta: { kind: snapshot.kind } },
      tx,
    );
  });
}

export async function pruneUndoSnapshots() {
  const db = await getDb();
  await db
    .delete(schema.undoSnapshot)
    .where(lt(schema.undoSnapshot.createdAt, new Date(Date.now() - 24 * 60 * 60_000)));
}

// ── Edit / delete ───────────────────────────────────────────────────────────

/** Updates a normal (non-transfer) transaction. Returns an undo id. */
export async function updateTransaction(id: string, input: TxInput): Promise<string> {
  assertDate(input.date);
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(t)
      .where(and(eq(t.id, id), isNull(t.deletedAt)));
    if (!existing) throw new UserError("That transaction no longer exists.");
    if (existing.isTransfer) throw new UserError("Edit a transfer from its transfer form.");
    await accountOrThrow(tx, input.accountId);
    const undoId = await saveSnapshot(tx, { kind: "updated", rows: await captureRows(tx, [id]) });

    const payee = input.payee?.trim() ? await touchPayee(tx, input.payee) : null;
    const splits = normalizeSplits(input.amount, input.splits, input.categoryId ?? null);
    const notesEnc = encryptNullable(input.notes?.trim());
    const changed = [
      existing.amount !== input.amount && "amount",
      existing.date !== input.date && "date",
      existing.accountId !== input.accountId && "account",
      existing.payeeId !== (payee?.id ?? null) && "payee",
      existing.status !== (input.status ?? existing.status) && "status",
      decryptNullable(existing.notesEnc) !== (input.notes?.trim() || null) && "notes",
    ].filter(Boolean);

    await tx
      .update(t)
      .set({
        accountId: input.accountId,
        date: input.date,
        amount: input.amount,
        payeeId: payee?.id ?? null,
        notesEnc,
        status: input.status ?? existing.status,
        origAmount: input.origAmount ?? null,
        origCurrency: input.origCurrency ?? null,
        fxRate: input.fxRate === undefined ? existing.fxRate : input.fxRate,
        fxQuote:
          input.fxRate === undefined
            ? existing.fxQuote
            : input.fxRate
              ? (input.fxQuote ?? null)
              : null,
        updatedAt: new Date(),
      })
      .where(eq(t.id, id));
    const before = await tx
      .select({ categoryId: sp.categoryId })
      .from(sp)
      .where(eq(sp.transactionId, id));
    await tx.delete(sp).where(eq(sp.transactionId, id));
    await tx.insert(sp).values(splits.map((s) => ({ ...s, transactionId: id })));
    await setTags(tx, id, input.tags);
    await learnPayeeCategory(tx, payee?.id ?? null, splits);
    if (
      payee &&
      before.length === 1 &&
      splits.length === 1 &&
      splits[0].categoryId &&
      before[0].categoryId !== splits[0].categoryId
    ) {
      await noteRecategorized(tx, [payee.id]);
    }
    await audit(
      "transaction.updated",
      { entity: "transaction", entityId: id, meta: { fields: [...changed, "details"].join(",") } },
      tx,
    );
    return undoId;
  });
}

/** Ids plus the other side of any transfer among them — the two halves always move together. */
async function withTransferSiblings(tx: DbOrTx, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const groups = await tx
    .select({ g: t.transferGroupId })
    .from(t)
    .where(and(inArray(t.id, ids), isNotNull(t.transferGroupId)));
  const groupIds = groups.map((r) => r.g!).filter(Boolean);
  if (groupIds.length === 0) return ids;
  const siblings = await tx
    .select({ id: t.id })
    .from(t)
    .where(inArray(t.transferGroupId, groupIds));
  return [...new Set([...ids, ...siblings.map((s) => s.id)])];
}

/** Soft-deletes transactions (and the other half of any transfer). Returns an undo id. */
export async function deleteTransactions(ids: string[]): Promise<string> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const all = await withTransferSiblings(tx, ids);
    const live = await tx
      .select({ id: t.id })
      .from(t)
      .where(and(inArray(t.id, all), isNull(t.deletedAt)));
    const liveIds = live.map((r) => r.id);
    if (liveIds.length === 0) throw new UserError("Nothing to delete.");
    await tx.update(t).set({ deletedAt: new Date() }).where(inArray(t.id, liveIds));
    for (const id of liveIds) {
      await audit("transaction.deleted", { entity: "transaction", entityId: id }, tx);
    }
    if (liveIds.length > 20)
      await audit("transaction.bulk_deleted", { meta: { count: liveIds.length } }, tx);
    return saveSnapshot(tx, { kind: "deleted", ids: liveIds });
  });
}

/** Sets one category on many transactions (transfers and split transactions are skipped). */
export async function bulkCategorize(ids: string[], categoryId: string | null) {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: t.id, amount: t.amount, payeeId: t.payeeId })
      .from(t)
      .where(and(inArray(t.id, ids), isNull(t.deletedAt), eq(t.isTransfer, false)));
    const counts = await tx
      .select({ id: sp.transactionId, n: sql<number>`count(*)` })
      .from(sp)
      .where(inArray(sp.transactionId, rows.map((r) => r.id).concat("-")))
      .groupBy(sp.transactionId);
    const single = new Set(counts.filter((c) => Number(c.n) === 1).map((c) => c.id));
    const targets = rows.filter((r) => single.has(r.id));
    if (targets.length === 0) throw new UserError("Nothing to categorise.");
    const targetIds = targets.map((r) => r.id);
    const undoId = await saveSnapshot(tx, {
      kind: "updated",
      rows: await captureRows(tx, targetIds),
    });
    if (categoryId) {
      const changed = await tx
        .select({ id: sp.transactionId })
        .from(sp)
        .where(
          and(
            inArray(sp.transactionId, targetIds),
            sql`${sp.categoryId} is distinct from ${categoryId}`,
          ),
        );
      const changedIds = new Set(changed.map((c) => c.id));
      await noteRecategorized(
        tx,
        targets.filter((r) => changedIds.has(r.id) && r.payeeId).map((r) => r.payeeId!),
      );
    }
    await tx.update(sp).set({ categoryId }).where(inArray(sp.transactionId, targetIds));
    await tx.update(t).set({ updatedAt: new Date() }).where(inArray(t.id, targetIds));
    for (const row of targets) {
      await learnPayeeCategory(tx, row.payeeId, [{ categoryId, amount: row.amount }]);
      await audit(
        "transaction.updated",
        { entity: "transaction", entityId: row.id, meta: { fields: "category" } },
        tx,
      );
    }
    return { undoId, count: targets.length };
  });
}

export async function bulkSetStatus(ids: string[], status: TxStatus) {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const all = await withTransferSiblings(tx, ids);
    const undoId = await saveSnapshot(tx, { kind: "updated", rows: await captureRows(tx, all) });
    await tx
      .update(t)
      .set({ status, updatedAt: new Date() })
      .where(and(inArray(t.id, all), isNull(t.deletedAt)));
    return { undoId, count: all.length };
  });
}

// ── Transfers ───────────────────────────────────────────────────────────────

async function transferSides(tx: DbOrTx, input: TransferInput) {
  assertDate(input.date);
  if (input.fromAccountId === input.toAccountId) {
    throw new UserError("Choose two different accounts.");
  }
  if (input.amount <= 0n) throw new UserError("Enter an amount greater than zero.");
  const from = await accountOrThrow(tx, input.fromAccountId);
  const to = await accountOrThrow(tx, input.toAccountId);
  let received = input.amount;
  if (from.currency !== to.currency) {
    if (!input.receivedAmount || input.receivedAmount <= 0n) {
      throw new UserError(`Enter how much arrived in ${to.currency}.`);
    }
    received = input.receivedAmount;
  }
  return { from, to, received };
}

/** A linked pair: money out of one account, into another. Never income or spending. */
export async function createTransfer(input: TransferInput, outer?: DbOrTx) {
  const run = async (tx: DbOrTx) => {
    const { from, to, received } = await transferSides(tx, input);
    const transferGroupId = ulid();
    const shared = {
      date: input.date,
      notesEnc: encryptNullable(input.notes?.trim()),
      status: input.status ?? ("cleared" as const),
      isTransfer: true,
      transferGroupId,
    };
    const rows = await tx
      .insert(t)
      .values([
        { ...shared, accountId: from.id, amount: -input.amount },
        { ...shared, accountId: to.id, amount: received },
      ])
      .returning({ id: t.id });
    await audit("transfer.created", { entity: "transfer", entityId: transferGroupId }, tx);
    return { transferGroupId, ids: rows.map((r) => r.id) };
  };
  return outer ? run(outer) : (await getDb()).transaction(run);
}

/** Edits both halves together so they can never drift apart. Returns an undo id. */
export async function updateTransfer(
  transferGroupId: string,
  input: TransferInput,
): Promise<string> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(t)
      .where(and(eq(t.transferGroupId, transferGroupId), isNull(t.deletedAt)));
    const out = rows.find((r) => r.amount < 0n);
    const into = rows.find((r) => r.amount > 0n);
    if (rows.length !== 2 || !out || !into) throw new UserError("That transfer no longer exists.");
    const { from, to, received } = await transferSides(tx, input);
    const undoId = await saveSnapshot(tx, {
      kind: "updated",
      rows: await captureRows(tx, [out.id, into.id]),
    });
    const shared = {
      date: input.date,
      notesEnc: encryptNullable(input.notes?.trim()),
      status: input.status ?? out.status,
      updatedAt: new Date(),
    };
    await tx
      .update(t)
      .set({ ...shared, accountId: from.id, amount: -input.amount })
      .where(eq(t.id, out.id));
    await tx
      .update(t)
      .set({ ...shared, accountId: to.id, amount: received })
      .where(eq(t.id, into.id));
    await audit("transfer.updated", { entity: "transfer", entityId: transferGroupId }, tx);
    return undoId;
  });
}

// ── Reading ─────────────────────────────────────────────────────────────────

export type TxView = {
  id: string;
  accountId: string;
  accountName: string;
  currency: string;
  date: ISODate;
  amount: bigint;
  payee: string | null;
  notes: string | null;
  status: TxStatus;
  isTransfer: boolean;
  transferGroupId: string | null;
  /** For transfers: the account on the other side, and what moved there. */
  counterpart: { accountId: string; accountName: string; currency: string; amount: bigint } | null;
  splits: {
    categoryId: string | null;
    categoryName: string | null;
    groupName: string | null;
    amount: bigint;
    memo: string | null;
  }[];
  tags: string[];
  origAmount: bigint | null;
  origCurrency: string | null;
  fxRate: string | null;
  fxQuote: string | null;
  importBatchId: string | null;
  recurringId: string | null;
};

const MAX_SCAN = 5000;

async function hydrate(
  tx: DbOrTx,
  rows: (typeof t.$inferSelect & { payeeName: string | null })[],
  accounts: AccountView[],
): Promise<TxView[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const groupIds = rows.map((r) => r.transferGroupId).filter((g): g is string => Boolean(g));
  const [splits, tags, siblings, categories] = await Promise.all([
    tx.select().from(sp).where(inArray(sp.transactionId, ids)),
    tx
      .select({ transactionId: schema.transactionTag.transactionId, name: schema.tag.name })
      .from(schema.transactionTag)
      .innerJoin(schema.tag, eq(schema.tag.id, schema.transactionTag.tagId))
      .where(inArray(schema.transactionTag.transactionId, ids)),
    groupIds.length
      ? tx.select().from(t).where(inArray(t.transferGroupId, groupIds))
      : Promise.resolve([] as (typeof t.$inferSelect)[]),
    listCategories({ includeArchived: true }, tx),
  ]);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  return rows.map((row) => {
    const account = accountById.get(row.accountId);
    const other = siblings.find(
      (s) => s.transferGroupId === row.transferGroupId && s.id !== row.id,
    );
    const otherAccount = other ? accountById.get(other.accountId) : undefined;
    return {
      id: row.id,
      accountId: row.accountId,
      accountName: account?.name ?? "Account",
      currency: account?.currency ?? "USD",
      date: row.date,
      amount: row.amount,
      payee: row.payeeName,
      notes: decryptNullable(row.notesEnc),
      status: row.status,
      isTransfer: row.isTransfer,
      transferGroupId: row.transferGroupId,
      counterpart:
        other && otherAccount
          ? {
              accountId: otherAccount.id,
              accountName: otherAccount.name,
              currency: otherAccount.currency,
              amount: other.amount,
            }
          : null,
      splits: splits
        .filter((s) => s.transactionId === row.id)
        .map((s) => {
          const c = s.categoryId ? categoryById.get(s.categoryId) : undefined;
          return {
            categoryId: s.categoryId,
            categoryName: c?.name ?? null,
            groupName: c?.groupName ?? null,
            amount: s.amount,
            memo: s.memo,
          };
        }),
      tags: tags.filter((g) => g.transactionId === row.id).map((g) => g.name),
      origAmount: row.origAmount,
      origCurrency: row.origCurrency,
      fxRate: row.fxRate,
      fxQuote: row.fxQuote,
      importBatchId: row.importBatchId,
      recurringId: row.recurringId,
    };
  });
}

const selectTx = (tx: DbOrTx) =>
  tx
    .select({ row: t, payeeName: schema.payee.name })
    .from(t)
    .leftJoin(schema.payee, eq(schema.payee.id, t.payeeId));

function matchesText(view: TxView, words: string[]): boolean {
  if (words.length === 0) return true;
  const haystack = [
    view.payee,
    view.notes,
    view.accountName,
    view.counterpart?.accountName,
    ...view.tags,
    ...view.splits.flatMap((s) => [s.categoryName, s.groupName, s.memo]),
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
  return words.every((w) => haystack.includes(w));
}

/**
 * Lists transactions, newest first. Structured filters run in SQL; free-text search also
 * covers encrypted notes, so it is applied after decryption (fine at personal-ledger scale).
 */
export async function listTransactions(
  filter: TxFilter = emptyFilter(),
  page: { limit?: number; offset?: number } = {},
): Promise<{ items: TxView[]; hasMore: boolean }> {
  const db = await getDb();
  const limit = page.limit ?? 100;
  const offset = page.offset ?? 0;
  const [accounts, categories] = await Promise.all([
    listAccounts({ includeArchived: true }, db),
    listCategories({ includeArchived: true }, db),
  ]);
  const where: SQL[] = [isNull(t.deletedAt)];

  const idsMatching = <T extends { id: string }>(
    items: T[],
    needles: string[],
    text: (i: T) => string,
  ) => items.filter((i) => needles.some((n) => text(i).toLowerCase().includes(n))).map((i) => i.id);

  if (filter.accounts.length) {
    const ids = idsMatching(
      accounts,
      filter.accounts,
      (a) => `${a.name} ${a.institutionName ?? ""} ${a.aliases.join(" ")}`,
    );
    where.push(inArray(t.accountId, ids.length ? ids : ["-"]));
  }
  if (filter.accountId) where.push(eq(t.accountId, filter.accountId));
  if (filter.currency) {
    const ids = accounts.filter((a) => a.currency === filter.currency).map((a) => a.id);
    where.push(inArray(t.accountId, ids.length ? ids : ["-"]));
  }
  if (filter.from) where.push(gte(t.date, filter.from));
  if (filter.to) where.push(lte(t.date, filter.to));
  if (filter.status) where.push(eq(t.status, filter.status));
  for (const { op, value } of filter.amounts) {
    // Search amounts are typed in major units; nearly every currency here has 2 decimals.
    const minor = parseAmount(value, "USD");
    if (minor === null) continue;
    const magnitude = sql`abs(${t.amount})`;
    where.push(
      op === ">"
        ? sql`${magnitude} > ${minor}`
        : op === ">="
          ? sql`${magnitude} >= ${minor}`
          : op === "<"
            ? sql`${magnitude} < ${minor}`
            : op === "<="
              ? sql`${magnitude} <= ${minor}`
              : sql`${magnitude} = ${minor}`,
    );
  }
  for (const needle of filter.payees) {
    where.push(
      sql`exists (select 1 from ${schema.payee} p where p.id = ${t.payeeId} and lower(p.name) like ${`%${needle}%`})`,
    );
  }
  if (filter.categories.length) {
    const ids = idsMatching(categories, filter.categories, (c) => `${c.name} ${c.groupName}`);
    where.push(
      sql`exists (select 1 from ${sp} s where s.transaction_id = ${t.id} and s.category_id in ${ids.length ? ids : ["-"]})`,
    );
  }
  for (const tagName of filter.tags) {
    where.push(
      sql`exists (select 1 from ${schema.transactionTag} tt join ${schema.tag} g on g.id = tt.tag_id where tt.transaction_id = ${t.id} and lower(g.name) = ${tagName})`,
    );
  }
  for (const flag of filter.is) {
    if (flag === "transfer") where.push(eq(t.isTransfer, true));
    if (flag === "income") where.push(and(eq(t.isTransfer, false), sql`${t.amount} > 0`)!);
    if (flag === "expense") where.push(and(eq(t.isTransfer, false), sql`${t.amount} < 0`)!);
    if (flag === "uncategorized") {
      where.push(
        sql`exists (select 1 from ${sp} s where s.transaction_id = ${t.id} and s.category_id is null)`,
      );
    }
    if (flag === "split") {
      where.push(sql`(select count(*) from ${sp} s where s.transaction_id = ${t.id}) > 1`);
    }
  }

  const base = selectTx(db)
    .where(and(...where))
    .orderBy(desc(t.date), desc(t.createdAt), desc(t.id));

  if (filter.text.length === 0) {
    const rows = await base.limit(limit + 1).offset(offset);
    const items = await hydrate(
      db,
      rows.slice(0, limit).map((r) => ({ ...r.row, payeeName: r.payeeName })),
      accounts,
    );
    return { items, hasMore: rows.length > limit };
  }
  const rows = await base.limit(MAX_SCAN);
  const all = await hydrate(
    db,
    rows.map((r) => ({ ...r.row, payeeName: r.payeeName })),
    accounts,
  );
  const matched = all.filter((v) => matchesText(v, filter.text));
  return { items: matched.slice(offset, offset + limit), hasMore: matched.length > offset + limit };
}

export async function getTransaction(id: string): Promise<TxView | null> {
  const db = await getDb();
  const rows = await selectTx(db)
    .where(and(eq(t.id, id), isNull(t.deletedAt)))
    .limit(1);
  if (rows.length === 0) return null;
  const accounts = await listAccounts({ includeArchived: true }, db);
  const [view] = await hydrate(db, [{ ...rows[0].row, payeeName: rows[0].payeeName }], accounts);
  return view;
}

/** Change history of one transaction (from the audit log; never contains amounts or notes). */
export async function transactionHistory(id: string, transferGroupId?: string | null) {
  const db = await getDb();
  const entityIds = transferGroupId ? [id, transferGroupId] : [id];
  return db
    .select({ at: schema.auditLog.at, action: schema.auditLog.action, meta: schema.auditLog.meta })
    .from(schema.auditLog)
    .where(inArray(schema.auditLog.entityId, entityIds))
    .orderBy(desc(schema.auditLog.at))
    .limit(50);
}

/** All-in rate of a cross-currency transfer, as "1 FROM = x TO". */
export function transferRateLabel(view: TxView): string | null {
  const c = view.counterpart;
  if (!c || c.currency === view.currency) return null;
  const [out, into] =
    view.amount < 0n
      ? [{ amount: view.amount, currency: view.currency }, c]
      : [c, { amount: view.amount, currency: view.currency }];
  // Quote in the direction that gives a rate above 1 (e.g. "1 USD = 85.2 INR").
  const forward = Number(effectiveRate(out.amount, out.currency, into.amount, into.currency));
  if (forward >= 1) return `1 ${out.currency} = ${forward.toFixed(4)} ${into.currency}`;
  const back = Number(effectiveRate(into.amount, into.currency, out.amount, out.currency));
  return `1 ${into.currency} = ${back.toFixed(4)} ${out.currency}`;
}

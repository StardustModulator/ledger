import "server-only";
import { and, eq, isNull, lte, ne, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { isISODate, type ISODate } from "@/lib/dates";
import { UserError } from "../action";
import { audit } from "../auth/audit";

const t = schema.transaction;

/** Balance of cleared + reconciled transactions up to and including a statement date. */
export async function clearedBalanceAsOf(accountId: string, date: ISODate): Promise<bigint> {
  const db = await getDb();
  const [account] = await db.select().from(schema.account).where(eq(schema.account.id, accountId));
  if (!account) throw new UserError("That account no longer exists.");
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${t.amount}), 0)` })
    .from(t)
    .where(
      and(
        eq(t.accountId, accountId),
        isNull(t.deletedAt),
        ne(t.status, "pending"),
        lte(t.date, date),
      ),
    );
  return account.openingBalance + BigInt(row.total);
}

/**
 * Compares the bank's statement balance with the ledger. When they match, everything cleared up
 * to that date is locked as "reconciled". Otherwise the difference is returned and nothing changes.
 */
export async function reconcile(
  accountId: string,
  statementDate: ISODate,
  statementBalance: bigint,
) {
  if (!isISODate(statementDate)) throw new UserError("Pick a valid statement date.");
  const cleared = await clearedBalanceAsOf(accountId, statementDate);
  const difference = statementBalance - cleared;
  if (difference !== 0n) return { matched: false as const, cleared, difference };
  const db = await getDb();
  const updated = await db.transaction(async (tx) => {
    const rows = await tx
      .update(t)
      .set({ status: "reconciled" })
      .where(
        and(
          eq(t.accountId, accountId),
          isNull(t.deletedAt),
          eq(t.status, "cleared"),
          lte(t.date, statementDate),
        ),
      )
      .returning({ id: t.id });
    await tx.insert(schema.reconciliation).values({
      accountId,
      statementDate,
      statementBalance,
      clearedBalance: cleared,
      completedAt: new Date(),
    });
    await audit(
      "account.reconciled",
      { entity: "account", entityId: accountId, meta: { count: rows.length } },
      tx,
    );
    return rows.length;
  });
  return { matched: true as const, cleared, difference: 0n, updated };
}

export async function lastReconciliation(accountId: string) {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(schema.reconciliation)
    .where(eq(schema.reconciliation.accountId, accountId))
    .orderBy(sql`${schema.reconciliation.statementDate} desc`)
    .limit(1);
  return row ?? null;
}

import "server-only";
import { and, desc, eq, gte, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { rankSuggestions, type Suggestion } from "@/lib/suggest";

const t = schema.transaction;

/** Quick-add chips for right now, from the last 120 days of entries. */
export async function quickSuggestions(timeZone: string, now = new Date()): Promise<Suggestion[]> {
  const db = await getDb();
  const rows = await db
    .select({
      payee: schema.payee.name,
      accountId: t.accountId,
      createdAt: t.createdAt,
      categoryId: sql<
        string | null
      >`(select s.category_id from ${schema.transactionSplit} s where s.transaction_id = ${t.id} limit 1)`,
    })
    .from(t)
    .innerJoin(schema.payee, eq(schema.payee.id, t.payeeId))
    .innerJoin(
      schema.account,
      and(eq(schema.account.id, t.accountId), eq(schema.account.isArchived, false)),
    )
    .where(
      and(
        isNull(t.deletedAt),
        eq(t.isTransfer, false),
        isNotNull(t.payeeId),
        gte(t.createdAt, new Date(now.getTime() - 120 * 86_400_000)),
      ),
    )
    .orderBy(desc(t.createdAt))
    .limit(600);
  const hourOf = (d: Date) =>
    Number(
      new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(d),
    );
  return rankSuggestions(
    rows.map((r) => ({
      payee: r.payee,
      categoryId: r.categoryId,
      accountId: r.accountId,
      hour: hourOf(r.createdAt),
    })),
    hourOf(now),
  );
}

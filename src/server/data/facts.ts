import "server-only";
import { and, eq, gte, isNull, lte } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { ISODate } from "@/lib/dates";
import type { RateBook } from "@/lib/fx";

const t = schema.transaction;
const sp = schema.transactionSplit;

/** One categorised slice of a (non-transfer) transaction — the unit every report is built from. */
export type Fact = {
  transactionId: string;
  date: ISODate;
  accountId: string;
  currency: string;
  /** Signed, in the account currency. */
  amount: bigint;
  categoryId: string | null;
  categoryName: string | null;
  groupId: string | null;
  groupName: string | null;
  payee: string | null;
  kind: "spending" | "income" | "neutral";
  onBudget: boolean;
  fxRate: string | null;
  fxQuote: string | null;
};

/**
 * Classification used everywhere:
 *  - transfer-like categories (e.g. recoverable TCS) → neutral: neither spending nor income
 *  - income-group categories → income
 *  - uncategorised money in → income; everything else → spending
 *    (a refund in an expense category is negative spending, which is what you want)
 * Transfers between accounts have no splits, so they never appear here.
 */
export function classify(
  amount: bigint,
  isIncomeGroup: boolean | null,
  isTransferLike: boolean | null,
): Fact["kind"] {
  if (isTransferLike) return "neutral";
  if (isIncomeGroup) return "income";
  if (isIncomeGroup === null && amount > 0n) return "income";
  return "spending";
}

export async function loadFacts(from: ISODate, to: ISODate): Promise<Fact[]> {
  const db = await getDb();
  const rows = await db
    .select({
      transactionId: t.id,
      date: t.date,
      accountId: t.accountId,
      currency: schema.account.currency,
      onBudget: schema.account.onBudget,
      amount: sp.amount,
      categoryId: sp.categoryId,
      categoryName: schema.category.name,
      isTransferLike: schema.category.isTransferLike,
      groupId: schema.categoryGroup.id,
      groupName: schema.categoryGroup.name,
      isIncome: schema.categoryGroup.isIncome,
      payee: schema.payee.name,
      fxRate: t.fxRate,
      fxQuote: t.fxQuote,
    })
    .from(sp)
    .innerJoin(t, eq(t.id, sp.transactionId))
    .innerJoin(schema.account, eq(schema.account.id, t.accountId))
    .leftJoin(schema.category, eq(schema.category.id, sp.categoryId))
    .leftJoin(schema.categoryGroup, eq(schema.categoryGroup.id, schema.category.groupId))
    .leftJoin(schema.payee, eq(schema.payee.id, t.payeeId))
    .where(and(isNull(t.deletedAt), eq(t.isTransfer, false), gte(t.date, from), lte(t.date, to)));
  return rows.map(({ isIncome, isTransferLike, ...r }) => ({
    ...r,
    kind: classify(r.amount, r.categoryId ? isIncome : null, r.categoryId ? isTransferLike : null),
  }));
}

/** A fact's amount in another currency (manual rate on the transaction wins). Null = no rate known. */
export function factIn(fact: Fact, currency: string, book: RateBook): bigint | null {
  const override = fact.fxQuote === currency ? fact.fxRate : null;
  return book.convert(fact.amount, fact.currency, currency, fact.date, override);
}

export type Totals = { spending: bigint; income: bigint; missingRates: number };

/** Spending (positive number = money spent) and income in one currency. */
export function totalsIn(facts: Fact[], currency: string, book: RateBook): Totals {
  const totals: Totals = { spending: 0n, income: 0n, missingRates: 0 };
  for (const fact of facts) {
    if (fact.kind === "neutral") continue;
    const value = factIn(fact, currency, book);
    if (value === null) {
      totals.missingRates++;
      continue;
    }
    if (fact.kind === "income") totals.income += value;
    else totals.spending -= value;
  }
  return totals;
}

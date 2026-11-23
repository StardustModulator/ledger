import "server-only";
import { and, eq, gte, isNotNull, isNull, lte, min } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { addMonths, startOfMonth, type ISODate } from "@/lib/dates";
import { netWorth } from "@/lib/networth";
import {
  balanceOn,
  cashFlowByMonth,
  runway,
  transferCost,
  trendDates,
  type Period,
  type ReportRow,
  type TransferCost,
} from "@/lib/reports";
import { LIABILITY_TYPES, listAccounts } from "./accounts";
import { listCategories } from "./categories";
import { factIn, loadFacts } from "./facts";
import { loadRateBook } from "./fx";

const t = schema.transaction;

/** Facts for a date range, valued in `currency`. Amounts without a known rate are counted, not guessed. */
export async function loadReportRows(from: ISODate, to: ISODate, currency: string) {
  const [facts, book] = await Promise.all([loadFacts(from, to), loadRateBook()]);
  const rows: ReportRow[] = [];
  let missingRates = 0;
  for (const fact of facts) {
    if (fact.kind === "neutral") continue;
    const value = factIn(fact, currency, book);
    if (value === null) {
      missingRates++;
      continue;
    }
    rows.push({
      date: fact.date,
      value,
      kind: fact.kind,
      categoryId: fact.categoryId,
      categoryName: fact.categoryName ?? "Uncategorised",
      groupName: fact.groupName ?? "Uncategorised",
      payee: fact.payee,
      currency: fact.currency,
      native: fact.amount,
    });
  }
  return { rows, missingRates };
}

/** Budget assigned per category over the months of a period, in `currency`. */
export async function loadBudgetsFor(period: Period, currency: string) {
  const db = await getDb();
  const [rows, categories, book] = await Promise.all([
    db
      .select()
      .from(schema.budgetMonth)
      .where(
        and(
          gte(schema.budgetMonth.month, startOfMonth(period.from)),
          lte(schema.budgetMonth.month, period.to),
        ),
      ),
    listCategories({ includeArchived: true }),
    loadRateBook(),
  ]);
  const byId = new Map(categories.map((c) => [c.id, c]));
  return rows.flatMap((b) => {
    const amount = book.convert(b.assigned, b.currency, currency, b.month);
    const c = byId.get(b.categoryId);
    return amount === null || !c
      ? []
      : [{ categoryId: b.categoryId, name: c.name, group: c.groupName, amount }];
  });
}

/** Cross-currency transfers in a period with their all-in cost against the day's reference rate. */
export async function loadTransferCosts(from: ISODate, to: ISODate): Promise<TransferCost[]> {
  const db = await getDb();
  const [rows, accounts, book] = await Promise.all([
    db
      .select({ group: t.transferGroupId, accountId: t.accountId, amount: t.amount, date: t.date })
      .from(t)
      .where(
        and(
          eq(t.isTransfer, true),
          isNotNull(t.transferGroupId),
          isNull(t.deletedAt),
          gte(t.date, from),
          lte(t.date, to),
        ),
      ),
    listAccounts({ includeArchived: true }),
    loadRateBook(),
  ]);
  const currencyOf = new Map(accounts.map((a) => [a.id, a.currency]));
  const groups = new Map<string, typeof rows>();
  for (const row of rows) groups.set(row.group!, [...(groups.get(row.group!) ?? []), row]);
  const out: TransferCost[] = [];
  for (const pair of groups.values()) {
    const sent = pair.find((p) => p.amount < 0n);
    const received = pair.find((p) => p.amount > 0n);
    if (!sent || !received) continue;
    const fromCurrency = currencyOf.get(sent.accountId);
    const toCurrency = currencyOf.get(received.accountId);
    if (!fromCurrency || !toCurrency || fromCurrency === toCurrency) continue;
    out.push(
      transferCost(
        {
          date: sent.date,
          fromCurrency,
          toCurrency,
          sent: -sent.amount,
          received: received.amount,
        },
        book.convert(-sent.amount, fromCurrency, toCurrency, sent.date),
      ),
    );
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : -1));
}

export type TrendPoint = { date: ISODate; assets: bigint; liabilities: bigint; net: bigint };

/** Net worth at each month end of the range, computed from the transactions themselves. */
export async function loadNetWorthTrend(
  from: ISODate,
  to: ISODate,
  currency: string,
): Promise<TrendPoint[]> {
  const db = await getDb();
  const [accounts, movements, book, [first]] = await Promise.all([
    listAccounts(),
    db
      .select({ accountId: t.accountId, date: t.date, amount: t.amount })
      .from(t)
      .where(isNull(t.deletedAt)),
    loadRateBook(),
    db.select({ date: min(t.date) }).from(t),
  ]);
  if (accounts.length === 0) return [];
  const earliest = [first.date, ...accounts.map((a) => a.openingDate)]
    .filter((d): d is string => Boolean(d))
    .sort()[0];
  const start = earliest > from ? earliest : from;
  if (start > to) return [];
  const byAccount = new Map<string, { date: ISODate; amount: bigint }[]>();
  for (const mv of movements)
    byAccount.set(mv.accountId, [...(byAccount.get(mv.accountId) ?? []), mv]);
  return trendDates(start, to).map((date) => {
    const worth = netWorth(
      accounts
        .filter((a) => a.openingDate <= date)
        .map((a) => ({
          currency: a.currency,
          country: a.country,
          balance: balanceOn(a.openingBalance, byAccount.get(a.id) ?? [], date),
        })),
      book,
      currency,
      date,
    );
    return { date, assets: worth.assets, liabilities: worth.liabilities, net: worth.net };
  });
}

/** Burn rate and how long the spendable money lasts. */
export async function loadRunway(today: ISODate, currency: string, graduation: ISODate | null) {
  const from = addMonths(startOfMonth(today), -6);
  const [{ rows }, accounts, book] = await Promise.all([
    loadReportRows(from, today, currency),
    listAccounts(),
    loadRateBook(),
  ]);
  let funds = 0n;
  for (const a of accounts) {
    if (!a.onBudget || LIABILITY_TYPES.has(a.type)) continue;
    funds += book.convert(a.balance, a.currency, currency, today) ?? 0n;
  }
  // Debts on budget accounts (credit cards) reduce what is really available.
  for (const a of accounts) {
    if (a.onBudget && LIABILITY_TYPES.has(a.type))
      funds += book.convert(a.balance, a.currency, currency, today) ?? 0n;
  }
  const monthly = cashFlowByMonth(rows, from, today).map((f) => ({
    month: f.month,
    spending: f.spending,
  }));
  return { funds, monthly, result: runway({ funds, monthly, today, graduation }) };
}

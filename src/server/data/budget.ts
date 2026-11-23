import "server-only";
import { and, eq, lte, min } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { addMonths, endOfMonth, isISODate, startOfMonth, type ISODate } from "@/lib/dates";
import { budgetKey, computeBudget, UNCATEGORIZED, type BudgetMonth } from "@/lib/budget";
import { UserError } from "../action";
import { audit } from "../auth/audit";
import { LIABILITY_TYPES } from "./accounts";
import { listCategoryTree, type CategoryGroupView } from "./categories";
import { factIn, loadFacts } from "./facts";
import { loadRateBook } from "./fx";
import { saveSnapshot } from "./transactions";

const b = schema.budgetMonth;

function assertMonth(month: string): asserts month is ISODate {
  if (!isISODate(month) || !month.endsWith("-01")) throw new UserError("That isn't a valid month.");
}

export type BudgetView = {
  budget: BudgetMonth;
  groups: CategoryGroupView[];
  currency: string;
  /** Amounts that couldn't be converted because no exchange rate is known yet. */
  missingRates: number;
  hasAnyBudget: boolean;
};

/** Everything the budget screen (and the Today hero) needs for one month, in the base currency. */
export async function loadBudget(month: ISODate, baseCurrency: string): Promise<BudgetView> {
  assertMonth(month);
  const db = await getDb();
  const [[first], [firstBudget], book, groups, assignedRows, accounts] = await Promise.all([
    db.select({ date: min(schema.transaction.date) }).from(schema.transaction),
    db.select({ month: min(b.month) }).from(b),
    loadRateBook(),
    listCategoryTree({ includeArchived: true }),
    db.select().from(b).where(lte(b.month, month)),
    db.select().from(schema.account).where(eq(schema.account.onBudget, true)),
  ]);

  const candidates = [
    month,
    first.date ? startOfMonth(first.date) : month,
    firstBudget.month ?? month,
  ];
  // Look back at most five years; older history can't change this month's picture meaningfully.
  const floor = addMonths(month, -60);
  let start = candidates.reduce((a, c) => (c < a ? c : a));
  if (start < floor) start = floor;
  const months: ISODate[] = [];
  for (let m = start; m <= month; m = addMonths(m, 1)) months.push(m);

  const facts = await loadFacts(start, endOfMonth(month));
  const activity = new Map<string, bigint>();
  const income = new Map<ISODate, bigint>();
  let missingRates = 0;
  for (const fact of facts) {
    if (!fact.onBudget || fact.kind === "neutral") continue;
    const value = factIn(fact, baseCurrency, book);
    if (value === null) {
      missingRates++;
      continue;
    }
    const m = startOfMonth(fact.date);
    if (fact.kind === "income") income.set(m, (income.get(m) ?? 0n) + value);
    else {
      const key = budgetKey(m, fact.categoryId ?? UNCATEGORIZED);
      activity.set(key, (activity.get(key) ?? 0n) + value);
    }
  }

  const assigned = new Map<string, bigint>();
  for (const row of assignedRows) {
    const value = book.convert(row.assigned, row.currency, baseCurrency, row.month);
    if (value === null) missingRates++;
    else assigned.set(budgetKey(row.month, row.categoryId), value);
  }

  let startingBalance = 0n;
  for (const account of accounts) {
    if (LIABILITY_TYPES.has(account.type)) continue;
    const value = book.convert(
      account.openingBalance,
      account.currency,
      baseCurrency,
      account.openingDate,
    );
    if (value === null) missingRates++;
    else startingBalance += value;
  }

  const expenseGroups = groups.filter((g) => !g.isIncome);
  const rolloverOf = new Map(
    (
      await db
        .select({ id: schema.category.id, rollover: schema.category.rollover })
        .from(schema.category)
    ).map((c) => [c.id, c.rollover]),
  );
  const budget = computeBudget({
    months,
    categories: expenseGroups.flatMap((g) =>
      g.categories
        .filter((c) => !c.isTransferLike)
        .map((c) => ({ id: c.id, rollover: rolloverOf.get(c.id) ?? true })),
    ),
    assigned,
    activity,
    income,
    startingBalance,
  });
  return {
    budget,
    groups: expenseGroups,
    currency: baseCurrency,
    missingRates,
    hasAnyBudget: assignedRows.length > 0,
  };
}

async function currentRows(month: ISODate, categoryIds: string[]) {
  const db = await getDb();
  const rows = await db.select().from(b).where(eq(b.month, month));
  return categoryIds.map((categoryId) => {
    const row = rows.find((r) => r.categoryId === categoryId);
    return {
      categoryId,
      assigned: row ? row.assigned.toString() : null,
      currency: row?.currency ?? "USD",
    };
  });
}

async function write(month: ISODate, categoryId: string, amount: bigint, currency: string) {
  const db = await getDb();
  if (amount === 0n) {
    await db.delete(b).where(and(eq(b.month, month), eq(b.categoryId, categoryId)));
    return;
  }
  await db
    .insert(b)
    .values({ month, categoryId, assigned: amount, currency })
    .onConflictDoUpdate({ target: [b.month, b.categoryId], set: { assigned: amount, currency } });
}

/** Sets the amount assigned to a category for a month. Returns an undo id. */
export async function setAssigned(
  month: string,
  categoryId: string,
  amount: bigint,
  currency: string,
) {
  assertMonth(month);
  if (amount < 0n) throw new UserError("A budget can't be negative.");
  const db = await getDb();
  const undoId = await saveSnapshot(db, {
    kind: "budget",
    month,
    rows: await currentRows(month, [categoryId]),
  });
  await write(month, categoryId, amount, currency);
  await audit("budget.assigned", { entity: "category", entityId: categoryId, meta: { month } });
  return undoId;
}

/** Moves budget between two categories in the same month. Returns an undo id. */
export async function moveMoney(
  month: string,
  fromId: string,
  toId: string,
  amount: bigint,
  currency: string,
) {
  assertMonth(month);
  if (amount <= 0n) throw new UserError("Enter an amount greater than zero.");
  if (fromId === toId) throw new UserError("Choose two different categories.");
  const db = await getDb();
  const before = await currentRows(month, [fromId, toId]);
  const fromAssigned = BigInt(before[0].assigned ?? "0");
  if (before.some((r) => r.assigned !== null && r.currency !== currency)) {
    throw new UserError("These budgets were set in a different currency. Set them again first.");
  }
  if (fromAssigned < amount)
    throw new UserError("That's more than is assigned to the first category this month.");
  const undoId = await saveSnapshot(db, { kind: "budget", month, rows: before });
  await write(month, fromId, fromAssigned - amount, currency);
  await write(month, toId, BigInt(before[1].assigned ?? "0") + amount, currency);
  await audit("budget.moved", { meta: { month } });
  return undoId;
}

/** Copies last month's assignments into categories that have none yet this month. */
export async function copyPreviousMonth(month: string) {
  assertMonth(month);
  const db = await getDb();
  const [previous, existing] = await Promise.all([
    db
      .select()
      .from(b)
      .where(eq(b.month, addMonths(month, -1))),
    db.select().from(b).where(eq(b.month, month)),
  ]);
  const todo = previous.filter((p) => !existing.some((e) => e.categoryId === p.categoryId));
  if (todo.length === 0) throw new UserError("Nothing to copy from last month.");
  const undoId = await saveSnapshot(db, {
    kind: "budget",
    month,
    rows: todo.map((p) => ({ categoryId: p.categoryId, assigned: null, currency: p.currency })),
  });
  await db.insert(b).values(
    todo.map((p) => ({
      month,
      categoryId: p.categoryId,
      assigned: p.assigned,
      currency: p.currency,
    })),
  );
  await audit("budget.copied", { meta: { month, count: todo.length } });
  return { undoId, count: todo.length };
}

export async function setCategoryRollover(categoryId: string, rollover: boolean) {
  const db = await getDb();
  await db.update(schema.category).set({ rollover }).where(eq(schema.category.id, categoryId));
}

export async function setBudgetMode(userId: string, mode: "zero_based" | "limits") {
  const db = await getDb();
  await db.update(schema.user).set({ budgetMode: mode }).where(eq(schema.user.id, userId));
  await audit("settings.changed", { meta: { setting: "budget_mode", mode } });
}

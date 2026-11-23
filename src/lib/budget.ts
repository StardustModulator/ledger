import type { ISODate } from "./dates";

/** Row id used for spending that has no category yet. */
export const UNCATEGORIZED = "";

export type BudgetRow = {
  categoryId: string;
  /** Carried in from last month (positive = unused money, negative = overspending). */
  carriedIn: bigint;
  assigned: bigint;
  /** Signed: negative = money spent, positive = refunds. */
  activity: bigint;
  /** carriedIn + assigned + activity. */
  available: bigint;
};

export type BudgetMonth = {
  month: ISODate;
  rows: Map<string, BudgetRow>;
  /** Zero-based: money not yet given a job. */
  readyToAssign: bigint;
  totalAssigned: bigint;
  totalSpent: bigint;
  /** Limits view: this month's total budget (incl. rollover) minus everything spent. */
  leftToSpend: bigint;
};

export type BudgetInput = {
  /** Consecutive month starts, oldest first; the last one is the month being shown. */
  months: ISODate[];
  categories: { id: string; rollover: boolean }[];
  /** `${month}|${categoryId}` → amount in the base currency. */
  assigned: Map<string, bigint>;
  /** `${month}|${categoryId}` → signed spending activity in the base currency. */
  activity: Map<string, bigint>;
  /** month → income into on-budget accounts. */
  income: Map<ISODate, bigint>;
  /** Opening balances of on-budget accounts (what you had before tracking started). */
  startingBalance: bigint;
};

export const budgetKey = (month: ISODate, categoryId: string) => `${month}|${categoryId}`;

/**
 * The budget for the last month in `months`.
 *
 *   available   = carried in + assigned + activity          (per category, month by month)
 *   carried in  = last month's available, if the category rolls over (both unused and overspent)
 *   ready to assign = starting balance + all income so far − everything assigned so far
 */
export function computeBudget(input: BudgetInput): BudgetMonth {
  const target = input.months[input.months.length - 1];
  const rows = new Map<string, BudgetRow>();
  const all = [...input.categories, { id: UNCATEGORIZED, rollover: false }];

  for (const category of all) {
    let carry = 0n;
    let row: BudgetRow | null = null;
    for (const month of input.months) {
      const carriedIn = category.rollover ? carry : 0n;
      const assigned = input.assigned.get(budgetKey(month, category.id)) ?? 0n;
      const activity = input.activity.get(budgetKey(month, category.id)) ?? 0n;
      const available = carriedIn + assigned + activity;
      carry = available;
      row = { categoryId: category.id, carriedIn, assigned, activity, available };
    }
    if (row) rows.set(category.id, row);
  }

  let income = 0n;
  let assignedEver = 0n;
  for (const month of input.months) {
    income += input.income.get(month) ?? 0n;
    for (const category of input.categories) {
      assignedEver += input.assigned.get(budgetKey(month, category.id)) ?? 0n;
    }
  }

  let totalAssigned = 0n;
  let totalSpent = 0n;
  let budget = 0n;
  for (const row of rows.values()) {
    totalAssigned += row.assigned;
    totalSpent -= row.activity;
    budget += row.assigned + row.carriedIn;
  }

  return {
    month: target,
    rows,
    readyToAssign: input.startingBalance + income - assignedEver,
    totalAssigned,
    totalSpent,
    leftToSpend: budget - totalSpent,
  };
}

export type BudgetStatus = "none" | "ok" | "close" | "over";

/** on track (< 90% used) · close (≥ 90%) · over (> 100%, or spending with no budget at all). */
export function budgetStatus(
  row: Pick<BudgetRow, "carriedIn" | "assigned" | "activity">,
): BudgetStatus {
  const budget = row.carriedIn + row.assigned;
  const spent = -row.activity;
  if (spent <= 0n) return budget > 0n ? "ok" : "none";
  if (budget <= 0n || spent > budget) return "over";
  return spent * 10n >= budget * 9n ? "close" : "ok";
}

/** Percentage of the budget used, 0–100, for progress bars. */
export function budgetUsed(row: Pick<BudgetRow, "carriedIn" | "assigned" | "activity">): number {
  const budget = row.carriedIn + row.assigned;
  const spent = -row.activity;
  if (spent <= 0n) return 0;
  if (budget <= 0n) return 100;
  return Math.min(100, Number((spent * 1000n) / budget) / 10);
}

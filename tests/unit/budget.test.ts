import { describe, expect, test } from "vitest";
import {
  budgetKey,
  budgetStatus,
  budgetUsed,
  computeBudget,
  UNCATEGORIZED,
  type BudgetInput,
} from "@/lib/budget";
import { goalProgress, monthsUntil } from "@/lib/goals";
import { detectRecurring, type HistoryItem } from "@/lib/recurring-detect";
import { applyRules, conditionMatches, describeCondition, type Rule } from "@/lib/rules";

const JAN = "2027-01-01";
const FEB = "2027-02-01";
const MAR = "2027-03-01";

const input = (over: Partial<BudgetInput> = {}): BudgetInput => ({
  months: [JAN, FEB, MAR],
  categories: [
    { id: "groceries", rollover: true },
    { id: "rent", rollover: true },
    { id: "fun", rollover: false },
  ],
  assigned: new Map(),
  activity: new Map(),
  income: new Map(),
  startingBalance: 0n,
  ...over,
});
const m = (entries: [string, string, bigint][]) =>
  new Map(entries.map(([month, cat, v]) => [budgetKey(month, cat), v]));

describe("budget: available per category", () => {
  test("available = assigned + activity in a single month", () => {
    const b = computeBudget(
      input({
        months: [JAN],
        assigned: m([[JAN, "groceries", 40000n]]),
        activity: m([[JAN, "groceries", -15050n]]),
      }),
    );
    expect(b.rows.get("groceries")).toEqual({
      categoryId: "groceries",
      carriedIn: 0n,
      assigned: 40000n,
      activity: -15050n,
      available: 24950n,
    });
  });

  test("unused money rolls over month after month", () => {
    const b = computeBudget(
      input({
        assigned: m([
          [JAN, "groceries", 40000n],
          [FEB, "groceries", 40000n],
          [MAR, "groceries", 40000n],
        ]),
        activity: m([
          [JAN, "groceries", -30000n],
          [FEB, "groceries", -35000n],
          [MAR, "groceries", -10000n],
        ]),
      }),
    );
    // Jan leaves 100, Feb leaves 100 + 50 = 150, Mar starts with 150
    expect(b.rows.get("groceries")).toMatchObject({
      carriedIn: 15000n,
      assigned: 40000n,
      available: 45000n,
    });
  });

  test("overspending rolls over too and eats next month's budget", () => {
    const b = computeBudget(
      input({
        months: [JAN, FEB],
        assigned: m([
          [JAN, "groceries", 40000n],
          [FEB, "groceries", 40000n],
        ]),
        activity: m([
          [JAN, "groceries", -46000n],
          [FEB, "groceries", -10000n],
        ]),
      }),
    );
    expect(b.rows.get("groceries")).toMatchObject({ carriedIn: -6000n, available: 24000n });
  });

  test("a category with rollover off starts fresh every month", () => {
    const b = computeBudget(
      input({
        months: [JAN, FEB],
        assigned: m([
          [JAN, "fun", 10000n],
          [FEB, "fun", 10000n],
        ]),
        activity: m([[JAN, "fun", -2500n]]),
      }),
    );
    expect(b.rows.get("fun")).toMatchObject({ carriedIn: 0n, available: 10000n });
  });

  test("a month with nothing assigned still carries the balance through", () => {
    const b = computeBudget(
      input({ assigned: m([[JAN, "rent", 90000n]]), activity: m([[MAR, "rent", -90000n]]) }),
    );
    expect(b.rows.get("rent")).toMatchObject({
      carriedIn: 90000n,
      assigned: 0n,
      activity: -90000n,
      available: 0n,
    });
  });

  test("refunds increase what's available", () => {
    const b = computeBudget(
      input({
        months: [JAN],
        assigned: m([[JAN, "fun", 5000n]]),
        activity: m([[JAN, "fun", 1200n]]),
      }),
    );
    expect(b.rows.get("fun")!.available).toBe(6200n);
  });

  test("uncategorised spending shows up as its own overspent row and never rolls over", () => {
    const b = computeBudget(
      input({
        months: [JAN, FEB],
        activity: m([
          [JAN, UNCATEGORIZED, -9900n],
          [FEB, UNCATEGORIZED, -100n],
        ]),
      }),
    );
    expect(b.rows.get(UNCATEGORIZED)).toMatchObject({
      carriedIn: 0n,
      activity: -100n,
      available: -100n,
    });
  });
});

describe("budget: ready to assign (zero-based)", () => {
  test("income − assigned, accumulated across months", () => {
    const b = computeBudget(
      input({
        startingBalance: 50000n,
        income: new Map([
          [JAN, 100000n],
          [MAR, 100000n],
        ]),
        assigned: m([
          [JAN, "rent", 90000n],
          [FEB, "rent", 90000n],
          [MAR, "groceries", 30000n],
        ]),
      }),
    );
    expect(b.readyToAssign).toBe(50000n + 200000n - 210000n);
  });

  test("assigning more than you have makes it negative", () => {
    const b = computeBudget(input({ months: [JAN], assigned: m([[JAN, "rent", 100n]]) }));
    expect(b.readyToAssign).toBe(-100n);
  });

  test("spending does not change ready-to-assign — only assigning does", () => {
    const base = input({
      months: [JAN],
      income: new Map([[JAN, 1000n]]),
      assigned: m([[JAN, "fun", 400n]]),
    });
    const spent = { ...base, activity: m([[JAN, "fun", -400n]]) };
    expect(computeBudget(base).readyToAssign).toBe(600n);
    expect(computeBudget(spent).readyToAssign).toBe(600n);
  });
});

describe("budget: totals and left to spend", () => {
  test("left to spend = this month's budget incl. rollover − everything spent, budgeted or not", () => {
    const b = computeBudget(
      input({
        months: [JAN, FEB],
        assigned: m([
          [JAN, "groceries", 40000n],
          [FEB, "groceries", 40000n],
          [FEB, "fun", 10000n],
        ]),
        activity: m([
          [JAN, "groceries", -30000n],
          [FEB, "groceries", -20000n],
          [FEB, "rent", -5000n],
          [FEB, UNCATEGORIZED, -1000n],
        ]),
      }),
    );
    expect(b.totalAssigned).toBe(50000n);
    expect(b.totalSpent).toBe(26000n);
    expect(b.leftToSpend).toBe(10000n + 40000n + 10000n - 26000n);
  });
});

describe("budget status colours", () => {
  const row = (assigned: bigint, activity: bigint, carriedIn = 0n) => ({
    assigned,
    activity,
    carriedIn,
  });
  test("on track below 90%", () => {
    expect(budgetStatus(row(10000n, -8999n))).toBe("ok");
    expect(budgetUsed(row(10000n, -5000n))).toBe(50);
  });
  test("close at 90% and up to 100%", () => {
    expect(budgetStatus(row(10000n, -9000n))).toBe("close");
    expect(budgetStatus(row(10000n, -10000n))).toBe("close");
  });
  test("over above 100%, or any spending without a budget", () => {
    expect(budgetStatus(row(10000n, -10001n))).toBe("over");
    expect(budgetStatus(row(0n, -1n))).toBe("over");
    expect(budgetUsed(row(0n, -1n))).toBe(100);
    expect(budgetUsed(row(10000n, -25000n))).toBe(100);
  });
  test("rollover counts as budget", () => {
    expect(budgetStatus(row(0n, -5000n, 10000n))).toBe("ok");
    expect(budgetStatus(row(10000n, -5000n, -6000n))).toBe("over");
  });
  test("nothing spent", () => {
    expect(budgetStatus(row(10000n, 0n))).toBe("ok");
    expect(budgetStatus(row(0n, 0n))).toBe("none");
    expect(budgetStatus(row(0n, 500n))).toBe("none"); // just a refund
  });
});

describe("rules engine", () => {
  const subject = {
    payee: "SAFEWAY #1234 BALTIMORE",
    notes: "weekly shop",
    account: "Chase Checking",
    amount: 6012n,
  };
  const rule = (
    id: string,
    priority: number,
    match: Rule["match"],
    actions: Rule["actions"],
    enabled = true,
  ): Rule => ({
    id,
    priority,
    match,
    actions,
    enabled,
  });

  test("text operators are case-insensitive", () => {
    expect(conditionMatches({ field: "payee", op: "contains", value: "safeway" }, subject)).toBe(
      true,
    );
    expect(conditionMatches({ field: "payee", op: "starts_with", value: "Safe" }, subject)).toBe(
      true,
    );
    expect(conditionMatches({ field: "payee", op: "starts_with", value: "way" }, subject)).toBe(
      false,
    );
    expect(conditionMatches({ field: "payee", op: "equals", value: "safeway" }, subject)).toBe(
      false,
    );
    expect(conditionMatches({ field: "notes", op: "equals", value: "Weekly Shop" }, subject)).toBe(
      true,
    );
    expect(conditionMatches({ field: "account", op: "contains", value: "chase" }, subject)).toBe(
      true,
    );
    expect(conditionMatches({ field: "payee", op: "contains", value: "  " }, subject)).toBe(false);
  });

  test("amount operators compare major units", () => {
    expect(conditionMatches({ field: "amount", op: "gt", value: "60" }, subject)).toBe(true);
    expect(conditionMatches({ field: "amount", op: "gt", value: "60.12" }, subject)).toBe(false);
    expect(conditionMatches({ field: "amount", op: "lt", value: "100" }, subject)).toBe(true);
    expect(conditionMatches({ field: "amount", op: "equals", value: "60.12" }, subject)).toBe(true);
    expect(conditionMatches({ field: "amount", op: "gt", value: "abc" }, subject)).toBe(false);
    expect(conditionMatches({ field: "amount", op: "contains", value: "60" }, subject)).toBe(false);
  });

  test("all conditions of a rule must hold", () => {
    const r = rule(
      "r",
      1,
      [
        { field: "payee", op: "contains", value: "safeway" },
        { field: "amount", op: "gt", value: "100" },
      ],
      { categoryId: "bulk" },
    );
    expect(applyRules([r], subject)).toEqual({ matched: [] });
    expect(applyRules([r], { ...subject, amount: 20000n })).toEqual({
      categoryId: "bulk",
      matched: ["r"],
    });
  });

  test("lower priority number wins; later rules only fill what is still empty", () => {
    const rules = [
      rule("late", 50, [{ field: "payee", op: "contains", value: "safeway" }], {
        categoryId: "general",
        tag: "food",
      }),
      rule("early", 10, [{ field: "payee", op: "contains", value: "baltimore" }], {
        categoryId: "groceries",
        payee: "Safeway",
      }),
    ];
    expect(applyRules(rules, subject)).toEqual({
      categoryId: "groceries",
      payee: "Safeway",
      tag: "food",
      matched: ["early", "late"],
    });
  });

  test("disabled rules and rules without conditions never match", () => {
    const rules = [
      rule(
        "off",
        1,
        [{ field: "payee", op: "contains", value: "safeway" }],
        { categoryId: "x" },
        false,
      ),
      rule("empty", 2, [], { categoryId: "y" }),
    ];
    expect(applyRules(rules, subject)).toEqual({ matched: [] });
  });

  test("a rule that adds nothing new is not counted as a hit", () => {
    const rules = [
      rule("a", 1, [{ field: "payee", op: "contains", value: "safeway" }], { categoryId: "one" }),
      rule("b", 2, [{ field: "payee", op: "contains", value: "safeway" }], { categoryId: "two" }),
    ];
    expect(applyRules(rules, subject)).toEqual({ categoryId: "one", matched: ["a"] });
  });

  test("descriptions read naturally", () => {
    expect(describeCondition({ field: "payee", op: "contains", value: "SAFEWAY" })).toBe(
      "Payee contains “SAFEWAY”",
    );
    expect(describeCondition({ field: "amount", op: "gt", value: "500" })).toBe(
      "Amount is more than 500",
    );
  });
});

describe("recurring detection", () => {
  const series = (
    payee: string,
    dates: string[],
    amounts: bigint[],
    accountId = "chase",
  ): HistoryItem[] =>
    dates.map((date, i) => ({
      payee,
      date,
      amount: amounts[i % amounts.length],
      accountId,
      categoryId: "cat",
    }));

  test("monthly bill with a fixed amount", () => {
    const [s] = detectRecurring(
      series("Spotify", ["2026-11-12", "2026-12-12", "2027-01-12"], [-1299n]),
      "2027-01-20",
    );
    expect(s).toEqual({
      payee: "Spotify",
      accountId: "chase",
      categoryId: "cat",
      amount: -1299n,
      isEstimate: false,
      rrule: "FREQ=MONTHLY;BYMONTHDAY=12",
      nextDate: "2027-02-11",
      occurrences: 3,
    });
  });

  test("a varying utility bill is flagged as an estimate using the median", () => {
    const [s] = detectRecurring(
      series(
        "BGE",
        ["2026-10-03", "2026-11-04", "2026-12-03", "2027-01-05"],
        [-8000n, -9100n, -8600n, -8800n],
      ),
      "2027-01-10",
    );
    expect(s).toMatchObject({
      isEstimate: true,
      amount: -8800n,
      rrule: "FREQ=MONTHLY;BYMONTHDAY=5",
    });
  });

  test("fortnightly income", () => {
    const [s] = detectRecurring(
      series("JHU Payroll", ["2027-01-08", "2027-01-22", "2027-02-05"], [48000n]),
      "2027-02-10",
    );
    expect(s).toMatchObject({
      amount: 48000n,
      rrule: "FREQ=WEEKLY;INTERVAL=2",
      nextDate: "2027-02-19",
    });
  });

  test("needs three occurrences, a steady rhythm and similar amounts", () => {
    expect(
      detectRecurring(series("Twice", ["2026-12-12", "2027-01-12"], [-500n]), "2027-01-20"),
    ).toEqual([]);
    expect(
      detectRecurring(
        series("Irregular", ["2026-11-01", "2026-11-09", "2027-01-12"], [-500n]),
        "2027-01-20",
      ),
    ).toEqual([]);
    expect(
      detectRecurring(
        series("Wild", ["2026-11-12", "2026-12-12", "2027-01-12"], [-500n, -5000n, -900n]),
        "2027-01-20",
      ),
    ).toEqual([]);
  });

  test("a subscription that stopped long ago is not suggested", () => {
    expect(
      detectRecurring(
        series("Old Gym", ["2026-01-05", "2026-02-05", "2026-03-05"], [-3000n]),
        "2027-01-20",
      ),
    ).toEqual([]);
  });

  test("the same payee from two accounts is treated separately; largest first", () => {
    const history = [
      ...series("Rent", ["2026-11-01", "2026-12-01", "2027-01-01"], [-95000n]),
      ...series("Netflix", ["2026-11-10", "2026-12-10", "2027-01-10"], [-1549n], "visa"),
      ...series("Netflix", ["2026-12-20"], [-1549n], "chase"),
    ];
    expect(detectRecurring(history, "2027-01-15").map((s) => [s.payee, s.accountId])).toEqual([
      ["Rent", "chase"],
      ["Netflix", "visa"],
    ]);
  });

  test("an overdue next date is moved to today rather than the past", () => {
    const [s] = detectRecurring(
      series("Phone", ["2026-10-01", "2026-11-01", "2026-12-01"], [-1500n]),
      "2027-01-05",
    );
    expect(s.nextDate).toBe("2027-01-05");
  });
});

describe("goals", () => {
  test("months until counts the current month", () => {
    expect(monthsUntil("2027-01-15", "2027-01-31")).toBe(1);
    expect(monthsUntil("2027-01-15", "2027-03-01")).toBe(3);
    expect(monthsUntil("2026-11-23", "2027-08-15")).toBe(10);
  });

  test("monthly amount needed is rounded up so the goal is met on time", () => {
    const p = goalProgress({
      target: 100000n,
      current: 25000n,
      targetDate: "2027-03-31",
      today: "2027-01-15",
    });
    expect(p).toEqual({
      percent: 25,
      remaining: 75000n,
      monthsLeft: 3,
      monthlyNeeded: 25000n,
      reached: false,
      overdue: false,
    });
    expect(
      goalProgress({ target: 100000n, current: 0n, targetDate: "2027-03-31", today: "2027-01-15" })
        .monthlyNeeded,
    ).toBe(33334n);
  });

  test("reached, overdue, no date and negative balances", () => {
    expect(
      goalProgress({
        target: 5000n,
        current: 7000n,
        targetDate: "2027-03-31",
        today: "2027-01-15",
      }),
    ).toMatchObject({
      percent: 100,
      remaining: 0n,
      monthlyNeeded: 0n,
      reached: true,
    });
    expect(
      goalProgress({
        target: 5000n,
        current: 1000n,
        targetDate: "2026-12-31",
        today: "2027-01-15",
      }),
    ).toMatchObject({
      overdue: true,
      monthsLeft: 1,
      monthlyNeeded: 4000n,
    });
    expect(
      goalProgress({ target: 5000n, current: 1000n, targetDate: null, today: "2027-01-15" }),
    ).toMatchObject({
      percent: 20,
      monthsLeft: null,
      monthlyNeeded: null,
    });
    expect(
      goalProgress({ target: 5000n, current: -300n, targetDate: null, today: "2027-01-15" }),
    ).toMatchObject({
      percent: 0,
      remaining: 5000n,
    });
  });
});

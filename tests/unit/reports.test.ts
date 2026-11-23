import { describe, expect, test } from "vitest";
import {
  balanceOn,
  budgetVsActual,
  cashFlowByMonth,
  dailySpending,
  foldSmall,
  heatLevel,
  monthsIn,
  periodContaining,
  runway,
  sankey,
  shiftPeriod,
  spendingByCategory,
  spendingByCurrency,
  topPayees,
  transferCost,
  trendDates,
  type ReportRow,
} from "@/lib/reports";

const row = (over: Partial<ReportRow> & Pick<ReportRow, "date" | "value">): ReportRow => ({
  kind: over.value > 0n && !over.kind ? "income" : "spending",
  categoryId: "groceries",
  categoryName: "Groceries",
  groupName: "Food",
  payee: "Safeway",
  currency: "USD",
  native: over.value,
  ...over,
});

// A small hand-computed fixture (all in USD cents).
const rows: ReportRow[] = [
  row({ date: "2027-01-05", value: -6000n }),
  row({
    date: "2027-01-05",
    value: -1500n,
    categoryId: "rides",
    categoryName: "Rideshare",
    groupName: "Transport",
    payee: "Uber",
  }),
  row({ date: "2027-01-20", value: -4000n, payee: "safeway" }),
  row({ date: "2027-01-22", value: 1000n, kind: "spending", payee: "Safeway" }), // refund
  row({
    date: "2027-01-08",
    value: 48000n,
    kind: "income",
    categoryId: "job",
    categoryName: "On-campus job",
    groupName: "Income",
    payee: "JHU",
  }),
  row({
    date: "2027-02-01",
    value: -95000n,
    categoryId: "rent",
    categoryName: "Rent",
    groupName: "Housing",
    payee: "Landlord",
  }),
  row({
    date: "2027-02-10",
    value: -850n,
    categoryId: null,
    categoryName: "Uncategorised",
    groupName: "Uncategorised",
    payee: null,
  }),
  row({
    date: "2027-02-12",
    value: 100000n,
    kind: "income",
    categoryId: "family",
    categoryName: "Family support",
    groupName: "Income",
    payee: "Dad",
  }),
  row({
    date: "2027-02-14",
    value: -2000n,
    categoryId: "snacks",
    categoryName: "Coffee & snacks",
    groupName: "Food",
    payee: "Chai",
    currency: "INR",
    native: -170000n,
  }),
];

describe("periods", () => {
  test.each([
    ["month", "2028-02-10", "2028-02-01", "2028-02-29", "February 2028"],
    ["semester", "2027-03-15", "2027-01-01", "2027-05-31", "Spring 2027"],
    ["semester", "2027-07-01", "2027-06-01", "2027-07-31", "Summer 2027"],
    ["semester", "2027-08-01", "2027-08-01", "2027-12-31", "Fall 2027"],
    ["academic", "2027-07-31", "2026-08-01", "2027-07-31", "Academic year 2026–27"],
    ["academic", "2027-08-01", "2027-08-01", "2028-07-31", "Academic year 2027–28"],
    ["india_fy", "2027-03-31", "2026-04-01", "2027-03-31", "FY 2026–27"],
    ["india_fy", "2027-04-01", "2027-04-01", "2028-03-31", "FY 2027–28"],
    ["us_year", "2027-06-15", "2027-01-01", "2027-12-31", "2027"],
  ] as const)("%s containing %s", (kind, date, from, to, label) => {
    expect(periodContaining(kind, date)).toEqual({ kind, from, to, label });
  });

  test("previous and next", () => {
    const spring = periodContaining("semester", "2027-03-01");
    expect(shiftPeriod(spring, 1).label).toBe("Summer 2027");
    expect(shiftPeriod(spring, -1).label).toBe("Fall 2026");
    expect(shiftPeriod(periodContaining("month", "2027-01-31"), 1).label).toBe("February 2027");
    expect(shiftPeriod(periodContaining("india_fy", "2027-01-01"), 1).label).toBe("FY 2027–28");
  });

  test("months in a range", () => {
    expect(monthsIn("2026-11-15", "2027-02-03")).toEqual([
      "2026-11-01",
      "2026-12-01",
      "2027-01-01",
      "2027-02-01",
    ]);
  });
});

describe("spending by category", () => {
  test("totals net of refunds, largest first, with shares that add up", () => {
    const out = spendingByCategory(rows);
    expect(out.map((c) => [c.name, c.amount, c.share])).toEqual([
      ["Rent", 95000n, 87.6],
      ["Groceries", 9000n, 8.3], // 60 + 40 − 10 refund
      ["Coffee & snacks", 2000n, 1.8],
      ["Rideshare", 1500n, 1.3],
      ["Uncategorised", 850n, 0.7],
    ]);
    expect(out.reduce((a, c) => a + c.amount, 0n)).toBe(108350n);
  });

  test("a category that is all refunds disappears instead of showing a negative slice", () => {
    expect(
      spendingByCategory([row({ date: "2027-01-01", value: 500n, kind: "spending" })]),
    ).toEqual([]);
  });

  test("small slices fold into Other", () => {
    const folded = foldSmall(spendingByCategory(rows), 2);
    expect(folded.map((c) => [c.name, c.amount])).toEqual([
      ["Rent", 95000n],
      ["Groceries", 9000n],
      ["Other (3)", 4350n],
    ]);
    expect(foldSmall(spendingByCategory(rows), 4)).toHaveLength(5); // folding one item is pointless
  });
});

describe("cash flow", () => {
  test("per month, including empty months", () => {
    expect(cashFlowByMonth(rows, "2026-12-01", "2027-02-28")).toEqual([
      { month: "2026-12-01", spending: 0n, income: 0n, net: 0n },
      { month: "2027-01-01", spending: 10500n, income: 48000n, net: 37500n },
      { month: "2027-02-01", spending: 97850n, income: 100000n, net: 2150n },
    ]);
  });
});

describe("top payees and daily heat map", () => {
  test("payees are merged case-insensitively and net of refunds", () => {
    expect(topPayees(rows, 3)).toEqual([
      { payee: "Landlord", amount: 95000n, count: 1 },
      { payee: "Safeway", amount: 9000n, count: 3 },
      { payee: "Chai", amount: 2000n, count: 1 },
    ]);
  });

  test("daily totals and shading levels", () => {
    const days = dailySpending(rows);
    expect(days.get("2027-01-05")).toBe(7500n);
    expect(days.get("2027-01-22")).toBe(-1000n);
    expect(days.has("2027-01-08")).toBe(false); // income only
    expect([0n, 1n, 2500n, 5000n, 7500n, 9999n, 10000n].map((v) => heatLevel(v, 10000n))).toEqual([
      0, 1, 2, 3, 4, 4, 4,
    ]);
    expect(heatLevel(-5n, 100n)).toBe(0);
    expect(heatLevel(5n, 0n)).toBe(0);
  });
});

describe("sankey", () => {
  const total = (data: ReturnType<typeof sankey>, into: boolean) =>
    data.links
      .filter((l) => (into ? l.target === "hub" : l.source === "hub"))
      .reduce((a, l) => a + l.value, 0n);

  test("income flows in, spending groups flow out, and a surplus is shown as Saved", () => {
    const data = sankey(rows);
    expect(data.links).toEqual([
      { source: "in:Family support", target: "hub", value: 100000n },
      { source: "in:On-campus job", target: "hub", value: 48000n },
      { source: "hub", target: "out:Housing", value: 95000n },
      { source: "hub", target: "out:Food", value: 11000n },
      { source: "hub", target: "out:Transport", value: 1500n },
      { source: "hub", target: "out:Uncategorised", value: 850n },
      { source: "hub", target: "out:Saved", value: 39650n },
    ]);
    expect(total(data, true)).toBe(total(data, false));
  });

  test("spending more than income draws From savings", () => {
    const data = sankey(rows.filter((r) => r.payee !== "Dad"));
    expect(data.links.find((l) => l.source === "in:From savings")?.value).toBe(108350n - 48000n);
    expect(total(data, true)).toBe(total(data, false));
  });

  test("no data → empty diagram", () => {
    expect(sankey([])).toEqual({ nodes: [], links: [] });
  });
});

describe("budget vs actual", () => {
  test("joins budgets and spending; unbudgeted spending and unspent budgets both appear", () => {
    const out = budgetVsActual(rows, [
      { categoryId: "groceries", name: "Groceries", group: "Food", amount: 20000n },
      { categoryId: "groceries", name: "Groceries", group: "Food", amount: 20000n }, // two months
      { categoryId: "fun", name: "Entertainment", group: "Personal", amount: 5000n },
    ]);
    expect(out.map((l) => [l.name, l.budget, l.actual, l.difference])).toEqual([
      ["Rent", 0n, 95000n, -95000n],
      ["Groceries", 40000n, 9000n, 31000n],
      ["Coffee & snacks", 0n, 2000n, -2000n],
      ["Rideshare", 0n, 1500n, -1500n],
      ["Entertainment", 5000n, 0n, 5000n],
    ]);
  });
});

describe("runway", () => {
  const monthly = [
    { month: "2026-10-01", spending: 0n },
    { month: "2026-11-01", spending: 120000n },
    { month: "2026-12-01", spending: 150000n },
    { month: "2027-01-01", spending: 180000n },
    { month: "2027-02-01", spending: 20000n }, // current, partial month: ignored
  ];

  test("average of the last three complete months; funds ÷ burn", () => {
    const r = runway({ funds: 1800000n, monthly, today: "2027-02-10", graduation: "2028-05-20" });
    expect(r).toEqual({
      monthlyBurn: 150000n,
      monthsConsidered: 3,
      monthsLeft: 12,
      runsOut: "2028-02-01",
      monthsVsGraduation: -3,
    });
  });

  test("a cushion beyond graduation is positive", () => {
    expect(
      runway({ funds: 6000000n, monthly, today: "2027-02-10", graduation: "2028-05-20" })
        .monthsVsGraduation,
    ).toBe(25);
  });

  test("months before the first spending don't dilute the average", () => {
    const r = runway({ funds: 300000n, monthly: monthly.slice(0, 3), today: "2027-01-15" });
    expect(r).toMatchObject({
      monthlyBurn: 135000n,
      monthsConsidered: 2,
      monthsLeft: 2,
      runsOut: "2027-03-01",
      monthsVsGraduation: null,
    });
  });

  test("no complete month of history, or no spending → no forecast rather than a guess", () => {
    expect(
      runway({
        funds: 1000n,
        monthly: [{ month: "2027-02-01", spending: 500n }],
        today: "2027-02-10",
      }).monthsLeft,
    ).toBeNull();
    expect(runway({ funds: 1000n, monthly: [], today: "2027-02-10" }).runsOut).toBeNull();
    expect(
      runway({
        funds: 1000n,
        monthly: [{ month: "2027-01-01", spending: 0n }],
        today: "2027-02-10",
      }).monthsLeft,
    ).toBeNull();
  });

  test("no funds left → runs out now", () => {
    expect(runway({ funds: -500n, monthly, today: "2027-02-10" })).toMatchObject({
      monthsLeft: 0,
      runsOut: "2027-02-01",
    });
  });
});

describe("currencies and remittance cost", () => {
  test("spending split by the currency it happened in", () => {
    expect(spendingByCurrency(rows)).toEqual([
      { currency: "USD", native: 106350n, converted: 106350n, share: 98.1 },
      { currency: "INR", native: 170000n, converted: 2000n, share: 1.8 },
    ]);
  });

  test("transfer cost vs mid-market: fees and spread together", () => {
    const transfer = {
      date: "2027-01-10",
      fromCurrency: "INR",
      toCurrency: "USD",
      sent: 85000000n,
      received: 980000n,
    };
    // ₹8,50,000 at a mid-market 85 INR/USD would be $10,000; $9,800 arrived.
    expect(transferCost(transfer, 1000000n)).toMatchObject({ cost: 20000n, costPercent: 2 });
    expect(transferCost({ ...transfer, received: 1001000n }, 1000000n)).toMatchObject({
      cost: -1000n,
      costPercent: -0.1,
    });
    expect(transferCost(transfer, null)).toMatchObject({
      atMidMarket: null,
      cost: null,
      costPercent: null,
    });
  });
});

describe("net worth trend helpers", () => {
  test("month-end points, finishing on the end date", () => {
    expect(trendDates("2026-11-10", "2027-02-10")).toEqual([
      "2026-11-30",
      "2026-12-31",
      "2027-01-31",
      "2027-02-10",
    ]);
    expect(trendDates("2027-02-01", "2027-02-28")).toEqual(["2027-02-28"]);
  });

  test("balance on a date includes that day's movements and nothing later", () => {
    const movements = [
      { date: "2027-01-05", amount: -500n },
      { date: "2027-01-31", amount: 2000n },
      { date: "2027-02-01", amount: -100n },
    ];
    expect(balanceOn(10000n, movements, "2027-01-04")).toBe(10000n);
    expect(balanceOn(10000n, movements, "2027-01-31")).toBe(11500n);
    expect(balanceOn(10000n, movements, "2027-12-31")).toBe(11400n);
  });
});

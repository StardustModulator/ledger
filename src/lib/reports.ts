import {
  addDays,
  addMonths,
  diffDays,
  endOfMonth,
  formatDate,
  startOfMonth,
  type ISODate,
} from "./dates";

// ── Periods ─────────────────────────────────────────────────────────────────

export const PERIOD_KINDS = ["month", "semester", "academic", "india_fy", "us_year"] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number];
export type Period = { kind: PeriodKind; from: ISODate; to: ISODate; label: string };

export const PERIOD_LABELS: Record<PeriodKind, string> = {
  month: "Month",
  semester: "Semester",
  academic: "Academic year",
  india_fy: "Indian FY (Apr–Mar)",
  us_year: "US tax year",
};

const y = (date: ISODate) => Number(date.slice(0, 4));
const m = (date: ISODate) => Number(date.slice(5, 7));

/**
 * The period of a given kind that contains `date`.
 *  - semester: Spring = Jan–May, Summer = Jun–Jul, Fall = Aug–Dec
 *  - academic year: 1 Aug – 31 Jul
 *  - Indian financial year: 1 Apr – 31 Mar
 *  - US tax year: the calendar year
 */
export function periodContaining(kind: PeriodKind, date: ISODate): Period {
  const year = y(date);
  const month = m(date);
  if (kind === "month") {
    const from = startOfMonth(date);
    return { kind, from, to: endOfMonth(from), label: formatDate(from, "month") };
  }
  if (kind === "semester") {
    if (month <= 5)
      return { kind, from: `${year}-01-01`, to: `${year}-05-31`, label: `Spring ${year}` };
    if (month <= 7)
      return { kind, from: `${year}-06-01`, to: `${year}-07-31`, label: `Summer ${year}` };
    return { kind, from: `${year}-08-01`, to: `${year}-12-31`, label: `Fall ${year}` };
  }
  if (kind === "academic") {
    const start = month >= 8 ? year : year - 1;
    return {
      kind,
      from: `${start}-08-01`,
      to: `${start + 1}-07-31`,
      label: `Academic year ${start}–${String(start + 1).slice(2)}`,
    };
  }
  if (kind === "india_fy") {
    const start = month >= 4 ? year : year - 1;
    return {
      kind,
      from: `${start}-04-01`,
      to: `${start + 1}-03-31`,
      label: `FY ${start}–${String(start + 1).slice(2)}`,
    };
  }
  return { kind, from: `${year}-01-01`, to: `${year}-12-31`, label: `${year}` };
}

/** The period just before (−1) or after (+1) this one. */
export function shiftPeriod(period: Period, direction: -1 | 1): Period {
  return periodContaining(
    period.kind,
    direction === 1 ? addDays(period.to, 1) : addDays(period.from, -1),
  );
}

/** Month starts covered by [from, to]. */
export function monthsIn(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = startOfMonth(from); d <= to; d = addMonths(d, 1)) out.push(d);
  return out;
}

// ── Aggregations ────────────────────────────────────────────────────────────

/** One categorised slice of a transaction, already valued in the report currency. */
export type ReportRow = {
  date: ISODate;
  /** Signed, in the report currency. */
  value: bigint;
  kind: "spending" | "income";
  categoryId: string | null;
  categoryName: string;
  groupName: string;
  payee: string | null;
  /** The currency the money actually moved in, and the signed native amount. */
  currency: string;
  native: bigint;
};

const add = <K>(map: Map<K, bigint>, key: K, value: bigint) =>
  map.set(key, (map.get(key) ?? 0n) + value);
const desc = (a: bigint, b: bigint) => (a > b ? -1 : a < b ? 1 : 0);

export type CategoryTotal = {
  categoryId: string | null;
  name: string;
  group: string;
  amount: bigint;
  share: number;
};

/** Spending per category (refunds netted off), largest first; categories that net to ≤ 0 are dropped. */
export function spendingByCategory(rows: ReportRow[]): CategoryTotal[] {
  const totals = new Map<
    string,
    { categoryId: string | null; name: string; group: string; amount: bigint }
  >();
  for (const r of rows) {
    if (r.kind !== "spending") continue;
    const key = r.categoryId ?? "";
    const entry = totals.get(key) ?? {
      categoryId: r.categoryId,
      name: r.categoryName,
      group: r.groupName,
      amount: 0n,
    };
    entry.amount -= r.value;
    totals.set(key, entry);
  }
  const list = [...totals.values()]
    .filter((c) => c.amount > 0n)
    .sort((a, b) => desc(a.amount, b.amount));
  const total = list.reduce((acc, c) => acc + c.amount, 0n);
  return list.map((c) => ({
    ...c,
    share: total === 0n ? 0 : Number((c.amount * 1000n) / total) / 10,
  }));
}

/** Keeps the largest `keep` slices and folds the rest into "Other" (a chart never gets a 9th colour). */
export function foldSmall<T extends { name: string; amount: bigint; share: number }>(
  items: T[],
  keep: number,
): { name: string; amount: bigint; share: number }[] {
  if (items.length <= keep + 1) return items;
  const rest = items.slice(keep);
  return [
    ...items.slice(0, keep),
    {
      name: `Other (${rest.length})`,
      amount: rest.reduce((a, c) => a + c.amount, 0n),
      share: Math.round(rest.reduce((a, c) => a + c.share, 0) * 10) / 10,
    },
  ];
}

export type MonthFlow = { month: ISODate; spending: bigint; income: bigint; net: bigint };

/** Income, spending and net for every month of the range (months with nothing are zeros). */
export function cashFlowByMonth(rows: ReportRow[], from: ISODate, to: ISODate): MonthFlow[] {
  const spending = new Map<ISODate, bigint>();
  const income = new Map<ISODate, bigint>();
  for (const r of rows) {
    if (r.kind === "income") add(income, startOfMonth(r.date), r.value);
    else add(spending, startOfMonth(r.date), -r.value);
  }
  return monthsIn(from, to).map((month) => {
    const s = spending.get(month) ?? 0n;
    const i = income.get(month) ?? 0n;
    return { month, spending: s, income: i, net: i - s };
  });
}

export function topPayees(
  rows: ReportRow[],
  limit = 10,
): { payee: string; amount: bigint; count: number }[] {
  const totals = new Map<string, { payee: string; amount: bigint; count: number }>();
  for (const r of rows) {
    if (r.kind !== "spending" || !r.payee) continue;
    const key = r.payee.toLowerCase();
    const entry = totals.get(key) ?? { payee: r.payee, amount: 0n, count: 0 };
    entry.amount -= r.value;
    entry.count += 1;
    totals.set(key, entry);
  }
  return [...totals.values()]
    .filter((p) => p.amount > 0n)
    .sort((a, b) => desc(a.amount, b.amount))
    .slice(0, limit);
}

/** Spending per calendar day, for the heat-map calendar. */
export function dailySpending(rows: ReportRow[]): Map<ISODate, bigint> {
  const days = new Map<ISODate, bigint>();
  for (const r of rows) if (r.kind === "spending") add(days, r.date, -r.value);
  return days;
}

/** 0 (nothing) to 4 (heaviest) for heat-map shading, relative to the busiest day. */
export function heatLevel(amount: bigint, max: bigint): 0 | 1 | 2 | 3 | 4 {
  if (amount <= 0n || max <= 0n) return 0;
  const quarter = (amount * 4n) / max;
  return (quarter >= 4n ? 4 : Number(quarter) + 1) as 1 | 2 | 3 | 4;
}

export type SankeyData = {
  nodes: { id: string; name: string; side: "source" | "hub" | "target" }[];
  links: { source: string; target: string; value: bigint }[];
};

/**
 * Where the money came from and where it went: income categories → one hub → spending groups.
 * The two sides always balance: a surplus leaves the hub as "Saved", a shortfall enters it as
 * "From savings".
 */
export function sankey(rows: ReportRow[]): SankeyData {
  const income = new Map<string, bigint>();
  const spending = new Map<string, bigint>();
  for (const r of rows) {
    if (r.kind === "income") add(income, r.categoryName, r.value);
    else add(spending, r.groupName, -r.value);
  }
  const sources = [...income].filter(([, v]) => v > 0n).sort((a, b) => desc(a[1], b[1]));
  const targets = [...spending].filter(([, v]) => v > 0n).sort((a, b) => desc(a[1], b[1]));
  const totalIn = sources.reduce((a, [, v]) => a + v, 0n);
  const totalOut = targets.reduce((a, [, v]) => a + v, 0n);
  if (totalIn === 0n && totalOut === 0n) return { nodes: [], links: [] };
  if (totalIn > totalOut) targets.push(["Saved", totalIn - totalOut]);
  if (totalOut > totalIn) sources.push(["From savings", totalOut - totalIn]);
  return {
    nodes: [
      ...sources.map(([name]) => ({ id: `in:${name}`, name, side: "source" as const })),
      { id: "hub", name: "Money in", side: "hub" as const },
      ...targets.map(([name]) => ({ id: `out:${name}`, name, side: "target" as const })),
    ],
    links: [
      ...sources.map(([name, value]) => ({ source: `in:${name}`, target: "hub", value })),
      ...targets.map(([name, value]) => ({ source: "hub", target: `out:${name}`, value })),
    ],
  };
}

export type BudgetLine = {
  categoryId: string;
  name: string;
  group: string;
  budget: bigint;
  actual: bigint;
  difference: bigint;
};

/** Budget vs actual per category over the period; `difference` > 0 means under budget. */
export function budgetVsActual(
  rows: ReportRow[],
  budgets: { categoryId: string; name: string; group: string; amount: bigint }[],
): BudgetLine[] {
  const lines = new Map<string, BudgetLine>();
  for (const b of budgets) {
    const line = lines.get(b.categoryId) ?? {
      categoryId: b.categoryId,
      name: b.name,
      group: b.group,
      budget: 0n,
      actual: 0n,
      difference: 0n,
    };
    line.budget += b.amount;
    lines.set(b.categoryId, line);
  }
  for (const c of spendingByCategory(rows)) {
    if (!c.categoryId) continue;
    const line = lines.get(c.categoryId) ?? {
      categoryId: c.categoryId,
      name: c.name,
      group: c.group,
      budget: 0n,
      actual: 0n,
      difference: 0n,
    };
    line.actual += c.amount;
    lines.set(c.categoryId, line);
  }
  return [...lines.values()]
    .map((l) => ({ ...l, difference: l.budget - l.actual }))
    .filter((l) => l.budget !== 0n || l.actual !== 0n)
    .sort((a, b) => desc(a.actual, b.actual));
}

// ── Runway ──────────────────────────────────────────────────────────────────

export type Runway = {
  /** Average spending per month over the months considered. */
  monthlyBurn: bigint;
  monthsConsidered: number;
  /** Whole months the funds last at that rate; null when nothing is being spent. */
  monthsLeft: number | null;
  /** The month the money runs out. */
  runsOut: ISODate | null;
  /** Compared with the graduation date: positive = months of cushion, negative = months short. */
  monthsVsGraduation: number | null;
};

/**
 * Burn rate from complete months only (the current, partial month would understate it),
 * using up to the last `window` complete months that have any spending history before them.
 */
export function runway(args: {
  funds: bigint;
  /** Spending per month, any order; may include the current month. */
  monthly: { month: ISODate; spending: bigint }[];
  today: ISODate;
  graduation?: ISODate | null;
  window?: number;
}): Runway {
  const current = startOfMonth(args.today);
  const complete = args.monthly
    .filter((x) => x.month < current)
    .sort((a, b) => (a.month < b.month ? -1 : 1));
  const firstActive = complete.findIndex((x) => x.spending > 0n);
  const usable = firstActive === -1 ? [] : complete.slice(firstActive).slice(-(args.window ?? 3));
  if (usable.length === 0) {
    return {
      monthlyBurn: 0n,
      monthsConsidered: 0,
      monthsLeft: null,
      runsOut: null,
      monthsVsGraduation: null,
    };
  }
  const monthlyBurn = usable.reduce((a, x) => a + x.spending, 0n) / BigInt(usable.length);
  if (monthlyBurn <= 0n) {
    return {
      monthlyBurn: 0n,
      monthsConsidered: usable.length,
      monthsLeft: null,
      runsOut: null,
      monthsVsGraduation: null,
    };
  }
  const monthsLeft = args.funds <= 0n ? 0 : Number(args.funds / monthlyBurn);
  const runsOut = addMonths(current, monthsLeft);
  let monthsVsGraduation: number | null = null;
  if (args.graduation) {
    const g = startOfMonth(args.graduation);
    monthsVsGraduation = (y(runsOut) - y(g)) * 12 + (m(runsOut) - m(g));
  }
  return { monthlyBurn, monthsConsidered: usable.length, monthsLeft, runsOut, monthsVsGraduation };
}

// ── Currencies & remittance cost ────────────────────────────────────────────

export type CurrencySpend = { currency: string; native: bigint; converted: bigint; share: number };

/** How much was spent in each currency: the native total and its value in the report currency. */
export function spendingByCurrency(rows: ReportRow[]): CurrencySpend[] {
  const native = new Map<string, bigint>();
  const converted = new Map<string, bigint>();
  for (const r of rows) {
    if (r.kind !== "spending") continue;
    add(native, r.currency, -r.native);
    add(converted, r.currency, -r.value);
  }
  const total = [...converted.values()].reduce((a, v) => a + (v > 0n ? v : 0n), 0n);
  return [...native.keys()]
    .map((currency) => {
      const value = converted.get(currency) ?? 0n;
      return {
        currency,
        native: native.get(currency) ?? 0n,
        converted: value,
        share: total === 0n || value <= 0n ? 0 : Number((value * 1000n) / total) / 10,
      };
    })
    .sort((a, b) => desc(a.converted, b.converted));
}

export type TransferCost = {
  date: ISODate;
  fromCurrency: string;
  toCurrency: string;
  sent: bigint;
  received: bigint;
  /** What `sent` would have bought at the mid-market rate, in the receiving currency. */
  atMidMarket: bigint | null;
  /** Shortfall vs mid-market in the receiving currency (fees + spread). Negative = better than mid. */
  cost: bigint | null;
  /** The same as a percentage of the mid-market value, one decimal. */
  costPercent: number | null;
};

/** All-in cost of a cross-currency transfer against the day's reference rate. */
export function transferCost(
  t: { date: ISODate; fromCurrency: string; toCurrency: string; sent: bigint; received: bigint },
  atMidMarket: bigint | null,
): TransferCost {
  if (atMidMarket === null || atMidMarket <= 0n)
    return { ...t, atMidMarket: null, cost: null, costPercent: null };
  const cost = atMidMarket - t.received;
  return { ...t, atMidMarket, cost, costPercent: Number((cost * 1000n) / atMidMarket) / 10 };
}

// ── Net worth trend ─────────────────────────────────────────────────────────

/** Month-end dates from `from` to `to`; the last point is `to` itself (usually today). */
export function trendDates(from: ISODate, to: ISODate): ISODate[] {
  const dates = monthsIn(from, to)
    .map((month) => endOfMonth(month))
    .filter((d) => d < to);
  return [...dates, to];
}

/** Balance of an account on a date: opening balance + every movement up to and including it. */
export function balanceOn(
  opening: bigint,
  movements: { date: ISODate; amount: bigint }[],
  date: ISODate,
): bigint {
  let total = opening;
  for (const mv of movements) if (mv.date <= date) total += mv.amount;
  return total;
}

export const daysInPeriod = (p: Pick<Period, "from" | "to">) => diffDays(p.from, p.to) + 1;

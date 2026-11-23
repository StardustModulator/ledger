import { addDays, addMonths, endOfMonth, isISODate, startOfMonth, type ISODate } from "./dates";

export type AmountOp = ">" | ">=" | "<" | "<=" | "=";

export type TxFilter = {
  /** Free-text words: each must appear in payee, notes, category, tag or memo. */
  text: string[];
  /** Compared against the absolute amount, in major units as typed ("500", "12.99"). */
  amounts: { op: AmountOp; value: string }[];
  categories: string[];
  tags: string[];
  accounts: string[];
  /** Exact account id (used by the account register page, not the search box). */
  accountId?: string;
  payees: string[];
  currency?: string;
  status?: "pending" | "cleared" | "reconciled";
  from?: ISODate;
  to?: ISODate;
  is: ("transfer" | "uncategorized" | "split" | "income" | "expense")[];
};

export const emptyFilter = (): TxFilter => ({
  text: [],
  amounts: [],
  categories: [],
  tags: [],
  accounts: [],
  payees: [],
  is: [],
});

const IS_VALUES = {
  transfer: "transfer",
  transfers: "transfer",
  uncategorized: "uncategorized",
  uncategorised: "uncategorized",
  split: "split",
  income: "income",
  expense: "expense",
  spending: "expense",
} as const;

/** Splits on spaces but keeps "quoted phrases" (also after a key, e.g. payee:"whole foods"). */
function tokenize(query: string): string[] {
  const tokens: string[] = [];
  const re = /(\w+:)?"([^"]*)"|\S+/g;
  for (const m of query.matchAll(re)) {
    tokens.push(m[2] !== undefined ? `${m[1] ?? ""}${m[2]}` : m[0]);
  }
  return tokens;
}

function dateRange(value: string, today: ISODate): { from: ISODate; to: ISODate } | null {
  const v = value.toLowerCase();
  if (v === "today") return { from: today, to: today };
  if (v === "yesterday") return { from: addDays(today, -1), to: addDays(today, -1) };
  if (v === "week") return { from: addDays(today, -6), to: today };
  if (v === "month") return { from: startOfMonth(today), to: endOfMonth(today) };
  if (v === "lastmonth") {
    const d = addMonths(startOfMonth(today), -1);
    return { from: d, to: endOfMonth(d) };
  }
  if (v === "year") return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  if (/^\d{4}$/.test(v)) return { from: `${v}-01-01`, to: `${v}-12-31` };
  if (/^\d{4}-\d{2}$/.test(v) && isISODate(`${v}-01`))
    return { from: `${v}-01`, to: endOfMonth(`${v}-01`) };
  if (isISODate(v)) return { from: v, to: v };
  return null;
}

/**
 * Parses the search box. Examples:
 *   `chai >20`  `=12.99`  `category:groceries tag:trip`  `account:hdfc from:2026-11-01 to:2026-11-30`
 *   `date:2026-11`  `date:lastmonth`  `is:uncategorized`  `currency:inr`  `status:pending`  `payee:"whole foods"`
 * Anything that isn't understood is treated as plain search text, so the box never errors.
 */
export function parseFilter(query: string, today: ISODate): TxFilter {
  const f = emptyFilter();
  for (const token of tokenize(query)) {
    const amount = /^(>=|<=|>|<|=)\s*[$₹]?(\d[\d,]*(?:\.\d+)?)$/.exec(token);
    if (amount) {
      f.amounts.push({ op: amount[1] as AmountOp, value: amount[2].replace(/,/g, "") });
      continue;
    }
    const kv = /^(\w+):(.+)$/.exec(token);
    if (kv) {
      const key = kv[1].toLowerCase();
      const value = kv[2].trim();
      const lower = value.toLowerCase();
      if (key === "category" || key === "cat") f.categories.push(lower);
      else if (key === "tag") f.tags.push(lower.replace(/^#/, ""));
      else if (key === "account" || key === "acct") f.accounts.push(lower);
      else if (key === "payee") f.payees.push(lower);
      else if (key === "currency" && /^[a-z]{3}$/.test(lower)) f.currency = lower.toUpperCase();
      else if (key === "status" && ["pending", "cleared", "reconciled"].includes(lower)) {
        f.status = lower as TxFilter["status"];
      } else if (key === "is" && lower in IS_VALUES) {
        f.is.push(IS_VALUES[lower as keyof typeof IS_VALUES]);
      } else if (key === "from" && isISODate(value)) f.from = value;
      else if (key === "to" && isISODate(value)) f.to = value;
      else if (key === "date" && dateRange(value, today)) {
        const range = dateRange(value, today)!;
        f.from = range.from;
        f.to = range.to;
      } else f.text.push(token.toLowerCase());
      continue;
    }
    if (token.startsWith("#") && token.length > 1) f.tags.push(token.slice(1).toLowerCase());
    else f.text.push(token.toLowerCase());
  }
  return f;
}

export const isEmptyFilter = (f: TxFilter): boolean =>
  f.text.length + f.amounts.length + f.categories.length + f.tags.length === 0 &&
  f.accounts.length + f.payees.length + f.is.length === 0 &&
  !f.accountId &&
  !f.currency &&
  !f.status &&
  !f.from &&
  !f.to;

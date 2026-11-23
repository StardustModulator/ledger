import { addDays, diffDays, type ISODate } from "./dates";

export type HistoryItem = {
  payee: string;
  date: ISODate;
  /** Signed minor units. */
  amount: bigint;
  accountId: string;
  categoryId: string | null;
};

export type RecurringSuggestion = {
  payee: string;
  accountId: string;
  categoryId: string | null;
  amount: bigint;
  isEstimate: boolean;
  rrule: string;
  nextDate: ISODate;
  occurrences: number;
};

const PERIODS = [
  { min: 6, max: 8, days: 7, rrule: () => "FREQ=WEEKLY" },
  { min: 13, max: 15, days: 14, rrule: () => "FREQ=WEEKLY;INTERVAL=2" },
  {
    min: 27,
    max: 33,
    days: 30,
    rrule: (last: ISODate) => `FREQ=MONTHLY;BYMONTHDAY=${Number(last.slice(8))}`,
  },
  {
    min: 85,
    max: 95,
    days: 91,
    rrule: (last: ISODate) => `FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=${Number(last.slice(8))}`,
  },
  { min: 358, max: 372, days: 365, rrule: () => "FREQ=YEARLY" },
];

const abs = (n: bigint) => (n < 0n ? -n : n);

/**
 * Finds payments that look recurring: the same payee from the same account at least three times,
 * at a steady weekly / fortnightly / monthly / quarterly / yearly rhythm, with similar amounts
 * (within 25%), and still current (the next one isn't long overdue).
 */
export function detectRecurring(history: HistoryItem[], today: ISODate): RecurringSuggestion[] {
  const groups = new Map<string, HistoryItem[]>();
  for (const item of history) {
    if (!item.payee) continue;
    const key = `${item.payee.toLowerCase()}|${item.accountId}|${item.amount < 0n ? "-" : "+"}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  const out: RecurringSuggestion[] = [];
  for (const items of groups.values()) {
    if (items.length < 3) continue;
    const sorted = [...items].sort((a, b) => (a.date < b.date ? -1 : 1));
    const gaps = sorted.slice(1).map((item, i) => diffDays(sorted[i].date, item.date));
    const period = PERIODS.find((p) => gaps.every((g) => g >= p.min && g <= p.max));
    if (!period) continue;

    const amounts = sorted.map((i) => abs(i.amount)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const median = amounts[Math.floor(amounts.length / 2)];
    const spread = amounts[amounts.length - 1] - amounts[0];
    if (median === 0n || spread * 4n > median) continue;

    const last = sorted[sorted.length - 1];
    const nextDate = addDays(last.date, period.days);
    if (diffDays(nextDate, today) > period.days / 2) continue; // stopped a while ago

    out.push({
      payee: last.payee,
      accountId: last.accountId,
      categoryId: last.categoryId,
      amount: last.amount < 0n ? -median : median,
      isEstimate: spread > 0n,
      rrule: period.rrule(last.date),
      nextDate: nextDate < today ? today : nextDate,
      occurrences: sorted.length,
    });
  }
  return out.sort((a, b) => (abs(a.amount) > abs(b.amount) ? -1 : 1));
}

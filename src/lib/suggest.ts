export type UsageRow = {
  payee: string;
  categoryId: string | null;
  accountId: string;
  hour: number;
};
export type Suggestion = { payee: string; categoryId: string | null; accountId: string };

/** Circular distance between two hours of the day (23 and 1 are 2 apart). */
const hourGap = (a: number, b: number) => Math.min(Math.abs(a - b), 24 - Math.abs(a - b));

/**
 * Ranks payees for the quick-add chips: how often they are used, with a strong boost for
 * entries usually made around this time of day (chai in the morning, dinner at night).
 * The category and account are the ones used most recently for that payee (rows are newest first).
 */
export function rankSuggestions(rows: UsageRow[], hourNow: number, limit = 8): Suggestion[] {
  const scores = new Map<string, { score: number; latest: UsageRow }>();
  for (const row of rows) {
    const key = row.payee.toLowerCase();
    const gap = hourGap(row.hour, hourNow);
    const weight = 1 + (gap <= 1 ? 3 : gap <= 3 ? 1 : 0);
    const entry = scores.get(key);
    if (entry) entry.score += weight;
    else scores.set(key, { score: weight, latest: row });
  }
  return [...scores.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ latest }) => ({
      payee: latest.payee,
      categoryId: latest.categoryId,
      accountId: latest.accountId,
    }));
}

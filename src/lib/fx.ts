import type { ISODate } from "./dates";
import { convert, divRoundHalfEven, parseRate, RATE_SCALE, rateToString } from "./money";

export type RateRow = { date: ISODate; base: string; quote: string; rate: string };

const SCALE = 10n ** BigInt(RATE_SCALE);

/**
 * In-memory book of daily rates with the lookup rule used everywhere:
 * the rate on the date itself, otherwise the nearest EARLIER date (weekends and holidays use the
 * previous business day), otherwise — only if nothing earlier exists — the nearest later one.
 * Pairs that aren't stored directly are derived by inverting or by crossing through a pivot.
 */
export class RateBook {
  private readonly series = new Map<string, { date: ISODate; rate: string }[]>();

  constructor(rows: RateRow[]) {
    for (const row of rows) {
      const key = `${row.base}>${row.quote}`;
      const list = this.series.get(key) ?? [];
      list.push({ date: row.date, rate: row.rate });
      this.series.set(key, list);
    }
    for (const list of this.series.values()) list.sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  private direct(from: string, to: string, date: ISODate): { rate: string; date: ISODate } | null {
    const list = this.series.get(`${from}>${to}`);
    if (!list || list.length === 0) return null;
    // Binary search for the last entry with entry.date <= date.
    let lo = 0;
    let hi = list.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].date <= date) {
        found = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return found >= 0 ? list[found] : list[0];
  }

  private oneHop(from: string, to: string, date: ISODate): { rate: bigint; date: ISODate } | null {
    const forward = this.direct(from, to, date);
    if (forward) return { rate: parseRate(forward.rate), date: forward.date };
    const backward = this.direct(to, from, date);
    if (backward && parseRate(backward.rate) > 0n) {
      return {
        rate: divRoundHalfEven(SCALE * SCALE, parseRate(backward.rate)),
        date: backward.date,
      };
    }
    return null;
  }

  /** Units of `to` per 1 `from` on `date`, with the date the rate actually comes from. */
  lookup(from: string, to: string, date: ISODate): { rate: string; date: ISODate } | null {
    if (from === to) return { rate: rateToString(SCALE), date };
    const hop = this.oneHop(from, to, date);
    if (hop) return { rate: rateToString(hop.rate), date: hop.date };
    for (const pivot of ["USD", "EUR"]) {
      if (pivot === from || pivot === to) continue;
      const a = this.oneHop(from, pivot, date);
      const b = this.oneHop(pivot, to, date);
      if (a && b) {
        return {
          rate: rateToString(divRoundHalfEven(a.rate * b.rate, SCALE)),
          date: a.date < b.date ? a.date : b.date,
        };
      }
    }
    return null;
  }

  rate(from: string, to: string, date: ISODate): string | null {
    return this.lookup(from, to, date)?.rate ?? null;
  }

  /**
   * Converts minor units on a date. A manual rate stored on the transaction (`override`,
   * units of `to` per 1 `from`) wins over the daily rate. Returns null when no rate is known.
   */
  convert(
    minor: bigint,
    from: string,
    to: string,
    date: ISODate,
    override?: string | null,
  ): bigint | null {
    if (from === to) return minor;
    const rate = override ?? this.rate(from, to, date);
    return rate === null ? null : convert(minor, from, to, rate);
  }
}

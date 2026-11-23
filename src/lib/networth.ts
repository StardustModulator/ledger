import type { ISODate } from "./dates";
import type { RateBook } from "./fx";

export type Holding = { currency: string; country: string; balance: bigint };

export type NetWorth = {
  currency: string;
  assets: bigint;
  /** Positive number: what is owed. */
  liabilities: bigint;
  net: bigint;
  /** Native totals per currency (not converted). */
  byCurrency: {
    currency: string;
    assets: bigint;
    liabilities: bigint;
    net: bigint;
    converted: bigint | null;
  }[];
  /** Converted totals per country. */
  byCountry: { country: string; net: bigint }[];
  /** Holdings left out because no exchange rate is known. */
  missingRates: number;
};

/**
 * Net worth = everything owned − everything owed, valued in `currency` at the rate of `date`.
 * A positive balance is an asset and a negative one a liability, whatever the account type
 * (an overpaid credit card is briefly an asset).
 */
export function netWorth(
  holdings: Holding[],
  book: RateBook,
  currency: string,
  date: ISODate,
): NetWorth {
  let assets = 0n;
  let liabilities = 0n;
  let missingRates = 0;
  const native = new Map<string, { assets: bigint; liabilities: bigint }>();
  const countries = new Map<string, bigint>();

  for (const h of holdings) {
    const n = native.get(h.currency) ?? { assets: 0n, liabilities: 0n };
    if (h.balance >= 0n) n.assets += h.balance;
    else n.liabilities -= h.balance;
    native.set(h.currency, n);

    const value = book.convert(h.balance, h.currency, currency, date);
    if (value === null) {
      if (h.balance !== 0n) missingRates++;
      continue;
    }
    if (value >= 0n) assets += value;
    else liabilities -= value;
    countries.set(h.country, (countries.get(h.country) ?? 0n) + value);
  }

  return {
    currency,
    assets,
    liabilities,
    net: assets - liabilities,
    byCurrency: [...native].map(([cur, n]) => ({
      currency: cur,
      ...n,
      net: n.assets - n.liabilities,
      converted: book.convert(n.assets - n.liabilities, cur, currency, date),
    })),
    byCountry: [...countries].map(([country, net]) => ({ country, net })),
    missingRates,
  };
}

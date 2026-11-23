import { invertRate, parseRate } from "./money";

/**
 * People quote "1 USD = 85 INR", never "1 INR = 0.0118 USD". For weak-unit currencies the
 * manual-rate field is therefore shown the other way round and inverted when stored.
 */
const WEAK_UNITS = new Set(["INR", "JPY"]);

export function rateEntry(accountCurrency: string, baseCurrency: string) {
  const inverted = WEAK_UNITS.has(accountCurrency) && !WEAK_UNITS.has(baseCurrency);
  return {
    inverted,
    /** e.g. "1 USD =" */
    left: `1 ${inverted ? baseCurrency : accountCurrency} =`,
    /** e.g. "INR" */
    right: inverted ? accountCurrency : baseCurrency,
  };
}

/** Typed value → stored rate (account currency → base currency). Null if it isn't a positive number. */
export function storedRate(
  typed: string,
  accountCurrency: string,
  baseCurrency: string,
): string | null {
  try {
    if (parseRate(typed.trim()) <= 0n) return null;
    const { inverted } = rateEntry(accountCurrency, baseCurrency);
    return inverted ? invertRate(typed.trim()) : typed.trim();
  } catch {
    return null;
  }
}

/** Stored rate → what to show in the field. */
export function shownRate(stored: string, accountCurrency: string, baseCurrency: string): string {
  const { inverted } = rateEntry(accountCurrency, baseCurrency);
  const value = Number(inverted ? invertRate(stored) : stored);
  return String(Number(value.toFixed(inverted ? 4 : 6)));
}

/**
 * Money is always an integer number of minor units (paise, cents) held in a `bigint`.
 * Floats never touch amounts. Rounding (banker's / half-even) happens only when converting
 * between currencies or displaying.
 */

export type CurrencyCode = string;

type CurrencyInfo = { decimals: number; symbol: string; locale: string; name: string };

export const CURRENCIES: Record<string, CurrencyInfo> = {
  USD: { decimals: 2, symbol: "$", locale: "en-US", name: "US dollar" },
  INR: { decimals: 2, symbol: "₹", locale: "en-IN", name: "Indian rupee" },
  EUR: { decimals: 2, symbol: "€", locale: "en-IE", name: "Euro" },
  GBP: { decimals: 2, symbol: "£", locale: "en-GB", name: "British pound" },
  AED: { decimals: 2, symbol: "AED ", locale: "en-AE", name: "UAE dirham" },
  SGD: { decimals: 2, symbol: "S$", locale: "en-SG", name: "Singapore dollar" },
  CAD: { decimals: 2, symbol: "CA$", locale: "en-CA", name: "Canadian dollar" },
  JPY: { decimals: 0, symbol: "¥", locale: "ja-JP", name: "Japanese yen" },
};

export const currencyInfo = (code: CurrencyCode): CurrencyInfo =>
  CURRENCIES[code] ?? { decimals: 2, symbol: `${code} `, locale: "en-US", name: code };

const pow10 = (n: number) => 10n ** BigInt(n);
const abs = (n: bigint) => (n < 0n ? -n : n);

/** Integer division rounding half to even (banker's rounding). `denominator` must be > 0. */
export function divRoundHalfEven(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new RangeError("denominator must be positive");
  const negative = numerator < 0n;
  const n = abs(numerator);
  let q = n / denominator;
  const twice = (n % denominator) * 2n;
  if (twice > denominator || (twice === denominator && q % 2n === 1n)) q += 1n;
  return negative ? -q : q;
}

/**
 * Parses what a person types: "1,25,000.50", "$12.99", "₹40", "-5", "(12.00)", "12.5".
 * Returns minor units, or null if it isn't a valid amount for the currency
 * (too many decimal places is an error, not something to round silently).
 */
export function parseAmount(input: string, currency: CurrencyCode): bigint | null {
  const { decimals } = currencyInfo(currency);
  let s = input.trim();
  if (s === "") return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[\s,_]|[$₹€£¥]|[A-Za-z]{2,3}\$?/g, "");
  if (s.startsWith("-") || s.startsWith("−")) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith("+")) {
    s = s.slice(1);
  }
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[1] === "" && (m[2] ?? "") === "")) return null;
  const fraction = m[2] ?? "";
  if (fraction.length > decimals) return null;
  const minor =
    BigInt(m[1] || "0") * pow10(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0");
  return negative ? -minor : minor;
}

export type FormatOptions = {
  /** "auto": minus for negatives (default). "always": +/−. "never": absolute value. */
  sign?: "auto" | "always" | "never";
  /** Hide the currency symbol. */
  bare?: boolean;
  /** Drop ".00" on whole amounts (used for big hero numbers and chips). */
  trimZeros?: boolean;
};

const groupers = new Map<string, Intl.NumberFormat>();
function group(value: bigint, locale: string): string {
  let nf = groupers.get(locale);
  if (!nf) {
    nf = new Intl.NumberFormat(locale, { useGrouping: true, maximumFractionDigits: 0 });
    groupers.set(locale, nf);
  }
  return nf.format(value);
}

/** ₹1,25,000.00 (lakh/crore grouping) · $125,000.00 · −$12.50 */
export function formatMoney(
  minor: bigint,
  currency: CurrencyCode,
  opts: FormatOptions = {},
): string {
  const { decimals, symbol, locale } = currencyInfo(currency);
  const value = abs(minor);
  const unit = pow10(decimals);
  let text = group(value / unit, locale);
  const fraction = value % unit;
  if (decimals > 0 && !(opts.trimZeros && fraction === 0n)) {
    text += `.${fraction.toString().padStart(decimals, "0")}`;
  }
  const sign =
    opts.sign === "never" ? "" : minor < 0n ? "−" : opts.sign === "always" && minor > 0n ? "+" : "";
  return `${sign}${opts.bare ? "" : symbol}${text}`;
}

/** Plain decimal string for inputs and CSV: "-1234.50". */
export function toDecimalString(minor: bigint, currency: CurrencyCode): string {
  const { decimals } = currencyInfo(currency);
  const value = abs(minor);
  const unit = pow10(decimals);
  const whole = (value / unit).toString();
  const out =
    decimals === 0 ? whole : `${whole}.${(value % unit).toString().padStart(decimals, "0")}`;
  return minor < 0n ? `-${out}` : out;
}

// ── Exchange rates ──────────────────────────────────────────────────────────
// A rate is "units of `to` per 1 unit of `from`", kept as a decimal string (numeric(20,10)).

export const RATE_SCALE = 10;

/** "83.4512" → 834512000000n (scaled by 10^10). */
export function parseRate(rate: string | number): bigint {
  const s = typeof rate === "number" ? rate.toFixed(RATE_SCALE) : rate.trim();
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new RangeError(`Invalid exchange rate: ${rate}`);
  const fraction = (m[2] ?? "").slice(0, RATE_SCALE).padEnd(RATE_SCALE, "0");
  return BigInt(m[1]) * pow10(RATE_SCALE) + BigInt(fraction);
}

export function rateToString(scaled: bigint): string {
  const unit = pow10(RATE_SCALE);
  return `${scaled / unit}.${(scaled % unit).toString().padStart(RATE_SCALE, "0")}`;
}

/** Converts minor units of `from` into minor units of `to` at `rate`, rounding half-even. */
export function convert(
  minor: bigint,
  from: CurrencyCode,
  to: CurrencyCode,
  rate: string | number,
): bigint {
  if (from === to) return minor;
  const fromDecimals = currencyInfo(from).decimals;
  const toDecimals = currencyInfo(to).decimals;
  return divRoundHalfEven(
    minor * parseRate(rate) * pow10(toDecimals),
    pow10(RATE_SCALE) * pow10(fromDecimals),
  );
}

/**
 * All-in rate actually obtained on a cross-currency transfer:
 * units of `toCurrency` received per 1 unit of `fromCurrency` sent.
 */
export function effectiveRate(
  sentMinor: bigint,
  fromCurrency: CurrencyCode,
  receivedMinor: bigint,
  toCurrency: CurrencyCode,
): string {
  const sent = abs(sentMinor);
  if (sent === 0n) throw new RangeError("sent amount must not be zero");
  const scaled = divRoundHalfEven(
    abs(receivedMinor) * pow10(RATE_SCALE) * pow10(currencyInfo(fromCurrency).decimals),
    sent * pow10(currencyInfo(toCurrency).decimals),
  );
  return rateToString(scaled);
}

/** Inverts a rate (USD→INR ⇄ INR→USD) keeping 10 decimal places. */
export function invertRate(rate: string | number): string {
  const scaled = parseRate(rate);
  if (scaled === 0n) throw new RangeError("rate must not be zero");
  return rateToString(divRoundHalfEven(pow10(RATE_SCALE) * pow10(RATE_SCALE), scaled));
}

export const sum = (values: Iterable<bigint>): bigint => {
  let total = 0n;
  for (const v of values) total += v;
  return total;
};

/** Percentage (0–∞) of `part` in `whole` with one decimal, as a number for display only. */
export function percent(part: bigint, whole: bigint): number {
  if (whole === 0n) return 0;
  return Number(divRoundHalfEven(abs(part) * 1000n, abs(whole))) / 10;
}

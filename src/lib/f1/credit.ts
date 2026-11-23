import { fromISO, toISO, type ISODate } from "../dates";
import { divRoundHalfEven } from "../money";

export type UtilisationBand = "great" | "ok" | "high";

/** Balance owed ÷ credit limit, in basis points (950 = 9.5%). Null without a limit. */
export function utilisationBps(owed: bigint, creditLimit: bigint | null): number | null {
  if (creditLimit === null || creditLimit <= 0n) return null;
  return Number(divRoundHalfEven((owed > 0n ? owed : 0n) * 10_000n, creditLimit));
}

/** Under 10% is great, under 30% is fine, anything else is high. */
export const utilisationBand = (bps: number): UtilisationBand =>
  bps < 1000 ? "great" : bps < 3000 ? "ok" : "high";

/** The next date (today included) that falls on a day of the month; clamps to short months. */
export function nextDayOfMonth(today: ISODate, dayOfMonth: number): ISODate {
  const d = fromISO(today);
  for (let offset = 0; offset < 2; offset++) {
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + offset;
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const candidate = toISO(new Date(Date.UTC(year, month, Math.min(dayOfMonth, last))));
    if (candidate >= today) return candidate;
  }
  return today;
}

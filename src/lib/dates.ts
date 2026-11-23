/** Calendar dates are plain `YYYY-MM-DD` strings (no time zone); helpers below do the arithmetic in UTC. */
export type ISODate = string;

const pad = (n: number) => String(n).padStart(2, "0");

export const isISODate = (s: string): s is ISODate =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && toISO(fromISO(s)) === s;

export function fromISO(date: ISODate): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function toISO(d: Date): ISODate {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Today's calendar date in a given IANA time zone. */
export function todayIn(timeZone: string, now: Date = new Date()): ISODate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function addDays(date: ISODate, days: number): ISODate {
  const d = fromISO(date);
  d.setUTCDate(d.getUTCDate() + days);
  return toISO(d);
}

/** Adds months, clamping to the last day (31 Jan + 1 month → 28/29 Feb). */
export function addMonths(date: ISODate, months: number): ISODate {
  const d = fromISO(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return toISO(d);
}

export const startOfMonth = (date: ISODate): ISODate => `${date.slice(0, 7)}-01`;
export const endOfMonth = (date: ISODate): ISODate => addDays(addMonths(startOfMonth(date), 1), -1);
export const monthKey = (date: ISODate): string => date.slice(0, 7);

export function diffDays(from: ISODate, to: ISODate): number {
  return Math.round((fromISO(to).getTime() - fromISO(from).getTime()) / 86_400_000);
}

/** 0 = Monday … 6 = Sunday. */
export const weekdayMon0 = (date: ISODate): number => (fromISO(date).getUTCDay() + 6) % 7;
/** Monday of the week containing `date`. */
export const startOfWeek = (date: ISODate): ISODate => addDays(date, -weekdayMon0(date));

export function formatDate(
  date: ISODate,
  style: "day" | "short" | "long" | "month" = "short",
  locale = "en-US",
): string {
  const options: Record<typeof style, Intl.DateTimeFormatOptions> = {
    day: { weekday: "short", month: "short", day: "numeric" },
    short: { month: "short", day: "numeric", year: "numeric" },
    long: { weekday: "long", month: "long", day: "numeric", year: "numeric" },
    month: { month: "long", year: "numeric" },
  };
  return new Intl.DateTimeFormat(locale, { ...options[style], timeZone: "UTC" }).format(
    fromISO(date),
  );
}

/** "Today", "Yesterday" or a short date. */
export function relativeDay(date: ISODate, today: ISODate): string {
  const d = diffDays(date, today);
  if (d === 0) return "Today";
  if (d === 1) return "Yesterday";
  if (d === -1) return "Tomorrow";
  return formatDate(date, date.slice(0, 4) === today.slice(0, 4) ? "day" : "short");
}

/** Indian financial year label for a date: 31 Mar 2027 → "2026-27", 1 Apr 2027 → "2027-28". */
export function indianFY(date: ISODate): string {
  const year = Number(date.slice(0, 4));
  const start = Number(date.slice(5, 7)) >= 4 ? year : year - 1;
  return `${start}-${pad((start + 1) % 100)}`;
}

export function indianFYRange(label: string): { from: ISODate; to: ISODate } {
  const start = Number(label.slice(0, 4));
  return { from: `${start}-04-01`, to: `${start + 1}-03-31` };
}

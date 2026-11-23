import { addDays, addMonths, endOfMonth, fromISO, isISODate, type ISODate } from "./dates";

/**
 * The small part of RFC 5545 recurrence rules this app needs:
 *   FREQ=DAILY|WEEKLY|MONTHLY|YEARLY ; INTERVAL=n ; BYMONTHDAY=d (−1 = last day)
 *   BYMONTH=1,8 (with FREQ=YEARLY: several times a year, e.g. semesters) ; UNTIL=YYYYMMDD
 */
export type Schedule = {
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  byMonthDay?: number;
  byMonth?: number[];
  until?: ISODate;
};

export function parseRRule(text: string): Schedule | null {
  const parts = new Map(
    text
      .replace(/^RRULE:/i, "")
      .split(";")
      .filter(Boolean)
      .map((p) => {
        const [k, v = ""] = p.split("=");
        return [k.trim().toUpperCase(), v.trim()] as const;
      }),
  );
  const freq = parts.get("FREQ")?.toUpperCase();
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY" && freq !== "YEARLY") return null;
  const interval = parts.has("INTERVAL") ? Number(parts.get("INTERVAL")) : 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > 120) return null;
  const schedule: Schedule = { freq, interval };
  if (parts.has("BYMONTHDAY")) {
    const d = Number(parts.get("BYMONTHDAY"));
    if (!Number.isInteger(d) || d === 0 || d < -1 || d > 31) return null;
    schedule.byMonthDay = d;
  }
  if (parts.has("BYMONTH")) {
    const months = parts.get("BYMONTH")!.split(",").map(Number);
    if (months.length === 0 || months.some((m) => !Number.isInteger(m) || m < 1 || m > 12))
      return null;
    schedule.byMonth = [...new Set(months)].sort((a, b) => a - b);
  }
  if (parts.has("UNTIL")) {
    const u = parts.get("UNTIL")!.slice(0, 8);
    const iso = `${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`;
    if (!isISODate(iso)) return null;
    schedule.until = iso;
  }
  return schedule;
}

export function formatRRule(s: Schedule): string {
  return [
    `FREQ=${s.freq}`,
    s.interval > 1 ? `INTERVAL=${s.interval}` : null,
    s.byMonth?.length ? `BYMONTH=${s.byMonth.join(",")}` : null,
    s.byMonthDay !== undefined ? `BYMONTHDAY=${s.byMonthDay}` : null,
    s.until ? `UNTIL=${s.until.replace(/-/g, "")}` : null,
  ]
    .filter(Boolean)
    .join(";");
}

/** The wanted day within a month, clamped (the 31st becomes the 30th or 28th/29th). */
function dayInMonth(monthStart: ISODate, wanted: number): ISODate {
  const last = Number(endOfMonth(monthStart).slice(8));
  const d = wanted === -1 ? last : Math.min(wanted, last);
  return `${monthStart.slice(0, 7)}-${String(d).padStart(2, "0")}`;
}

/**
 * The first occurrence strictly after `after`. `anchor` is the date the series started on;
 * it fixes the weekday, the day of month and the phase of INTERVAL.
 */
export function nextOccurrence(
  rule: string | Schedule,
  anchor: ISODate,
  after: ISODate,
): ISODate | null {
  const s = typeof rule === "string" ? parseRRule(rule) : rule;
  if (!s) return null;
  let candidate: ISODate | null = null;

  if (s.freq === "DAILY" || s.freq === "WEEKLY") {
    const step = (s.freq === "DAILY" ? 1 : 7) * s.interval;
    if (after < anchor) candidate = anchor;
    else {
      const elapsed = Math.round(
        (fromISO(after).getTime() - fromISO(anchor).getTime()) / 86_400_000,
      );
      candidate = addDays(anchor, (Math.floor(elapsed / step) + 1) * step);
    }
  } else if (s.freq === "MONTHLY") {
    const wanted = s.byMonthDay ?? Number(anchor.slice(8));
    const anchorMonth = `${anchor.slice(0, 7)}-01`;
    for (let i = 0; i < 2400; i++) {
      const date = dayInMonth(addMonths(anchorMonth, i * s.interval), wanted);
      if (date > after && date >= anchor) {
        candidate = date;
        break;
      }
    }
  } else {
    const wanted = s.byMonthDay ?? Number(anchor.slice(8));
    const months = s.byMonth ?? [Number(anchor.slice(5, 7))];
    const startYear = Number(anchor.slice(0, 4));
    outer: for (let i = 0; i < 400; i++) {
      for (const m of months) {
        const date = dayInMonth(
          `${startYear + i * s.interval}-${String(m).padStart(2, "0")}-01`,
          wanted,
        );
        if (date > after && date >= anchor) {
          candidate = date;
          break outer;
        }
      }
    }
  }
  if (!candidate || (s.until && candidate > s.until)) return null;
  return candidate;
}

/** Every occurrence within [from, to], starting from a known occurrence `next`. */
export function occurrencesBetween(
  rule: string | Schedule,
  anchor: ISODate,
  next: ISODate,
  from: ISODate,
  to: ISODate,
  max = 400,
): ISODate[] {
  const out: ISODate[] = [];
  let current: ISODate | null = next;
  while (current && current <= to && out.length < max) {
    if (current >= from) out.push(current);
    current = nextOccurrence(rule, anchor, current);
  }
  return out;
}

export function describeSchedule(rule: string): string {
  const s = parseRRule(rule);
  if (!s) return "Custom schedule";
  const every = (unit: string) =>
    s.interval === 1 ? `Every ${unit}` : `Every ${s.interval} ${unit}s`;
  const ordinal = (d: number) =>
    d === -1
      ? "last day"
      : `${d}${d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th"}`;
  if (s.freq === "DAILY") return every("day");
  if (s.freq === "WEEKLY") return s.interval === 2 ? "Every 2 weeks" : every("week");
  if (s.freq === "MONTHLY") {
    return `${every("month")}${s.byMonthDay !== undefined ? ` on the ${ordinal(s.byMonthDay)}` : ""}`;
  }
  if (s.byMonth && s.byMonth.length > 1) {
    const names = s.byMonth.map((m) =>
      new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(
        new Date(Date.UTC(2024, m - 1, 1)),
      ),
    );
    return `Each ${names.join(" and ")}`;
  }
  return every("year");
}

export const SCHEDULE_PRESETS: { id: string; label: string; build: (anchor: ISODate) => string }[] =
  [
    { id: "weekly", label: "Weekly", build: () => "FREQ=WEEKLY" },
    { id: "biweekly", label: "Every 2 weeks", build: () => "FREQ=WEEKLY;INTERVAL=2" },
    {
      id: "monthly",
      label: "Monthly",
      build: (a) => `FREQ=MONTHLY;BYMONTHDAY=${Number(a.slice(8))}`,
    },
    {
      id: "quarterly",
      label: "Every 3 months",
      build: (a) => `FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=${Number(a.slice(8))}`,
    },
    {
      id: "semester",
      label: "Each semester (Jan & Aug)",
      build: (a) => `FREQ=YEARLY;BYMONTH=1,8;BYMONTHDAY=${Number(a.slice(8))}`,
    },
    { id: "yearly", label: "Yearly", build: () => "FREQ=YEARLY" },
  ];

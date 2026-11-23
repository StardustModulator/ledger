import { addDays, startOfWeek, type ISODate } from "../dates";
import type { Rules } from "./rules";

/**
 * Hours are kept as whole hundredths of an hour (7.5 h → 750) so weekly totals never pick up
 * floating-point drift. The database column is numeric(4,2).
 */
export function parseHours(input: string): number | null {
  const m = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!m) return null;
  const hundredths = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return hundredths > 0 && hundredths <= 2400 ? hundredths : null;
}

/** 750 → "7.5", 2000 → "20", 1825 → "18.25". */
export function formatHours(hundredths: number): string {
  const fraction = (hundredths % 100).toString().padStart(2, "0").replace(/0+$/, "");
  return `${Math.floor(hundredths / 100)}${fraction ? `.${fraction}` : ""}`;
}

/** For the numeric(4,2) column: 750 → "7.50". */
export const hoursToNumeric = (hundredths: number): string =>
  `${Math.floor(hundredths / 100)}.${(hundredths % 100).toString().padStart(2, "0")}`;

export type Shift = { date: ISODate; hours: number; isOnCampus: boolean };
export type Term = { start: ISODate; end: ISODate; kind: "in_session" | "break" };
export type Authorization = {
  type: "on_campus" | "CPT" | "OPT" | "STEM_OPT";
  start: ISODate;
  end: ISODate | null;
};
export type WeekStatus = "ok" | "warn" | "over";

const covers = (term: Term, date: ISODate) => term.start <= date && date <= term.end;

/**
 * Is the Monday–Sunday week starting on `weekStart` in session?
 *  - any day inside an in-session period → in session (a week only partly in session counts
 *    as in session, the cautious reading);
 *  - every day inside an official break → break (exempt from the weekly cap);
 *  - anything else — including days the calendar doesn't cover at all — → in session, so a
 *    missing calendar can never hide a week that should have been capped.
 */
export function weekKind(weekStart: ISODate, terms: Term[]): "in_session" | "break" {
  let breakDays = 0;
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekStart, i);
    if (terms.some((t) => t.kind === "in_session" && covers(t, date))) return "in_session";
    if (terms.some((t) => t.kind === "break" && covers(t, date))) breakDays++;
  }
  return breakDays === 7 ? "break" : "in_session";
}

/** ok below the warning level, warn from it up to the cap, over only when above the cap. */
export function hoursStatus(
  onCampusHours: number,
  kind: "in_session" | "break",
  limits: Rules["workHours"],
): WeekStatus {
  if (kind === "break") return "ok";
  if (onCampusHours > limits.weeklyCap * 100) return "over";
  if (onCampusHours >= limits.warnAt * 100) return "warn";
  return "ok";
}

export type WeekSummary = {
  /** Monday. */
  weekStart: ISODate;
  /** Sunday. */
  weekEnd: ISODate;
  /** Hundredths of an hour. Only on-campus hours count against the cap. */
  onCampusHours: number;
  offCampusHours: number;
  kind: "in_session" | "break";
  status: WeekStatus;
};

export function summariseWeek(
  weekStart: ISODate,
  shifts: Shift[],
  terms: Term[],
  limits: Rules["workHours"],
): WeekSummary {
  const weekEnd = addDays(weekStart, 6);
  let onCampusHours = 0;
  let offCampusHours = 0;
  for (const s of shifts) {
    if (s.date < weekStart || s.date > weekEnd) continue;
    if (s.isOnCampus) onCampusHours += s.hours;
    else offCampusHours += s.hours;
  }
  const kind = weekKind(weekStart, terms);
  return {
    weekStart,
    weekEnd,
    onCampusHours,
    offCampusHours,
    kind,
    status: hoursStatus(onCampusHours, kind, limits),
  };
}

/** Every week that has at least one shift, newest first. */
export function summariseWeeks(
  shifts: Shift[],
  terms: Term[],
  limits: Rules["workHours"],
): WeekSummary[] {
  const starts = [...new Set(shifts.map((s) => startOfWeek(s.date)))].sort().reverse();
  return starts.map((weekStart) => summariseWeek(weekStart, shifts, terms, limits));
}

/** Off-campus work needs a CPT, OPT or STEM OPT authorisation whose dates cover the day. */
export function offCampusAuthorized(date: ISODate, authorizations: Authorization[]): boolean {
  return authorizations.some(
    (a) => a.type !== "on_campus" && a.start <= date && (a.end === null || date <= a.end),
  );
}

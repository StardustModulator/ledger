import { describe, expect, test } from "vitest";
import { ficaFlag, sumStubs, type Stub } from "@/lib/f1/paystub";
import { DEFAULT_RULES } from "@/lib/f1/rules";
import {
  formatHours,
  hoursStatus,
  hoursToNumeric,
  offCampusAuthorized,
  parseHours,
  summariseWeek,
  summariseWeeks,
  weekKind,
  type Shift,
  type Term,
} from "@/lib/f1/work";

const limits = DEFAULT_RULES.workHours;
const on = (date: string, hours: number): Shift => ({ date, hours: hours * 100, isOnCampus: true });
const off = (date: string, hours: number): Shift => ({
  date,
  hours: hours * 100,
  isOnCampus: false,
});

// 2026-11-23 is a Monday; 2026-11-29 the Sunday that ends that week.
const FALL: Term = { start: "2026-08-24", end: "2026-12-18", kind: "in_session" };
const WINTER: Term = { start: "2026-12-19", end: "2027-01-17", kind: "break" };
const SPRING: Term = { start: "2027-01-18", end: "2027-05-07", kind: "in_session" };
const terms = [FALL, WINTER, SPRING];

describe("hours", () => {
  test("parse and format in hundredths, no floats", () => {
    expect(parseHours("4")).toBe(400);
    expect(parseHours("3.5")).toBe(350);
    expect(parseHours("7.25")).toBe(725);
    expect(parseHours("24")).toBe(2400);
    expect(parseHours("0")).toBeNull();
    expect(parseHours("24.01")).toBeNull();
    expect(parseHours("-2")).toBeNull();
    expect(parseHours("abc")).toBeNull();
    expect(formatHours(350)).toBe("3.5");
    expect(formatHours(2000)).toBe("20");
    expect(hoursToNumeric(725)).toBe("7.25");
    expect(hoursToNumeric(400)).toBe("4.00");
  });
});

describe("week boundaries (Monday–Sunday)", () => {
  test("Sunday belongs to the week that started the Monday before", () => {
    const shifts = [
      on("2026-11-23", 8),
      on("2026-11-29", 8),
      on("2026-11-30", 8),
      on("2026-11-22", 5),
    ];
    const week = summariseWeek("2026-11-23", shifts, terms, limits);
    expect(week.weekEnd).toBe("2026-11-29");
    expect(week.onCampusHours).toBe(1600);
    const weeks = summariseWeeks(shifts, terms, limits);
    expect(weeks.map((w) => [w.weekStart, w.onCampusHours])).toEqual([
      ["2026-11-30", 800],
      ["2026-11-23", 1600],
      ["2026-11-16", 500],
    ]);
  });

  test("hours either side of a week boundary are never added together", () => {
    // 12 h on Sunday + 12 h on Monday is two 12-hour weeks, not one 24-hour week.
    const weeks = summariseWeeks([on("2026-11-29", 12), on("2026-11-30", 12)], terms, limits);
    expect(weeks.map((w) => w.status)).toEqual(["ok", "ok"]);
  });
});

describe("weekly status", () => {
  test("ok below 18, warning from 18 to 20, over only above 20", () => {
    expect(hoursStatus(1799, "in_session", limits)).toBe("ok");
    expect(hoursStatus(1800, "in_session", limits)).toBe("warn");
    expect(hoursStatus(2000, "in_session", limits)).toBe("warn");
    expect(hoursStatus(2001, "in_session", limits)).toBe("over");
  });

  test("a week entirely inside a break is exempt", () => {
    expect(weekKind("2026-12-21", terms)).toBe("break");
    const week = summariseWeek(
      "2026-12-21",
      [on("2026-12-22", 10), on("2026-12-23", 10), on("2026-12-24", 10), on("2026-12-26", 10)],
      terms,
      limits,
    );
    expect(week.onCampusHours).toBe(4000);
    expect(week.status).toBe("ok");
  });

  test("a week partly in session counts as in session", () => {
    // Mon 14 Dec – Sun 20 Dec: term ends Fri 18 Dec, break starts Sat 19 Dec.
    expect(weekKind("2026-12-14", terms)).toBe("in_session");
    const week = summariseWeek(
      "2026-12-14",
      [on("2026-12-19", 12), on("2026-12-20", 12)],
      terms,
      limits,
    );
    expect(week.status).toBe("over");
  });

  test("weeks the calendar doesn't cover are treated as in session", () => {
    expect(weekKind("2026-11-23", [])).toBe("in_session");
    expect(weekKind("2027-06-07", terms)).toBe("in_session");
    // Break covers only part of the week and nothing else is entered.
    expect(
      weekKind("2027-03-15", [{ start: "2027-03-15", end: "2027-03-19", kind: "break" }]),
    ).toBe("in_session");
  });

  test("only on-campus hours count against the cap", () => {
    const week = summariseWeek(
      "2026-11-23",
      [on("2026-11-23", 15), off("2026-11-24", 10)],
      terms,
      limits,
    );
    expect(week.onCampusHours).toBe(1500);
    expect(week.offCampusHours).toBe(1000);
    expect(week.status).toBe("ok");
  });

  test("the cap and warning level come from the rules", () => {
    expect(hoursStatus(1500, "in_session", { weeklyCap: 16, warnAt: 14 })).toBe("warn");
    expect(hoursStatus(1700, "in_session", { weeklyCap: 16, warnAt: 14 })).toBe("over");
  });
});

describe("off-campus authorisation", () => {
  const cpt = { type: "CPT" as const, start: "2027-06-01", end: "2027-08-15" };
  test("needs CPT/OPT covering the date (both ends inclusive)", () => {
    expect(offCampusAuthorized("2027-05-31", [cpt])).toBe(false);
    expect(offCampusAuthorized("2027-06-01", [cpt])).toBe(true);
    expect(offCampusAuthorized("2027-08-15", [cpt])).toBe(true);
    expect(offCampusAuthorized("2027-08-16", [cpt])).toBe(false);
    expect(offCampusAuthorized("2027-07-01", [])).toBe(false);
  });
  test("an on-campus authorisation never unlocks off-campus work; open-ended OPT does", () => {
    expect(
      offCampusAuthorized("2027-07-01", [{ type: "on_campus", start: "2026-09-01", end: null }]),
    ).toBe(false);
    expect(
      offCampusAuthorized("2028-07-01", [{ type: "OPT", start: "2028-06-01", end: null }]),
    ).toBe(true);
    expect(
      offCampusAuthorized("2029-07-01", [
        { type: "STEM_OPT", start: "2029-06-01", end: "2031-05-31" },
      ]),
    ).toBe(true);
  });
});

describe("FICA flag", () => {
  const stub = (over: Partial<Stub> = {}): Stub => ({
    gross: 60000n,
    federalWh: 3000n,
    stateWh: 1500n,
    localWh: 0n,
    ficaSs: 0n,
    ficaMedicare: 0n,
    net: 55500n,
    ...over,
  });
  test("clean paystub is not flagged", () => {
    expect(ficaFlag(stub())).toBe(false);
  });
  test("Social Security or Medicare alone is enough to flag", () => {
    expect(ficaFlag(stub({ ficaSs: 3720n }))).toBe(true);
    expect(ficaFlag(stub({ ficaMedicare: 870n }))).toBe(true);
    expect(ficaFlag(stub({ ficaMedicare: 1n }))).toBe(true);
  });
  test("year totals", () => {
    const totals = sumStubs([stub(), stub({ ficaSs: 3720n, ficaMedicare: 870n, net: 50910n })]);
    expect(totals.count).toBe(2);
    expect(totals.gross).toBe(120000n);
    expect(totals.federalWh).toBe(6000n);
    expect(totals.fica).toBe(4590n);
    expect(totals.flagged).toBe(1);
    expect(totals.net).toBe(106410n);
  });
});

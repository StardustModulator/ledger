import { describe, expect, test } from "vitest";
import {
  describeSchedule,
  formatRRule,
  nextOccurrence,
  occurrencesBetween,
  parseRRule,
} from "@/lib/rrule";

describe("RRULE parsing", () => {
  test("parses the supported subset and round-trips", () => {
    expect(parseRRule("FREQ=MONTHLY;BYMONTHDAY=1")).toEqual({
      freq: "MONTHLY",
      interval: 1,
      byMonthDay: 1,
    });
    expect(parseRRule("RRULE:freq=weekly;interval=2")).toEqual({ freq: "WEEKLY", interval: 2 });
    expect(parseRRule("FREQ=YEARLY;BYMONTH=8,1;BYMONTHDAY=15;UNTIL=20281231T000000Z")).toEqual({
      freq: "YEARLY",
      interval: 1,
      byMonth: [1, 8],
      byMonthDay: 15,
      until: "2028-12-31",
    });
    for (const rule of [
      "FREQ=WEEKLY",
      "FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=-1",
      "FREQ=YEARLY;BYMONTH=1,8;BYMONTHDAY=15;UNTIL=20281231",
    ]) {
      expect(formatRRule(parseRRule(rule)!)).toBe(rule);
    }
  });

  test.each([
    "",
    "FREQ=HOURLY",
    "FREQ=MONTHLY;INTERVAL=0",
    "FREQ=MONTHLY;BYMONTHDAY=32",
    "FREQ=MONTHLY;BYMONTHDAY=0",
    "FREQ=YEARLY;BYMONTH=13",
    "FREQ=WEEKLY;UNTIL=nope",
    "nonsense",
  ])("%j is rejected", (rule) => {
    expect(parseRRule(rule)).toBeNull();
    expect(nextOccurrence(rule, "2027-01-01", "2027-01-01")).toBeNull();
  });
});

describe("next occurrence", () => {
  test("monthly on a day of the month", () => {
    const rent = "FREQ=MONTHLY;BYMONTHDAY=1";
    expect(nextOccurrence(rent, "2027-01-01", "2027-01-01")).toBe("2027-02-01");
    expect(nextOccurrence(rent, "2027-01-01", "2027-01-15")).toBe("2027-02-01");
    expect(nextOccurrence(rent, "2027-01-01", "2027-12-01")).toBe("2028-01-01");
    expect(nextOccurrence(rent, "2027-01-01", "2026-06-01")).toBe("2027-01-01"); // not before the start
  });

  test("the 31st clamps to shorter months, including leap February", () => {
    const rule = "FREQ=MONTHLY;BYMONTHDAY=31";
    expect(nextOccurrence(rule, "2027-01-31", "2027-01-31")).toBe("2027-02-28");
    expect(nextOccurrence(rule, "2027-01-31", "2027-02-28")).toBe("2027-03-31");
    expect(nextOccurrence(rule, "2027-01-31", "2027-03-31")).toBe("2027-04-30");
    expect(nextOccurrence(rule, "2027-01-31", "2028-01-31")).toBe("2028-02-29");
  });

  test("last day of the month", () => {
    const rule = "FREQ=MONTHLY;BYMONTHDAY=-1";
    expect(nextOccurrence(rule, "2027-01-31", "2027-01-31")).toBe("2027-02-28");
    expect(nextOccurrence(rule, "2027-01-31", "2027-02-28")).toBe("2027-03-31");
  });

  test("without BYMONTHDAY the anchor's day is used", () => {
    expect(nextOccurrence("FREQ=MONTHLY", "2027-01-17", "2027-01-17")).toBe("2027-02-17");
  });

  test("every 3 months keeps its phase from the anchor", () => {
    const rule = "FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=10";
    expect(nextOccurrence(rule, "2027-01-10", "2027-01-10")).toBe("2027-04-10");
    expect(nextOccurrence(rule, "2027-01-10", "2027-05-01")).toBe("2027-07-10");
  });

  test("weekly and fortnightly keep the weekday and the phase", () => {
    expect(nextOccurrence("FREQ=WEEKLY", "2027-01-08", "2027-01-08")).toBe("2027-01-15");
    expect(nextOccurrence("FREQ=WEEKLY", "2027-01-08", "2027-01-12")).toBe("2027-01-15");
    const payday = "FREQ=WEEKLY;INTERVAL=2";
    expect(nextOccurrence(payday, "2027-01-08", "2027-01-08")).toBe("2027-01-22");
    expect(nextOccurrence(payday, "2027-01-08", "2027-01-21")).toBe("2027-01-22");
    expect(nextOccurrence(payday, "2027-01-08", "2027-01-22")).toBe("2027-02-05");
    expect(nextOccurrence(payday, "2027-01-08", "2026-12-01")).toBe("2027-01-08");
  });

  test("daily", () => {
    expect(nextOccurrence("FREQ=DAILY", "2027-02-27", "2027-02-28")).toBe("2027-03-01");
    expect(nextOccurrence("FREQ=DAILY;INTERVAL=3", "2027-01-01", "2027-01-02")).toBe("2027-01-04");
  });

  test("semester bills: twice a year", () => {
    const tuition = "FREQ=YEARLY;BYMONTH=1,8;BYMONTHDAY=15";
    expect(nextOccurrence(tuition, "2027-01-15", "2027-01-15")).toBe("2027-08-15");
    expect(nextOccurrence(tuition, "2027-01-15", "2027-08-15")).toBe("2028-01-15");
    expect(nextOccurrence(tuition, "2027-01-15", "2027-03-01")).toBe("2027-08-15");
  });

  test("yearly on 29 February falls back to the 28th in common years", () => {
    expect(nextOccurrence("FREQ=YEARLY", "2028-02-29", "2028-02-29")).toBe("2029-02-28");
    expect(nextOccurrence("FREQ=YEARLY", "2028-02-29", "2031-03-01")).toBe("2032-02-29");
  });

  test("UNTIL ends the series", () => {
    const rule = "FREQ=MONTHLY;BYMONTHDAY=5;UNTIL=20270405";
    expect(nextOccurrence(rule, "2027-01-05", "2027-03-05")).toBe("2027-04-05");
    expect(nextOccurrence(rule, "2027-01-05", "2027-04-05")).toBeNull();
  });
});

describe("occurrences in a window", () => {
  test("lists each date once, inside the window only", () => {
    expect(
      occurrencesBetween("FREQ=WEEKLY", "2027-01-01", "2027-01-08", "2027-01-10", "2027-01-31"),
    ).toEqual(["2027-01-15", "2027-01-22", "2027-01-29"]);
    expect(
      occurrencesBetween(
        "FREQ=MONTHLY;BYMONTHDAY=1",
        "2027-01-01",
        "2027-03-01",
        "2027-02-01",
        "2027-02-28",
      ),
    ).toEqual([]);
  });
});

describe("plain-English description", () => {
  test.each([
    ["FREQ=MONTHLY;BYMONTHDAY=1", "Every month on the 1st"],
    ["FREQ=MONTHLY;BYMONTHDAY=22", "Every month on the 22nd"],
    ["FREQ=MONTHLY;BYMONTHDAY=13", "Every month on the 13th"],
    ["FREQ=MONTHLY;BYMONTHDAY=-1", "Every month on the last day"],
    ["FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=3", "Every 3 months on the 3rd"],
    ["FREQ=WEEKLY", "Every week"],
    ["FREQ=WEEKLY;INTERVAL=2", "Every 2 weeks"],
    ["FREQ=YEARLY;BYMONTH=1,8;BYMONTHDAY=15", "Each Jan and Aug"],
    ["FREQ=YEARLY", "Every year"],
    ["garbage", "Custom schedule"],
  ])("%s → %s", (rule, text) => {
    expect(describeSchedule(rule)).toBe(text);
  });
});

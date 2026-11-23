import { describe, expect, test } from "vitest";
import {
  addDays,
  addMonths,
  diffDays,
  endOfMonth,
  indianFY,
  indianFYRange,
  isISODate,
  relativeDay,
  startOfWeek,
  todayIn,
} from "@/lib/dates";

describe("calendar dates", () => {
  test("today depends on the time zone", () => {
    const instant = new Date("2027-01-15T20:30:00Z"); // 02:00 next day in India, 15:30 in Baltimore
    expect(todayIn("Asia/Kolkata", instant)).toBe("2027-01-16");
    expect(todayIn("America/New_York", instant)).toBe("2027-01-15");
  });

  test("validation", () => {
    expect(isISODate("2027-02-28")).toBe(true);
    expect(isISODate("2027-02-30")).toBe(false);
    expect(isISODate("2027-2-3")).toBe(false);
    expect(isISODate("nope")).toBe(false);
  });

  test("day arithmetic crosses months, years and leap days", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(diffDays("2027-01-01", "2027-12-31")).toBe(364);
  });

  test("month arithmetic clamps to the end of the month", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2027-11-15", 3)).toBe("2028-02-15");
    expect(addMonths("2027-03-31", -1)).toBe("2027-02-28");
    expect(endOfMonth("2028-02-10")).toBe("2028-02-29");
  });

  test("weeks start on Monday", () => {
    expect(startOfWeek("2027-01-17")).toBe("2027-01-11"); // Sunday → previous Monday
    expect(startOfWeek("2027-01-11")).toBe("2027-01-11");
  });

  test("relative labels", () => {
    expect(relativeDay("2027-01-15", "2027-01-15")).toBe("Today");
    expect(relativeDay("2027-01-14", "2027-01-15")).toBe("Yesterday");
    expect(relativeDay("2027-01-10", "2027-01-15")).toBe("Sun, Jan 10");
    expect(relativeDay("2026-12-25", "2027-01-15")).toBe("Dec 25, 2026");
  });
});

describe("Indian financial year (Apr–Mar)", () => {
  test("boundary on 31 March / 1 April", () => {
    expect(indianFY("2027-03-31")).toBe("2026-27");
    expect(indianFY("2027-04-01")).toBe("2027-28");
    expect(indianFY("2026-12-15")).toBe("2026-27");
    expect(indianFY("2100-01-01")).toBe("2099-00");
  });
  test("range", () => {
    expect(indianFYRange("2026-27")).toEqual({ from: "2026-04-01", to: "2027-03-31" });
  });
});

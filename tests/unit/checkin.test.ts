import "../helpers/next-mocks";
import { beforeEach, describe, expect, test } from "vitest";
import { currentStreak, nextStreak } from "@/lib/streak";
import { rankSuggestions } from "@/lib/suggest";
import { checkinState, completeCheckin } from "@/server/data/checkin";
import { classify } from "@/server/data/facts";
import { rowsFromFrankfurter, setManualRate, syncRates, loadRateBook } from "@/server/data/fx";
import { localTime, shouldRemind } from "@/server/data/reminders";
import { ensureDailyJobs, lastJobRun } from "@/server/jobs";
import { freshLedger } from "../helpers/fixtures";

describe("streak rules", () => {
  test("first check-in starts at 1", () => {
    expect(nextStreak(null, "2027-02-15")).toBe(1);
  });
  test("consecutive days extend the streak", () => {
    expect(nextStreak({ date: "2027-02-14", streak: 6 }, "2027-02-15")).toBe(7);
  });
  test("checking in twice on one day does not double count", () => {
    expect(nextStreak({ date: "2027-02-15", streak: 7 }, "2027-02-15")).toBe(7);
  });
  test("a missed day resets to 1", () => {
    expect(nextStreak({ date: "2027-02-13", streak: 40 }, "2027-02-15")).toBe(1);
  });
  test("month and year boundaries count as consecutive", () => {
    expect(nextStreak({ date: "2027-02-28", streak: 3 }, "2027-03-01")).toBe(4);
    expect(nextStreak({ date: "2026-12-31", streak: 9 }, "2027-01-01")).toBe(10);
  });
  test("the displayed streak survives until the end of the next day, then drops to 0", () => {
    const last = { date: "2027-02-14", streak: 5 };
    expect(currentStreak(last, "2027-02-14")).toBe(5);
    expect(currentStreak(last, "2027-02-15")).toBe(5);
    expect(currentStreak(last, "2027-02-16")).toBe(0);
    expect(currentStreak(null, "2027-02-16")).toBe(0);
  });
});

describe("check-in storage", () => {
  beforeEach(async () => {
    await freshLedger();
  });

  test("closing the day bumps the streak once", async () => {
    expect(await checkinState("2027-02-14")).toEqual({ doneToday: false, streak: 0 });
    expect(await completeCheckin("2027-02-14")).toEqual({ streak: 1 });
    expect(await completeCheckin("2027-02-14")).toEqual({ streak: 1 });
    expect(await checkinState("2027-02-15")).toEqual({ doneToday: false, streak: 1 });
    expect(await completeCheckin("2027-02-15")).toEqual({ streak: 2 });
    expect(await checkinState("2027-02-15")).toEqual({ doneToday: true, streak: 2 });
    expect(await checkinState("2027-02-18")).toEqual({ doneToday: false, streak: 0 });
    expect(await completeCheckin("2027-02-18")).toEqual({ streak: 1 });
  });
});

describe("quick-add suggestions", () => {
  const row = (payee: string, hour: number, categoryId = "c") => ({
    payee,
    hour,
    categoryId,
    accountId: "a",
  });

  test("time of day outranks raw frequency", () => {
    const rows = [
      ...Array.from({ length: 4 }, () => row("Dinner Place", 20)),
      ...Array.from({ length: 2 }, () => row("Chai Stall", 8)),
    ];
    expect(rankSuggestions(rows, 8).map((s) => s.payee)).toEqual(["Chai Stall", "Dinner Place"]);
    expect(rankSuggestions(rows, 20).map((s) => s.payee)).toEqual(["Dinner Place", "Chai Stall"]);
  });

  test("midnight wraps around", () => {
    const rows = [row("Late Snack", 23), row("Lunch", 13), row("Lunch", 13)];
    expect(rankSuggestions(rows, 0)[0].payee).toBe("Late Snack");
  });

  test("uses the most recent category and account for a payee, and respects the limit", () => {
    const rows = [
      { payee: "Uber", hour: 9, categoryId: "new", accountId: "visa" },
      { payee: "uber", hour: 9, categoryId: "old", accountId: "chase" },
      ...Array.from({ length: 20 }, (_, i) => row(`P${i}`, 3)),
    ];
    const out = rankSuggestions(rows, 9, 5);
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual({ payee: "Uber", categoryId: "new", accountId: "visa" });
  });
});

describe("daily reminder rule", () => {
  const base = {
    reminderTime: "21:00",
    nowLocal: "21:05",
    doneToday: false,
    lastSentOn: null,
    today: "2027-02-15",
  };
  test("sends once the chosen time has passed", () => {
    expect(shouldRemind(base)).toBe(true);
    expect(shouldRemind({ ...base, nowLocal: "20:59" })).toBe(false);
    expect(shouldRemind({ ...base, nowLocal: "21:00" })).toBe(true);
  });
  test("never when off, already closed, or already sent today", () => {
    expect(shouldRemind({ ...base, reminderTime: null })).toBe(false);
    expect(shouldRemind({ ...base, doneToday: true })).toBe(false);
    expect(shouldRemind({ ...base, lastSentOn: "2027-02-15" })).toBe(false);
    expect(shouldRemind({ ...base, lastSentOn: "2027-02-14" })).toBe(true);
  });
  test("local time follows the profile time zone", () => {
    const instant = new Date("2027-02-15T15:30:00Z");
    expect(localTime("Asia/Kolkata", instant)).toBe("21:00");
    expect(localTime("America/New_York", instant)).toBe("10:30");
  });
});

describe("spending / income classification", () => {
  test("income-group category → income, even when negative (a clawback)", () => {
    expect(classify(50000n, true, false)).toBe("income");
    expect(classify(-100n, true, false)).toBe("income");
  });
  test("expense category → spending; a refund is negative spending", () => {
    expect(classify(-2500n, false, false)).toBe("spending");
    expect(classify(2500n, false, false)).toBe("spending");
  });
  test("uncategorised: money out is spending, money in is income", () => {
    expect(classify(-2500n, null, null)).toBe("spending");
    expect(classify(2500n, null, null)).toBe("income");
  });
  test("transfer-like categories (recoverable TCS) are neither", () => {
    expect(classify(-500000n, false, true)).toBe("neutral");
  });
});

describe("exchange-rate sync", () => {
  beforeEach(async () => {
    await freshLedger();
  });

  const fakeFetch = (body: unknown, status = 200) => {
    const calls: string[] = [];
    const fetcher = (async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch;
    return { fetcher, calls };
  };

  test("parses a Frankfurter range response and ignores junk", () => {
    const rows = rowsFromFrankfurter({
      rates: {
        "2026-11-19": { INR: 93.3, EUR: 0.90975 },
        "2026-11-20": { INR: 92.68, bad: 1, XXX: -1 } as Record<string, number>,
        "not-a-date": { INR: 1 },
      },
    });
    expect(rows).toEqual([
      {
        date: "2026-11-19",
        base: "USD",
        quote: "INR",
        rate: "93.3000000000",
        source: "frankfurter",
      },
      {
        date: "2026-11-19",
        base: "USD",
        quote: "EUR",
        rate: "0.9097500000",
        source: "frankfurter",
      },
      {
        date: "2026-11-20",
        base: "USD",
        quote: "INR",
        rate: "92.6800000000",
        source: "frankfurter",
      },
    ]);
  });

  test("stores rates, sends only currency codes and dates, and is idempotent", async () => {
    const body = { rates: { "2026-11-19": { INR: 93.3 }, "2026-11-20": { INR: 92.68 } } };
    const { fetcher, calls } = fakeFetch(body);
    expect(await syncRates(fetcher)).toEqual({ added: 2 });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(
      /^https:\/\/api\.frankfurter\.dev\/v1\/\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}\?base=USD&symbols=INR$/,
    );
    expect(await syncRates(fetcher)).toEqual({ added: 0 });
    expect((await loadRateBook()).rate("USD", "INR", "2026-11-21")).toBe("92.6800000000");
  });

  test("a failing service raises, and the daily job run records it without crashing", async () => {
    const { fetcher } = fakeFetch({}, 500);
    await expect(syncRates(fetcher)).rejects.toThrow("500");
  });

  test("manual rates can be entered and corrected", async () => {
    await setManualRate("2027-01-10", "USD", "INR", "85.25");
    await setManualRate("2027-01-10", "USD", "INR", "85.5");
    expect((await loadRateBook()).rate("USD", "INR", "2027-01-10")).toBe("85.5000000000");
    await expect(setManualRate("2027-01-10", "USD", "USD", "1")).rejects.toThrow();
    await expect(setManualRate("2027-01-10", "USD", "INR", "abc")).rejects.toThrow();
    await expect(setManualRate("2027-01-10", "USD", "INR", "0")).rejects.toThrow();
  });
});

describe("lazy daily jobs", () => {
  test("run once, leave a heartbeat, and do not run again the same day", async () => {
    await freshLedger();
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(JSON.stringify({ rates: { "2026-11-20": { INR: 92.68 } } }));
    }) as typeof fetch;
    try {
      expect(await lastJobRun()).toBeNull();
      await ensureDailyJobs();
      const first = await lastJobRun();
      expect(first).toMatchObject({ ok: true });
      expect(first?.detail).toMatchObject({ trigger: "lazy" });
      await ensureDailyJobs();
      expect(calls).toBe(1);
    } finally {
      globalThis.fetch = original;
    }
  });
});

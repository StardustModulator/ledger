import { describe, expect, test } from "vitest";
import { RateBook } from "@/lib/fx";

// Fri 15 Jan 2027 … Tue 19 Jan 2027 (Mon 18 Jan is a US holiday; ECB publishes, but pretend not).
const book = new RateBook([
  { date: "2027-01-14", base: "USD", quote: "INR", rate: "84.0000000000" },
  { date: "2027-01-15", base: "USD", quote: "INR", rate: "85.0000000000" },
  { date: "2027-01-19", base: "USD", quote: "INR", rate: "86.0000000000" },
  { date: "2027-01-15", base: "USD", quote: "EUR", rate: "0.9200000000" },
]);

describe("daily rate lookup", () => {
  test("exact date", () => {
    expect(book.lookup("USD", "INR", "2027-01-15")).toEqual({
      rate: "85.0000000000",
      date: "2027-01-15",
    });
  });

  test("weekends and holidays use the previous business day", () => {
    expect(book.lookup("USD", "INR", "2027-01-16")).toEqual({
      rate: "85.0000000000",
      date: "2027-01-15",
    }); // Sat
    expect(book.lookup("USD", "INR", "2027-01-17")!.date).toBe("2027-01-15"); // Sun
    expect(book.lookup("USD", "INR", "2027-01-18")!.date).toBe("2027-01-15"); // holiday
    expect(book.lookup("USD", "INR", "2027-01-19")!.rate).toBe("86.0000000000");
  });

  test("after the last known date, the latest rate is used", () => {
    expect(book.lookup("USD", "INR", "2027-06-01")).toEqual({
      rate: "86.0000000000",
      date: "2027-01-19",
    });
  });

  test("before the first known date, the earliest rate is the best available", () => {
    expect(book.lookup("USD", "INR", "2026-12-01")).toEqual({
      rate: "84.0000000000",
      date: "2027-01-14",
    });
  });

  test("same currency is 1", () => {
    expect(book.rate("INR", "INR", "2027-01-15")).toBe("1.0000000000");
  });

  test("the reverse direction is the inverse", () => {
    expect(book.rate("INR", "USD", "2027-01-15")).toBe("0.0117647059");
  });

  test("other pairs cross through USD", () => {
    // 1 EUR = (1 / 0.92) USD = 1.0869565217 USD → × 85 = 92.3913043445 INR
    expect(book.rate("EUR", "INR", "2027-01-15")).toBe("92.3913043445");
  });

  test("unknown currency → null instead of a guess", () => {
    expect(book.rate("USD", "JPY", "2027-01-15")).toBeNull();
    expect(new RateBook([]).rate("USD", "INR", "2027-01-15")).toBeNull();
  });
});

describe("conversion on a date", () => {
  test("uses the rate of the transaction date", () => {
    expect(book.convert(10000n, "USD", "INR", "2027-01-14")).toBe(840000n);
    expect(book.convert(10000n, "USD", "INR", "2027-01-17")).toBe(850000n); // Sunday → Friday
    expect(book.convert(850000n, "INR", "USD", "2027-01-16")).toBe(10000n);
  });

  test("a manual rate on the transaction overrides the daily rate", () => {
    expect(book.convert(10000n, "USD", "INR", "2027-01-15", "83.2500000000")).toBe(832500n);
  });

  test("same currency never needs a rate", () => {
    expect(new RateBook([]).convert(123n, "USD", "USD", "2027-01-15")).toBe(123n);
  });

  test("no rate → null (callers show 'no rate', never a wrong number)", () => {
    expect(new RateBook([]).convert(123n, "USD", "INR", "2027-01-15")).toBeNull();
  });
});

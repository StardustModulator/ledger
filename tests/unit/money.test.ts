import { describe, expect, test } from "vitest";
import {
  convert,
  divRoundHalfEven,
  effectiveRate,
  formatMoney,
  invertRate,
  parseAmount,
  parseRate,
  percent,
  sum,
  toDecimalString,
} from "@/lib/money";

describe("parseAmount", () => {
  test.each([
    ["40", "INR", 4000n],
    ["₹40", "INR", 4000n],
    ["1,25,000.50", "INR", 12500050n],
    ["$12.99", "USD", 1299n],
    ["12.5", "USD", 1250n],
    [".5", "USD", 50n],
    ["5.", "USD", 500n],
    ["-5", "USD", -500n],
    ["−5.25", "USD", -525n],
    ["(12.00)", "USD", -1200n],
    ["+7", "USD", 700n],
    [" 1 000 ", "USD", 100000n],
    ["0", "USD", 0n],
    ["0.1", "USD", 10n],
    ["0.07", "USD", 7n],
    ["1234", "JPY", 1234n],
    ["USD 14.50", "USD", 1450n],
    ["Rs 250", "INR", 25000n],
    ["99999999999.99", "INR", 9999999999999n],
  ])("%j (%s) → %s", (input, currency, expected) => {
    expect(parseAmount(input, currency)).toBe(expected);
  });

  test.each([
    ["", "USD"],
    ["abc", "USD"],
    ["1.2.3", "USD"],
    ["12.999", "USD"],
    ["1.5", "JPY"],
    ["--5", "USD"],
    [".", "USD"],
    ["1e3", "USD"],
  ])("%j (%s) is rejected", (input, currency) => {
    expect(parseAmount(input, currency)).toBeNull();
  });

  test("0.1 + 0.2 is exactly 0.3 (no float drift)", () => {
    expect(parseAmount("0.1", "USD")! + parseAmount("0.2", "USD")!).toBe(parseAmount("0.3", "USD"));
  });
});

describe("formatMoney", () => {
  test("Indian grouping (lakh / crore) for INR", () => {
    expect(formatMoney(12500000n, "INR")).toBe("₹1,25,000.00");
    expect(formatMoney(1000000000n, "INR")).toBe("₹1,00,00,000.00");
    expect(formatMoney(4000n, "INR")).toBe("₹40.00");
    expect(formatMoney(99999n, "INR")).toBe("₹999.99");
  });

  test("US grouping for USD", () => {
    expect(formatMoney(12500000n, "USD")).toBe("$125,000.00");
    expect(formatMoney(1299n, "USD")).toBe("$12.99");
    expect(formatMoney(5n, "USD")).toBe("$0.05");
    expect(formatMoney(0n, "USD")).toBe("$0.00");
  });

  test("signs", () => {
    expect(formatMoney(-1250n, "USD")).toBe("−$12.50");
    expect(formatMoney(1250n, "USD", { sign: "always" })).toBe("+$12.50");
    expect(formatMoney(-1250n, "USD", { sign: "always" })).toBe("−$12.50");
    expect(formatMoney(0n, "USD", { sign: "always" })).toBe("$0.00");
    expect(formatMoney(-1250n, "USD", { sign: "never" })).toBe("$12.50");
  });

  test("options and other currencies", () => {
    expect(formatMoney(1200n, "USD", { trimZeros: true })).toBe("$12");
    expect(formatMoney(1250n, "USD", { trimZeros: true })).toBe("$12.50");
    expect(formatMoney(1250n, "USD", { bare: true })).toBe("12.50");
    expect(formatMoney(1234n, "JPY")).toBe("¥1,234");
    expect(formatMoney(1234n, "XYZ")).toBe("XYZ 12.34");
  });

  test("amounts beyond Number.MAX_SAFE_INTEGER stay exact", () => {
    expect(formatMoney(900719925474099312n, "USD")).toBe("$9,007,199,254,740,993.12");
  });

  test("toDecimalString", () => {
    expect(toDecimalString(-123450n, "USD")).toBe("-1234.50");
    expect(toDecimalString(7n, "USD")).toBe("0.07");
    expect(toDecimalString(1234n, "JPY")).toBe("1234");
  });
});

describe("banker's rounding", () => {
  test.each([
    [5n, 10n, 0n], // 0.5 → 0
    [15n, 10n, 2n], // 1.5 → 2
    [25n, 10n, 2n], // 2.5 → 2
    [35n, 10n, 4n], // 3.5 → 4
    [24n, 10n, 2n],
    [26n, 10n, 3n],
    [-5n, 10n, 0n],
    [-15n, 10n, -2n],
    [-25n, 10n, -2n],
    [-26n, 10n, -3n],
    [0n, 7n, 0n],
  ])("%s / %s → %s", (n, d, expected) => {
    expect(divRoundHalfEven(n, d)).toBe(expected);
  });

  test("rejects a non-positive denominator", () => {
    expect(() => divRoundHalfEven(1n, 0n)).toThrow();
  });
});

describe("currency conversion", () => {
  test("same currency is the identity", () => {
    expect(convert(1234n, "USD", "USD", "83.5")).toBe(1234n);
  });

  test("USD → INR and back", () => {
    expect(convert(10000n, "USD", "INR", "83.4512")).toBe(834512n); // $100 → ₹8,345.12
    expect(convert(834512n, "INR", "USD", invertRate("83.4512"))).toBe(10000n);
  });

  test("ties round to even, in both directions", () => {
    expect(convert(1n, "USD", "INR", "82.5")).toBe(82n); // 82.5 paise → 82
    expect(convert(1n, "USD", "INR", "83.5")).toBe(84n); // 83.5 paise → 84
    expect(convert(-1n, "USD", "INR", "82.5")).toBe(-82n);
    expect(convert(-1n, "USD", "INR", "83.5")).toBe(-84n);
  });

  test("tiny rupee amounts convert to zero cents rather than garbage", () => {
    expect(convert(40n, "INR", "USD", "0.0119831")).toBe(0n); // ₹0.40
    expect(convert(4000n, "INR", "USD", "0.0119831")).toBe(48n); // ₹40 → $0.48
  });

  test("zero-decimal currencies", () => {
    expect(convert(1000n, "USD", "JPY", "151.37")).toBe(1514n); // $10 → ¥1,514 (1513.7)
    expect(convert(1514n, "JPY", "USD", "0.0066")).toBe(999n); // 9.9924 → $9.99
  });

  test("rates keep ten decimal places", () => {
    expect(parseRate("0.0119831234")).toBe(119831234n);
    expect(parseRate("83")).toBe(830000000000n);
    expect(parseRate(83.25)).toBe(832500000000n);
    expect(() => parseRate("abc")).toThrow();
    expect(() => parseRate("-1")).toThrow();
  });

  test("large remittances stay exact", () => {
    // ₹25,00,000.00 at 0.0119760479 USD per INR
    expect(convert(250000000n, "INR", "USD", "0.0119760479")).toBe(2994012n);
  });
});

describe("effective rate of a cross-currency transfer", () => {
  test("USD received ÷ INR sent, all-in", () => {
    // Sent ₹8,50,000.00, received $10,000.00
    expect(effectiveRate(-85000000n, "INR", 1000000n, "USD")).toBe("0.0117647059");
    expect(effectiveRate(1000000n, "USD", 85000000n, "INR")).toBe("85.0000000000");
  });

  test("works across different decimal counts", () => {
    expect(effectiveRate(10000n, "USD", 15137n, "JPY")).toBe("151.3700000000");
  });

  test("zero sent is an error", () => {
    expect(() => effectiveRate(0n, "INR", 1n, "USD")).toThrow();
  });
});

describe("helpers", () => {
  test("sum of bigints", () => {
    expect(sum([1n, -2n, 300n])).toBe(299n);
    expect(sum([])).toBe(0n);
  });
  test("percent with one decimal", () => {
    expect(percent(1n, 3n)).toBe(33.3);
    expect(percent(-50n, 200n)).toBe(25);
    expect(percent(5n, 0n)).toBe(0);
  });
});

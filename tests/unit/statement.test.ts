import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parseCsv, toCsv } from "@/lib/csv";
import {
  applyMapping,
  detectDateFormat,
  detectProfile,
  isDuplicate,
  parseCsvStatement,
  parseOfx,
  parsePdfLines,
  parseStatementAmount,
  parseStatementDate,
  payeeFromDescription,
  rowKeys,
  similarText,
} from "@/lib/statement";

const fixture = (name: string) => readFileSync(`tests/fixtures/${name}`, "utf8");
const compact = (name: string, currency: string) => {
  const { profile, parsed } = parseCsvStatement(fixture(name), currency);
  return {
    bank: profile?.id,
    skipped: parsed?.skipped,
    rows: parsed?.rows.map((r) => [r.date, r.amount, r.description]),
  };
};

describe("CSV reader", () => {
  test("quotes, escaped quotes, commas and newlines inside fields, BOM, blank lines", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n"multi\nline",2\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
      ["multi\nline", "2"],
    ]);
  });
  test("detects semicolon and tab delimiters", () => {
    expect(parseCsv("a;b\n1;2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseCsv("a\tb\n1\t2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
  test("writing escapes values and neutralises spreadsheet formulas", () => {
    expect(
      toCsv(
        ["a", "b"],
        [
          ["x, y", 'q"t'],
          ["=SUM(A1)", -12.5],
          [null, "@cmd"],
        ],
      ),
    ).toBe('a,b\r\n"x, y","q""t"\r\n\'=SUM(A1),-12.5\r\n,\'@cmd\r\n');
  });
});

describe("Indian bank statements", () => {
  test("HDFC: preamble lines, DD/MM/YY dates, debit/credit columns, quoted narration", () => {
    expect(compact("hdfc.csv", "INR")).toEqual({
      bank: "hdfc",
      skipped: 0,
      rows: [
        ["2027-01-03", -42000n, "UPI-SWIGGY-swiggy@icici-ICIC0000001-700312345678-dinner"],
        ["2027-01-05", 5000000n, "NEFT CR-SBIN0001234-RAMESH KARRI-TEST USER-SBINN27005123456"],
        ["2027-01-13", -125050n, "POS 416021XXXXXX1234 BIG BAZAAR, HYD"],
        ["2027-01-31", 31200n, "INTEREST PAID TILL 31-JAN-2027"],
      ],
    });
  });

  test("SBI: dates with month names, empty debit/credit cells, Indian grouping", () => {
    const out = compact("sbi.csv", "INR");
    expect(out.bank).toBe("sbi");
    expect(out.rows?.map((r) => [r[0], r[1]])).toEqual([
      ["2027-01-01", -4000n],
      ["2027-01-14", 2500000n],
      ["2027-02-28", -200000n],
    ]);
  });

  test("ICICI: uses the transaction date, not the value date", () => {
    const out = compact("icici.csv", "INR");
    expect(out.bank).toBe("icici");
    expect(out.rows?.map((r) => [r[0], r[1]])).toEqual([
      ["2027-01-15", -38500n],
      ["2027-01-21", -29900n],
      ["2027-01-31", 41000n],
    ]);
  });

  test("Kotak: unsigned amount with a Dr/Cr column", () => {
    expect(compact("kotak.csv", "INR")).toEqual({
      bank: "kotak",
      skipped: 0,
      rows: [
        ["2027-01-02", -18000n, "UPI/OLA/700212345678/Ride"],
        ["2027-01-10", 4500000n, "NEFT SALARY ACME LTD"],
      ],
    });
  });
});

describe("US bank statements", () => {
  test("Chase: signed amounts, MM/DD/YYYY", () => {
    expect(compact("chase.csv", "USD")).toEqual({
      bank: "chase",
      skipped: 0,
      rows: [
        ["2027-01-15", -6012n, "SAFEWAY #1234 BALTIMORE MD"],
        ["2027-01-08", 48000n, "JOHNS HOPKINS UNIV PAYROLL PPD ID: 1234567890"],
        ["2027-01-05", -8640n, "BGE ONLINE PMT"],
      ],
    });
  });

  test("Bank of America: summary block before the header; the balance line is skipped", () => {
    const out = compact("bofa.csv", "USD");
    expect(out.bank).toBe("bofa");
    expect(out.skipped).toBe(1);
    expect(out.rows?.map((r) => [r[0], r[1]])).toEqual([
      ["2027-01-04", -1450n],
      ["2027-01-09", 2500n],
      ["2027-01-11", -3218n],
    ]);
  });

  test("Capital One: ISO dates, separate debit and credit columns", () => {
    const out = compact("capitalone.csv", "USD");
    expect(out.bank).toBe("capitalone");
    expect(out.rows?.map((r) => [r[0], r[1]])).toEqual([
      ["2027-01-12", -1299n],
      ["2027-01-20", 15000n],
      ["2027-01-25", -2399n],
    ]);
  });

  test("Discover: positive numbers are charges, so the sign is flipped", () => {
    const out = compact("discover.csv", "USD");
    expect(out.bank).toBe("discover");
    expect(out.rows?.map((r) => [r[0], r[1]])).toEqual([
      ["2027-01-18", -1185n],
      ["2027-01-22", 20000n],
    ]);
  });
});

describe("unknown layouts", () => {
  test("columns are guessed from their names and the date order from the data", () => {
    const text =
      "Booking Date,Payee Name,Amount (EUR)\n13/02/2027,Bakery,-4.50\n01/03/2027,Refund,10.00\n";
    const { profile, mapping, parsed } = parseCsvStatement(text, "EUR");
    expect(profile).toBeNull();
    expect(mapping).toEqual({
      date: "Booking Date",
      description: "Payee Name",
      amount: "Amount (EUR)",
      dateFormat: "DMY",
    });
    expect(parsed?.rows.map((r) => [r.date, r.amount])).toEqual([
      ["2027-02-13", -450n],
      ["2027-03-01", 1000n],
    ]);
  });

  test("ambiguous dates fall back to the account's country convention", () => {
    const text = "Date,Details,Money Out,Money In\n03/04/2027,Shop,5.00,\n";
    expect(parseCsvStatement(text, "INR").parsed?.rows[0].date).toBe("2027-04-03");
    expect(parseCsvStatement(text, "USD").parsed?.rows[0].date).toBe("2027-03-04");
  });

  test("a file with no recognisable columns gives no mapping instead of garbage", () => {
    const out = parseCsvStatement("foo,bar\n1,2\n", "USD");
    expect(out.mapping).toBeNull();
    expect(out.parsed).toBeNull();
  });

  test("an explicit mapping overrides detection, and missing columns are an error", () => {
    const raw = parseCsv(fixture("chase.csv"));
    const custom = {
      date: "Posting Date",
      description: "Type",
      amount: "Amount",
      dateFormat: "MDY" as const,
    };
    expect(applyMapping(raw, custom, "USD").rows[0].description).toBe("DEBIT_CARD");
    expect(() => applyMapping(raw, { ...custom, amount: "Nope" }, "USD")).toThrow(
      "expected columns",
    );
    expect(detectProfile(raw)?.id).toBe("chase");
  });
});

describe("dates and amounts", () => {
  test.each([
    ["03/01/27", "DMY", "2027-01-03"],
    ["03/01/2027", "MDY", "2027-03-01"],
    ["3-1-2027", "DMY", "2027-01-03"],
    ["2027-01-03", "MDY", "2027-01-03"],
    ["2027/01/03", "DMY", "2027-01-03"],
    ["1 Jan 2027", "DMY", "2027-01-01"],
    ["01-Jan-27", "DMY", "2027-01-01"],
    ["15 September 2027", "MDY", "2027-09-15"],
    ["Jan 5, 2027", "MDY", "2027-01-05"],
    ["03/01/2027 14:32:10", "DMY", "2027-01-03"],
  ] as const)("%s (%s) → %s", (raw, format, expected) => {
    expect(parseStatementDate(raw, format)).toBe(expected);
  });

  test.each(["", "Total", "31/02/2027", "13/13/2027", "32 Jan 2027", "1 Foo 2027"])(
    "%j is not a date",
    (raw) => {
      expect(parseStatementDate(raw, "DMY")).toBeNull();
    },
  );

  test("date order detection", () => {
    expect(detectDateFormat(["03/01/2027", "13/01/2027"])).toBe("DMY");
    expect(detectDateFormat(["03/01/2027", "01/13/2027"])).toBe("MDY");
    expect(detectDateFormat(["2027-01-13"])).toBe("YMD");
    expect(detectDateFormat(["03/01/2027", "04/05/2027"])).toBeNull();
    expect(detectDateFormat(["13/01/2027", "01/13/2027"])).toBeNull();
  });

  test.each([
    ["1,25,000.50", "INR", 12500050n],
    ["(12.00)", "USD", -1200n],
    ["45.00 Dr", "INR", -4500n],
    ["₹ 300 CR", "INR", 30000n],
    ["-9.99", "USD", -999n],
    ["$1,234.00", "USD", 123400n],
    ["0.00", "USD", 0n],
  ])("amount %j → %s", (raw, currency, expected) => {
    expect(parseStatementAmount(raw, currency)).toBe(expected);
  });

  test("blank or junk amounts are null", () => {
    for (const raw of ["", "-", "--", "n/a"]) expect(parseStatementAmount(raw, "USD")).toBeNull();
  });
});

describe("OFX and PDF", () => {
  test("OFX: reads STMTTRN entries, joins name and memo, skips broken ones", () => {
    const out = parseOfx(fixture("sample.ofx"), "USD");
    expect(out.skipped).toBe(1);
    expect(out.rows.map((r) => [r.date, r.amount, r.description])).toEqual([
      ["2027-01-15", -6012n, "SAFEWAY #1234 BALTIMORE MD"],
      ["2027-01-08", 48000n, "JHU PAYROLL & BENEFITS"],
    ]);
  });

  test("PDF text (experimental): date … description … amount [balance]", () => {
    const lines = [
      "Statement of account for January 2027",
      "03/01/2027 UPI SWIGGY DINNER 420.00 84,580.00",
      "05/01/2027 NEFT SALARY ACME 50,000.00 CR 1,34,580.00",
      "13 Jan 2027 BIG BAZAAR HYD 1,250.50",
      "Page 1 of 3",
      "15/01/2027 Refund from Amazon 299.00",
    ];
    expect(
      parsePdfLines(lines, "INR", "DMY").rows.map((r) => [r.date, r.amount, r.description]),
    ).toEqual([
      ["2027-01-03", -42000n, "UPI SWIGGY DINNER"],
      ["2027-01-05", 5000000n, "NEFT SALARY ACME"],
      ["2027-01-13", -125050n, "BIG BAZAAR HYD"],
      ["2027-01-15", 29900n, "Refund from Amazon"],
    ]);
  });
});

describe("duplicate detection", () => {
  const existing = [
    { date: "2027-01-15", amount: -6012n, text: "Safeway" },
    { date: "2027-01-08", amount: 48000n, text: "JHU Payroll" },
    { date: "2027-01-20", amount: -500n, text: "" },
  ];
  const row = (date: string, amount: bigint, description: string) => ({
    date,
    amount,
    description,
  });

  test("same amount, within two days, similar text", () => {
    expect(isDuplicate(row("2027-01-15", -6012n, "SAFEWAY #1234 BALTIMORE MD"), existing)).toBe(
      true,
    );
    expect(isDuplicate(row("2027-01-17", -6012n, "SAFEWAY #1234"), existing)).toBe(true);
    expect(isDuplicate(row("2027-01-13", -6012n, "SAFEWAY #1234"), existing)).toBe(true);
    expect(isDuplicate(row("2027-01-09", 48000n, "JOHNS HOPKINS UNIV PAYROLL"), existing)).toBe(
      true,
    );
  });

  test("not a duplicate when the date, amount or payee differs", () => {
    expect(isDuplicate(row("2027-01-18", -6012n, "SAFEWAY #1234"), existing)).toBe(false);
    expect(isDuplicate(row("2027-01-15", -6013n, "SAFEWAY #1234"), existing)).toBe(false);
    expect(isDuplicate(row("2027-01-15", 6012n, "SAFEWAY #1234"), existing)).toBe(false);
    expect(isDuplicate(row("2027-01-15", -6012n, "TARGET T-1234"), existing)).toBe(false);
  });

  test("an entry logged without a payee matches on amount and date alone", () => {
    expect(isDuplicate(row("2027-01-21", -500n, "ANY COFFEE SHOP"), existing)).toBe(true);
  });

  test("text similarity", () => {
    expect(similarText("Trader Joe's", "CHECKCARD 0110 TRADER JOE S #123")).toBe(true);
    expect(similarText("Uber", "UBER *TRIP HELP.UBER.COM")).toBe(true);
    expect(similarText("Uber", "LYFT RIDE")).toBe(false);
  });

  test("row keys are stable across re-imports and distinguish identical rows", () => {
    const rows = [
      row("2027-01-05", -400n, "Coffee"),
      row("2027-01-05", -400n, "COFFEE"),
      row("2027-01-06", -400n, "Coffee"),
    ];
    const keys = rowKeys(rows);
    expect(new Set(keys).size).toBe(3);
    expect(keys[0].endsWith("|1")).toBe(true);
    expect(keys[1].endsWith("|2")).toBe(true);
    expect(rowKeys(rows)).toEqual(keys);
  });
});

describe("payee from a bank description", () => {
  test.each([
    ["UPI-SWIGGY-swiggy@icici-ICIC0000001-700312345678-dinner", "SWIGGY"],
    ["POS 416021XXXXXX1234 BIG BAZAAR, HYD", "BIG BAZAAR, HYD"],
    ["SAFEWAY #1234 BALTIMORE MD", "SAFEWAY 1234 BALTIMORE MD"],
    ["NEFT SALARY ACME LTD", "SALARY ACME LTD"],
    ["12345678901234", "12345678901234"],
  ])("%s → %s", (description, expected) => {
    expect(payeeFromDescription(description)).toBe(expected);
  });
});

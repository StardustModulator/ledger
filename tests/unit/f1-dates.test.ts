import { describe, expect, test } from "vitest";
import { nextDayOfMonth, utilisationBand, utilisationBps } from "@/lib/f1/credit";
import { daysInUs, exemptCounter, yearsPresent } from "@/lib/f1/presence";
import {
  DEFAULT_RULES,
  DEFAULTS_VERIFIED,
  formatBps,
  isRuleStale,
  parsePercentToBps,
  resolveRules,
  RULE_INFO,
  RULE_KEYS,
  RULE_SCHEMAS,
  staleRules,
} from "@/lib/f1/rules";
import { filingDeadline, TAX_CSV_HEADERS, taxCsvRows, type TaxPack } from "@/lib/f1/tax";
import { sumStubs } from "@/lib/f1/paystub";
import {
  cptEligibleOn,
  docStatus,
  fundingDocumentStale,
  optWindow,
  travelSignature,
} from "@/lib/f1/timeline";
import { billStatus, defaultTermLines, totalOutstanding } from "@/lib/f1/tuition";

const timing = DEFAULT_RULES.timing;

describe("days in the US", () => {
  test("arrival and departure days both count", () => {
    expect(daysInUs([{ dateIn: "2026-08-15", dateOut: "2026-08-15" }], 2026, "2026-11-23")).toBe(1);
    // 17 (Aug) + 30 + 31 + 30 + 20 (Dec)
    expect(daysInUs([{ dateIn: "2026-08-15", dateOut: "2026-12-20" }], 2026, "2027-02-01")).toBe(
      128,
    );
  });

  test("a stay across New Year is split between the two years", () => {
    const stays = [{ dateIn: "2026-12-28", dateOut: "2027-01-05" }];
    expect(daysInUs(stays, 2026, "2027-06-01")).toBe(4);
    expect(daysInUs(stays, 2027, "2027-06-01")).toBe(5);
    expect(daysInUs(stays, 2025, "2027-06-01")).toBe(0);
    expect(daysInUs(stays, 2028, "2027-06-01")).toBe(0);
  });

  test("31 December and 1 January land in the right year", () => {
    expect(daysInUs([{ dateIn: "2026-12-31", dateOut: "2026-12-31" }], 2026, "2027-06-01")).toBe(1);
    expect(daysInUs([{ dateIn: "2026-12-31", dateOut: "2026-12-31" }], 2027, "2027-06-01")).toBe(0);
    expect(daysInUs([{ dateIn: "2027-01-01", dateOut: "2027-01-01" }], 2027, "2027-06-01")).toBe(1);
  });

  test("an open-ended stay runs up to and including today", () => {
    const stays = [{ dateIn: "2026-08-15", dateOut: null }];
    // 17 + 30 + 31 + 23
    expect(daysInUs(stays, 2026, "2026-11-23")).toBe(101);
    expect(daysInUs(stays, 2027, "2026-11-23")).toBe(0);
    // Looking back at a finished year: the whole rest of it.
    expect(daysInUs(stays, 2026, "2027-03-01")).toBe(139);
    expect(daysInUs(stays, 2027, "2027-03-01")).toBe(60);
  });

  test("a full year, leap year included", () => {
    const stays = [{ dateIn: "2027-06-01", dateOut: null }];
    expect(daysInUs(stays, 2028, "2030-01-01")).toBe(366);
    expect(daysInUs(stays, 2029, "2030-01-01")).toBe(365);
  });

  test("leaving and coming back on the same day counts that day once", () => {
    const stays = [
      { dateIn: "2027-01-01", dateOut: "2027-01-10" },
      { dateIn: "2027-01-10", dateOut: "2027-01-20" },
    ];
    expect(daysInUs(stays, 2027, "2027-06-01")).toBe(20);
  });

  test("overlapping or out-of-order entries are not double counted", () => {
    const stays = [
      { dateIn: "2027-03-10", dateOut: "2027-03-20" },
      { dateIn: "2027-01-01", dateOut: "2027-01-05" },
      { dateIn: "2027-03-15", dateOut: "2027-03-25" },
    ];
    expect(daysInUs(stays, 2027, "2027-06-01")).toBe(5 + 16);
    expect(daysInUs([], 2027, "2027-06-01")).toBe(0);
  });
});

describe("exempt-individual counter", () => {
  test("any presence in a calendar year counts the whole year", () => {
    expect(yearsPresent([{ dateIn: "2026-12-31", dateOut: "2027-01-01" }], "2027-06-01")).toEqual([
      2026, 2027,
    ]);
  });

  test("arriving in August 2026: exempt for 2026–2030", () => {
    const counter = exemptCounter([{ dateIn: "2026-08-15", dateOut: null }], "2026-11-23")!;
    expect(counter.yearsCounted).toEqual([2026]);
    expect(counter.lastExemptYear).toBe(2030);
    expect(counter.projected).toBe(true);
  });

  test("a year spent entirely outside the US doesn't count", () => {
    const stays = [
      { dateIn: "2026-08-15", dateOut: "2026-12-20" },
      { dateIn: "2028-01-10", dateOut: null },
    ];
    const counter = exemptCounter(stays, "2028-02-01")!;
    expect(counter.yearsCounted).toEqual([2026, 2028]);
    // 2029, 2030, 2031 still to come.
    expect(counter.lastExemptYear).toBe(2031);
  });

  test("after five counted years the answer is final", () => {
    const counter = exemptCounter([{ dateIn: "2026-08-15", dateOut: null }], "2032-05-01")!;
    expect(counter.yearsCounted).toEqual([2026, 2027, 2028, 2029, 2030]);
    expect(counter.lastExemptYear).toBe(2030);
    expect(counter.projected).toBe(false);
  });

  test("nothing logged → no answer", () => {
    expect(exemptCounter([], "2026-11-23")).toBeNull();
  });
});

describe("CPT, OPT and travel signature dates", () => {
  test("CPT: one academic year after the programme starts", () => {
    expect(cptEligibleOn("2026-08-24", timing)).toBe("2027-05-24");
    expect(cptEligibleOn("2026-08-24", { ...timing, cptWaitMonths: 12 })).toBe("2027-08-24");
    // Month-end clamps instead of spilling over.
    expect(cptEligibleOn("2026-05-31", timing)).toBe("2027-02-28");
  });

  test("OPT: from 90 days before to 60 days after the programme end", () => {
    const window = optWindow("2028-05-20", timing, "2028-01-01");
    expect(window.opens).toBe("2028-02-20");
    expect(window.closes).toBe("2028-07-19");
    expect(window.state).toBe("upcoming");
    expect(optWindow("2028-05-20", timing, "2028-02-19").state).toBe("upcoming");
    expect(optWindow("2028-05-20", timing, "2028-02-20").state).toBe("open");
    expect(optWindow("2028-05-20", timing, "2028-07-19").state).toBe("open");
    expect(optWindow("2028-05-20", timing, "2028-07-20").state).toBe("closed");
  });

  test("travel signature goes stale after 12 months", () => {
    expect(travelSignature("2026-08-01", timing, "2027-08-01")).toEqual({
      validUntil: "2027-08-01",
      stale: false,
    });
    expect(travelSignature("2026-08-01", timing, "2027-08-02").stale).toBe(true);
  });

  test("funding documents older than six months need refreshing", () => {
    expect(fundingDocumentStale("2026-05-23", timing, "2026-11-23")).toBe(false);
    expect(fundingDocumentStale("2026-05-22", timing, "2026-11-23")).toBe(true);
  });

  test("document status chips", () => {
    expect(docStatus(null, 90, "2026-11-23")).toBe("no_expiry");
    expect(docStatus("2026-11-22", 90, "2026-11-23")).toBe("expired");
    // Still valid on the expiry day itself.
    expect(docStatus("2026-11-23", 90, "2026-11-23")).toBe("due_soon");
    expect(docStatus("2027-02-21", 90, "2026-11-23")).toBe("due_soon");
    expect(docStatus("2027-02-22", 90, "2026-11-23")).toBe("ok");
  });
});

describe("rules config", () => {
  test("defaults match the spec and pass their own validation", () => {
    for (const key of RULE_KEYS) {
      expect(RULE_SCHEMAS[key].safeParse(DEFAULT_RULES[key]).success).toBe(true);
      // Every field of every rule is editable on the rules page.
      expect(RULE_INFO[key].fields.map((f) => f.name).sort()).toEqual(
        Object.keys(DEFAULT_RULES[key]).sort(),
      );
    }
    expect(DEFAULT_RULES.lrsCeiling.usdCents).toBe(25_000_000);
    expect(DEFAULT_RULES.tcsThreshold.inrPaise).toBe(100_000_000);
    expect(DEFAULT_RULES.workHours).toEqual({ weeklyCap: 20, warnAt: 18 });
    expect(DEFAULT_RULES.standardDeduction).toEqual({ taxYear: 2026, usdCents: 1_610_000 });
    expect(DEFAULT_RULES.salesTax.bps).toBe(600);
    expect(DEFAULT_RULES.tuition.tuitionCents).toBe(3_433_500);
    expect(DEFAULTS_VERIFIED).toBe("2026-11-23");
  });

  test("a rule is flagged once it is more than 12 months old", () => {
    expect(isRuleStale("2026-11-23", "2026-11-23")).toBe(false);
    expect(isRuleStale("2026-11-23", "2027-11-23")).toBe(false);
    expect(isRuleStale("2026-11-23", "2027-11-24")).toBe(true);
    // 29 Feb + 12 months clamps to 28 Feb.
    expect(isRuleStale("2028-02-29", "2029-02-28")).toBe(false);
    expect(isRuleStale("2028-02-29", "2029-03-01")).toBe(true);
  });

  test("stored rows override defaults; bad or unknown rows fall back", () => {
    const { rules, entries } = resolveRules([
      {
        key: "workHours",
        value: { weeklyCap: 24, warnAt: 20 },
        sourceNote: "mine",
        lastVerified: "2025-01-01",
      },
      { key: "salesTax", value: { bps: "six" }, sourceNote: "broken", lastVerified: "2025-01-01" },
      {
        key: "tcsRates",
        value: { otherBps: 2000 },
        sourceNote: "partial",
        lastVerified: "2025-01-01",
      },
      { key: "somethingElse", value: 1, sourceNote: "", lastVerified: "2020-01-01" },
    ]);
    expect(rules.workHours).toEqual({ weeklyCap: 24, warnAt: 20 });
    expect(rules.salesTax).toEqual(DEFAULT_RULES.salesTax);
    expect(rules.tcsRates).toEqual(DEFAULT_RULES.tcsRates);
    expect(entries).toHaveLength(RULE_KEYS.length);
    const work = entries.find((e) => e.key === "workHours")!;
    expect(work.isDefault).toBe(false);
    expect(work.sourceNote).toBe("mine");
    expect(entries.find((e) => e.key === "salesTax")!.isDefault).toBe(true);
    expect(staleRules(entries, "2026-11-23").map((e) => e.key)).toEqual(["workHours"]);
    // Defaults were never mutated.
    expect(DEFAULT_RULES.workHours).toEqual({ weeklyCap: 20, warnAt: 18 });
  });

  test("a warning level above the cap is rejected", () => {
    expect(RULE_SCHEMAS.workHours.safeParse({ weeklyCap: 20, warnAt: 21 }).success).toBe(false);
  });

  test("percentages are basis points", () => {
    expect(parsePercentToBps("2")).toBe(200);
    expect(parsePercentToBps("0.5")).toBe(50);
    expect(parsePercentToBps("12.25%")).toBe(1225);
    expect(parsePercentToBps("1.234")).toBeNull();
    expect(parsePercentToBps("two")).toBeNull();
    expect(formatBps(200)).toBe("2%");
    expect(formatBps(50)).toBe("0.5%");
    expect(formatBps(1225)).toBe("12.25%");
    expect(formatBps(-118n)).toBe("−1.18%");
    expect(formatBps(0)).toBe("0%");
  });
});

describe("tuition", () => {
  test("term lines come from the rules", () => {
    const first = defaultTermLines(DEFAULT_RULES.tuition, {
      matriculation: true,
      healthInsurance: true,
    });
    expect(first).toEqual([
      { item: "Tuition", amount: 3_433_500n },
      { item: "Non-resident fee", amount: 343_400n },
      { item: "Matriculation fee", amount: 50_000n },
      { item: "Student health insurance", amount: 329_200n },
    ]);
    const later = defaultTermLines(DEFAULT_RULES.tuition, {
      matriculation: false,
      healthInsurance: false,
    });
    expect(later.map((l) => l.item)).toEqual(["Tuition", "Non-resident fee"]);
  });

  test("outstanding balance and due-soon highlighting", () => {
    const today = "2026-11-23";
    const bills = [
      { amount: 3_433_500n, paidAmount: 3_000_000n, dueDate: "2026-12-01" },
      { amount: 343_400n, paidAmount: 343_400n, dueDate: "2026-11-01" },
      { amount: 50_000n, paidAmount: 0n, dueDate: "2026-11-20" },
      { amount: 10_000n, paidAmount: 20_000n, dueDate: null },
      { amount: 5_000n, paidAmount: 0n, dueDate: "2027-01-15" },
      { amount: 5_000n, paidAmount: 0n, dueDate: null },
    ];
    expect(totalOutstanding(bills)).toBe(433_500n + 50_000n + 5_000n + 5_000n);
    expect(bills.map((b) => billStatus(b, today))).toEqual([
      "due_soon",
      "paid",
      "overdue",
      "paid",
      "open",
      "open",
    ]);
    expect(billStatus({ amount: 1n, paidAmount: 0n, dueDate: "2026-12-07" }, today)).toBe(
      "due_soon",
    );
    expect(billStatus({ amount: 1n, paidAmount: 0n, dueDate: "2026-12-08" }, today)).toBe("open");
    expect(billStatus({ amount: 1n, paidAmount: 0n, dueDate: today }, today)).toBe("due_soon");
  });
});

describe("credit builder", () => {
  test("utilisation and its bands", () => {
    expect(utilisationBps(4_500n, 50_000n)).toBe(900);
    expect(utilisationBand(900)).toBe("great");
    expect(utilisationBand(1000)).toBe("ok");
    expect(utilisationBand(2999)).toBe("ok");
    expect(utilisationBand(3000)).toBe("high");
    expect(utilisationBps(0n, 50_000n)).toBe(0);
    expect(utilisationBps(-100n, 50_000n)).toBe(0);
    expect(utilisationBps(100n, null)).toBeNull();
    expect(utilisationBps(100n, 0n)).toBeNull();
  });

  test("next statement / due date", () => {
    expect(nextDayOfMonth("2026-11-23", 25)).toBe("2026-11-25");
    expect(nextDayOfMonth("2026-11-23", 23)).toBe("2026-11-23");
    expect(nextDayOfMonth("2026-11-23", 5)).toBe("2026-12-05");
    expect(nextDayOfMonth("2026-12-28", 5)).toBe("2027-01-05");
    // Day 31 in a 30-day month and in February.
    expect(nextDayOfMonth("2026-11-23", 31)).toBe("2026-11-30");
    expect(nextDayOfMonth("2027-02-01", 31)).toBe("2027-02-28");
  });
});

describe("tax pack", () => {
  test("deadline: April 15 with wages, June 15 without", () => {
    expect(filingDeadline(2026, true)).toBe("2027-04-15");
    expect(filingDeadline(2026, false)).toBe("2027-06-15");
  });

  test("CSV rows carry income, withholding, days and the checklist", () => {
    const pack: TaxPack = {
      year: 2026,
      income: [
        { tag: "us_wages", usd: 420_000n },
        { tag: "family_support", usd: 1_000_000n },
      ],
      missingRates: 1,
      withholding: sumStubs([
        {
          gross: 420_000n,
          federalWh: 21_000n,
          stateWh: 9_000n,
          localWh: 0n,
          ficaSs: 26_040n,
          ficaMedicare: 0n,
          net: 363_960n,
        },
      ]),
      hadWages: true,
      deadline: "2027-04-15",
      daysInUs: 101,
      checked: ["form_8843"],
      standardDeduction: DEFAULT_RULES.standardDeduction,
      exempt: { yearsCounted: [2026], lastExemptYear: 2030, projected: true },
      indianInterest: [{ indianFy: "2026-27", inr: 1_234_500n }],
    };
    const rows = taxCsvRows(pack);
    expect(rows.every((r) => r.length === TAX_CSV_HEADERS.length)).toBe(true);
    const find = (item: string) => rows.find((r) => r[1] === item)!;
    expect(find("US wages").slice(2, 4)).toEqual(["4200.00", "USD"]);
    expect(find("Days in the US")[2]).toBe("101");
    expect(find("Federal tax withheld")[2]).toBe("210.00");
    expect(find("Social Security withheld")[4]).toMatch(/payroll/);
    expect(find("Medicare withheld")[4]).toBe("");
    expect(find("File Form 8843")[2]).toBe("done");
    expect(find("W-2 received")[2]).toBe("to do");
    expect(find("Interest income FY 2026-27").slice(2, 5)).toEqual([
      "12345.00",
      "INR",
      "₹12,345.00",
    ]);
    expect(find("Last exempt calendar year")[2]).toBe("2030");
    expect(find("Standard deduction (2026)")[2]).toBe("16100.00");
  });
});

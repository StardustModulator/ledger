import "../helpers/next-mocks";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";
import { getDb, schema } from "@/db";
import { DEFAULT_RULES, DEFAULTS_VERIFIED, RULE_KEYS } from "@/lib/f1/rules";
import { parseCsv } from "@/lib/csv";
import { UserError } from "@/server/action";
import { listCards, listCreditScores, saveCreditScore } from "@/server/data/f1/credit";
import {
  getF1Profile,
  listDocs,
  saveDoc,
  saveF1Profile,
  deleteDoc,
} from "@/server/data/f1/documents";
import { deleteFunding, loadI20Page, saveFunding } from "@/server/data/f1/i20";
import { listPaystubs, savePaystub } from "@/server/data/f1/paystubs";
import {
  deleteRemittance,
  listRemittances,
  loadRemittancePage,
  saveRemittance,
  type RemittanceForm,
} from "@/server/data/f1/remittances";
import {
  getRules,
  loadRuleEntries,
  markRuleVerified,
  saveRule,
  seedRulesConfig,
  staleRuleTitles,
} from "@/server/data/f1/rules";
import {
  getChecked,
  loadTaxPack,
  saveStay,
  setChecklistItem,
  taxPackCsv,
} from "@/server/data/f1/tax";
import { addTermFromDefaults, listTuitionBills, saveTuitionBill } from "@/server/data/f1/tuition";
import {
  deleteShift,
  loadWorkPage,
  saveAuthorization,
  saveShift,
  saveTerm,
} from "@/server/data/f1/work";
import { setManualRate } from "@/server/data/fx";
import { createTransaction } from "@/server/data/transactions";
import { account, categoryId, freshLedger } from "../helpers/fixtures";

const TODAY = "2026-11-23";

beforeEach(async () => {
  await freshLedger();
  await setManualRate("2026-04-01", "USD", "INR", "85");
});

const remittance = (over: Partial<RemittanceForm> = {}): RemittanceForm => ({
  date: "2026-06-10",
  remitterName: "Asha Rao",
  panLast4: "123f",
  purpose: "education",
  sourceOfFunds: "self",
  inrAmount: "8,60,000",
  usdAmount: "10,000",
  provider: "HDFC",
  feesInr: "500",
  gstInr: "90",
  tcsInr: "",
  midMarketRate: "",
  ...over,
});

describe("rules config", () => {
  test("defaults are seeded once, with the verified date, and re-seeding keeps edits", async () => {
    const db = await getDb();
    const rows = await db.select().from(schema.rulesConfig);
    expect(rows.map((r) => r.key).sort()).toEqual([...RULE_KEYS].sort());
    expect(rows.every((r) => r.lastVerified === DEFAULTS_VERIFIED && r.sourceNote !== "")).toBe(
      true,
    );
    expect(await getRules()).toEqual(DEFAULT_RULES);

    await saveRule(
      "workHours",
      { values: { weeklyCap: "24", warnAt: "20" }, sourceNote: "OIS email", markVerified: false },
      TODAY,
    );
    await seedRulesConfig();
    expect((await getRules()).workHours).toEqual({ weeklyCap: 24, warnAt: 20 });
    expect(await db.select().from(schema.rulesConfig)).toHaveLength(RULE_KEYS.length);
  });

  test("editing parses money and percentages; verified date only moves when asked", async () => {
    await saveRule(
      "tcsRates",
      {
        values: { educationLoanBps: "0", educationSelfBps: "5", medicalBps: "5", otherBps: "20" },
        sourceNote: "Budget 2027",
        markVerified: false,
      },
      "2027-02-01",
    );
    await saveRule(
      "tcsThreshold",
      { values: { inrPaise: "7,00,000" }, sourceNote: "Budget 2027", markVerified: true },
      "2027-02-01",
    );
    const { rules, entries } = await loadRuleEntries();
    expect(rules.tcsRates.educationSelfBps).toBe(500);
    expect(rules.tcsThreshold.inrPaise).toBe(70_000_000);
    expect(entries.find((e) => e.key === "tcsRates")!.lastVerified).toBe(DEFAULTS_VERIFIED);
    expect(entries.find((e) => e.key === "tcsThreshold")!.lastVerified).toBe("2027-02-01");
    expect(entries.find((e) => e.key === "tcsThreshold")!.sourceNote).toBe("Budget 2027");
  });

  test("invalid edits are refused with a readable message", async () => {
    const save = (values: Record<string, string>) =>
      saveRule("workHours", { values, sourceNote: "", markVerified: false }, TODAY);
    await expect(save({ weeklyCap: "twenty", warnAt: "18" })).rejects.toThrow(UserError);
    await expect(save({ weeklyCap: "20", warnAt: "25" })).rejects.toThrow(/warning/);
    await expect(
      saveRule("nope", { values: {}, sourceNote: "", markVerified: false }, TODAY),
    ).rejects.toThrow(UserError);
    expect((await getRules()).workHours).toEqual(DEFAULT_RULES.workHours);
  });

  test("rules older than 12 months are flagged until marked verified", async () => {
    expect(await staleRuleTitles("2027-11-23")).toEqual([]);
    const stale = await staleRuleTitles("2027-11-24");
    expect(stale).toHaveLength(RULE_KEYS.length);
    expect(stale).toContain("LRS ceiling");
    await markRuleVerified("lrsCeiling", "2027-11-24");
    expect(await staleRuleTitles("2027-11-24")).not.toContain("LRS ceiling");
    expect((await getRules()).lrsCeiling).toEqual(DEFAULT_RULES.lrsCeiling);
  });

  test("a corrupted stored value falls back to the default", async () => {
    const db = await getDb();
    await db
      .update(schema.rulesConfig)
      .set({ value: { weeklyCap: "lots" } })
      .where(eq(schema.rulesConfig.key, "workHours"));
    expect((await getRules()).workHours).toEqual(DEFAULT_RULES.workHours);
  });
});

describe("remittances", () => {
  test("create → list with effective rate, cost and FY; mid-market prefilled from the rate book", async () => {
    const id = await saveRemittance(null, remittance());
    const [r] = await listRemittances();
    expect(r.id).toBe(id);
    expect(r.inrAmount).toBe(86_000_000n);
    expect(r.usdAmount).toBe(1_000_000n);
    expect(r.indianFy).toBe("2026-27");
    expect(r.panLast4).toBe("123F");
    // 10,000 USD ÷ 8,60,000 INR
    expect(r.effectiveRate).toBe("0.0116279070");
    expect(r.midMarketRate).toBe("85.0000000000");
    expect(r.cost).toEqual({ midMarketInr: 85_000_000n, costInr: 1_059_000n, costBps: 125n });
    expect(r.estimatedTcsInr).toBe(0n);
  });

  test("PAN last-4 is encrypted at rest and only ever four characters", async () => {
    const id = await saveRemittance(null, remittance({ panLast4: "9Z8Y" }));
    const db = await getDb();
    const [row] = await db.select().from(schema.remittance).where(eq(schema.remittance.id, id));
    expect(row.remitterPanLast4Enc).toMatch(/^v1:/);
    expect(row.remitterPanLast4Enc).not.toContain("9Z8Y");
    expect(Object.values(row).map(String).join("|")).not.toContain("9Z8Y");
    await expect(saveRemittance(null, remittance({ panLast4: "ABCDE1234F" }))).rejects.toThrow(
      /last 4/,
    );
    await expect(saveRemittance(null, remittance({ panLast4: "12-4" }))).rejects.toThrow(UserError);
    const noPan = await saveRemittance(null, remittance({ panLast4: "" }));
    const [blank] = await db
      .select()
      .from(schema.remittance)
      .where(eq(schema.remittance.id, noPan));
    expect(blank.remitterPanLast4Enc).toBeNull();
  });

  test("summary per remitter per FY: cumulative threshold, LRS, TCS to claim", async () => {
    await saveRemittance(
      null,
      remittance({
        date: "2026-05-01",
        purpose: "education",
        sourceOfFunds: "loan",
        inrAmount: "8,00,000",
        usdAmount: "9,400",
      }),
    );
    await saveRemittance(
      null,
      remittance({
        date: "2026-08-01",
        purpose: "maintenance",
        inrAmount: "5,00,000",
        usdAmount: "5,850",
        tcsInr: "60,000",
      }),
    );
    await saveRemittance(
      null,
      remittance({
        date: "2026-08-02",
        remitterName: "Vikram Rao",
        panLast4: "",
        inrAmount: "9,00,000",
        usdAmount: "10,500",
      }),
    );
    // Next financial year for Asha: a fresh threshold.
    await saveRemittance(
      null,
      remittance({ date: "2027-04-01", inrAmount: "9,99,999", usdAmount: "11,700" }),
    );

    const page = await loadRemittancePage(TODAY);
    expect(page.currentFy).toBe("2026-27");
    expect(page.midMarketToday).toBe("85.0000000000");
    const asha = page.summaries.find(
      (s) => s.remitterName === "Asha Rao" && s.indianFy === "2026-27",
    )!;
    expect(asha.count).toBe(2);
    expect(asha.totalInr).toBe(130_000_000n);
    expect(asha.totalUsd).toBe(1_525_000n);
    expect(asha.lrsRemainingUsd).toBe(25_000_000n - 1_525_000n);
    expect(asha.thresholdRemainingInr).toBe(0n);
    // ₹3 lakh over the shared threshold at 20%.
    expect(asha.tcsEstimatedInr).toBe(6_000_000n);
    expect(asha.tcsCollectedInr).toBe(6_000_000n);
    expect(asha.tcsToClaimInr).toBe(6_000_000n);
    const vikram = page.summaries.find((s) => s.remitterName === "Vikram Rao")!;
    expect(vikram.tcsEstimatedInr).toBe(0n);
    expect(vikram.thresholdRemainingInr).toBe(10_000_000n);
    const next = page.summaries.find((s) => s.indianFy === "2027-28")!;
    expect(next.tcsEstimatedInr).toBe(0n);
    expect(next.thresholdRemainingInr).toBe(100n);

    const maintenance = page.remittances.find((r) => r.purpose === "maintenance")!;
    expect(maintenance.estimatedTcsInr).toBe(6_000_000n);
  });

  test("edit, delete and validation", async () => {
    const id = await saveRemittance(null, remittance());
    await saveRemittance(
      id,
      remittance({ date: "2027-03-31", midMarketRate: "86.25", usdAmount: "9,900.50" }),
    );
    let [r] = await listRemittances();
    expect(r.indianFy).toBe("2026-27");
    expect(r.midMarketRate).toBe("86.2500000000");
    expect(r.usdAmount).toBe(990_050n);
    await saveRemittance(id, remittance({ date: "2027-04-01" }));
    [r] = await listRemittances();
    expect(r.indianFy).toBe("2027-28");

    await expect(saveRemittance(null, remittance({ inrAmount: "" }))).rejects.toThrow(UserError);
    await expect(saveRemittance(null, remittance({ usdAmount: "0" }))).rejects.toThrow(UserError);
    await expect(saveRemittance(null, remittance({ feesInr: "-5" }))).rejects.toThrow(UserError);
    await expect(saveRemittance(null, remittance({ date: "2026-02-30" }))).rejects.toThrow(
      UserError,
    );
    await expect(saveRemittance(null, remittance({ midMarketRate: "abc" }))).rejects.toThrow(
      /rate/,
    );
    await expect(saveRemittance(null, remittance({ remitterName: "  " }))).rejects.toThrow(
      UserError,
    );

    await deleteRemittance(id);
    expect(await listRemittances()).toEqual([]);
  });
});

describe("work hours", () => {
  beforeEach(async () => {
    await saveTerm(null, {
      name: "Fall 2026",
      start: "2026-08-24",
      end: "2026-12-18",
      kind: "in_session",
    });
    await saveTerm(null, {
      name: "Winter break",
      start: "2026-12-19",
      end: "2027-01-17",
      kind: "break",
    });
  });
  const shift = (date: string, hours: string, isOnCampus = true) =>
    saveShift(null, { date, employer: "MSE Library", hours, isOnCampus });

  test("shifts → week status: ok, warning at 18 h, over above 20 h", async () => {
    await shift("2026-11-23", "8");
    await shift("2026-11-25", "7.5");
    let page = await loadWorkPage(TODAY);
    expect(page.thisWeek.onCampusHours).toBe(1550);
    expect(page.thisWeek.status).toBe("ok");

    await shift("2026-11-27", "2.5");
    page = await loadWorkPage(TODAY);
    expect(page.thisWeek.onCampusHours).toBe(1800);
    expect(page.thisWeek.status).toBe("warn");

    const extra = await shift("2026-11-29", "2.25");
    page = await loadWorkPage(TODAY);
    expect(page.thisWeek.onCampusHours).toBe(2025);
    expect(page.thisWeek.status).toBe("over");

    // Monday of the next week is a new week.
    await shift("2026-11-30", "6");
    page = await loadWorkPage(TODAY);
    expect(page.thisWeek.onCampusHours).toBe(2025);
    expect(page.weeks.map((w) => [w.weekStart, w.onCampusHours, w.status])).toEqual([
      ["2026-11-30", 600, "ok"],
      ["2026-11-23", 2025, "over"],
    ]);

    await deleteShift(extra);
    expect((await loadWorkPage(TODAY)).thisWeek.status).toBe("warn");
  });

  test("a week inside the winter break is exempt", async () => {
    for (const day of ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"])
      await shift(day, "8");
    const page = await loadWorkPage("2026-12-23");
    expect(page.thisWeek.onCampusHours).toBe(3200);
    expect(page.thisWeek.kind).toBe("break");
    expect(page.thisWeek.status).toBe("ok");
  });

  test("off-campus shifts are refused without an authorisation covering the date", async () => {
    await expect(shift("2027-06-10", "8", false)).rejects.toThrow(/CPT or OPT authorisation/);
    await saveAuthorization(null, {
      type: "on_campus",
      employer: "JHU",
      start: "2026-09-01",
      end: "",
      notes: "",
    });
    await expect(shift("2027-06-10", "8", false)).rejects.toThrow(UserError);

    await saveAuthorization(null, {
      type: "CPT",
      employer: "Acme Robotics",
      start: "2027-06-01",
      end: "2027-08-15",
      notes: "",
    });
    await shift("2027-06-10", "8", false);
    await expect(shift("2027-08-16", "8", false)).rejects.toThrow(UserError);
    const page = await loadWorkPage("2027-06-10");
    expect(page.thisWeek.offCampusHours).toBe(800);
    expect(page.thisWeek.onCampusHours).toBe(0);
  });

  test("validation", async () => {
    await expect(shift("2026-11-23", "25")).rejects.toThrow(UserError);
    await expect(shift("2026-11-23", "0")).rejects.toThrow(UserError);
    await expect(
      saveTerm(null, { name: "Backwards", start: "2027-05-01", end: "2027-01-01", kind: "break" }),
    ).rejects.toThrow(/end date/);
  });
});

describe("paystubs", () => {
  test("stored in cents and filtered by year", async () => {
    await savePaystub(null, {
      payDate: "2026-11-13",
      employer: "JHU",
      gross: "600.00",
      federalWh: "30",
      stateWh: "15",
      localWh: "",
      ficaSs: "37.20",
      ficaMedicare: "8.70",
      net: "509.10",
    });
    await savePaystub(null, { payDate: "2027-01-08", employer: "JHU", gross: "600", net: "555" });
    const stubs = await listPaystubs({ from: "2026-01-01", to: "2026-12-31" });
    expect(stubs).toHaveLength(1);
    expect(stubs[0].ficaSs).toBe(3720n);
    expect(stubs[0].localWh).toBe(0n);
    expect(await listPaystubs()).toHaveLength(2);
    await expect(
      savePaystub(null, { payDate: "2027-01-08", employer: "JHU", gross: "", net: "1" }),
    ).rejects.toThrow(UserError);
  });
});

describe("tuition", () => {
  test("a term from defaults, then a part payment", async () => {
    expect(
      await addTermFromDefaults({
        term: "Fall 2026",
        dueDate: "2026-08-15",
        matriculation: true,
        healthInsurance: false,
      }),
    ).toBe(3);
    const bills = await listTuitionBills();
    expect(bills.map((b) => [b.item, b.amount])).toEqual([
      ["Tuition", 3_433_500n],
      ["Non-resident fee", 343_400n],
      ["Matriculation fee", 50_000n],
    ]);
    await saveTuitionBill(bills[0].id, {
      term: "Fall 2026",
      item: "Tuition",
      amount: "34,335",
      dueDate: "2026-08-15",
      paidAmount: "30,000",
      paidDate: "2026-08-10",
      method: "flywire",
    });
    const [tuition] = (await listTuitionBills()).filter((b) => b.item === "Tuition");
    expect(tuition.paidAmount).toBe(3_000_000n);
    expect(tuition.method).toBe("flywire");
  });
});

describe("I-20 funds", () => {
  test("required vs listed vs live liquid balances in USD", async () => {
    await account({ name: "Chase", openingBalance: "2,500" });
    await account({ name: "HDFC", type: "savings", currency: "INR", openingBalance: "8,50,000" });
    await account({ name: "Card", type: "credit_card", openingBalance: "0" });
    await account({ name: "Mutual fund", type: "investment", openingBalance: "9,999" });
    const loan = await saveFunding(null, {
      i20IssueDate: "2026-05-01",
      estTotal: "78,000",
      sourceKind: "loan",
      sourceAmount: "50,000",
      documentDate: "2026-04-15",
      note: "SBI sanction letter",
    });
    await saveFunding(null, {
      i20IssueDate: "2026-05-01",
      estTotal: "80,000",
      sourceKind: "family",
      sourceAmount: "20,000",
      documentDate: "2026-10-01",
      note: "",
    });
    const page = await loadI20Page(TODAY);
    expect(page.currentIssueDate).toBe("2026-05-01");
    // The later edit of the estimate applies to the whole I-20.
    expect(page.required).toBe(8_000_000n);
    expect(page.listed).toBe(7_000_000n);
    // $2,500 + ₹8,50,000 ÷ 85 = $12,500; the card and the investment are not liquid.
    expect(page.liquidUsd).toBe(1_250_000n);
    expect(page.liquidAccounts.map((a) => a.name).sort()).toEqual(["Chase", "HDFC"]);
    expect(page.current.find((v) => v.id === loan)!.documentStale).toBe(true);
    expect(page.current.find((v) => v.sourceKind === "family")!.documentStale).toBe(false);
    await deleteFunding(loan);
    expect((await loadI20Page(TODAY)).listed).toBe(2_000_000n);
  });
});

describe("documents", () => {
  test("number last-4 is encrypted; list sorts by expiry", async () => {
    const visa = await saveDoc(null, {
      kind: "visa",
      numberLast4: "77ab",
      issueDate: "2026-06-01",
      expiryDate: "2031-05-31",
      remindDaysBefore: "180",
    });
    await saveDoc(null, {
      kind: "travel_signature",
      numberLast4: "",
      issueDate: "2026-08-01",
      expiryDate: "",
      remindDaysBefore: "",
    });
    await saveDoc(null, {
      kind: "passport",
      numberLast4: "4321",
      issueDate: "",
      expiryDate: "2029-01-15",
      remindDaysBefore: "240",
    });
    const docs = await listDocs();
    expect(docs.map((d) => d.kind)).toEqual(["passport", "visa", "travel_signature"]);
    expect(docs[1].numberLast4).toBe("77AB");
    expect(docs[2].remindDaysBefore).toBe(90);
    const db = await getDb();
    const [row] = await db
      .select()
      .from(schema.immigrationDoc)
      .where(eq(schema.immigrationDoc.id, visa));
    expect(row.numberLast4Enc).toMatch(/^v1:/);
    expect(JSON.stringify(row)).not.toContain("77AB");
    await expect(
      saveDoc(null, {
        kind: "passport",
        numberLast4: "Z1234567",
        issueDate: "",
        expiryDate: "2030-01-01",
        remindDaysBefore: "90",
      }),
    ).rejects.toThrow(/last 4/);
    await expect(
      saveDoc(null, {
        kind: "other",
        numberLast4: "",
        issueDate: "",
        expiryDate: "",
        remindDaysBefore: "90",
      }),
    ).rejects.toThrow(UserError);
    await deleteDoc(visa);
    expect(await listDocs()).toHaveLength(2);
  });

  test("the F-1 profile is a single row", async () => {
    expect(await getF1Profile()).toEqual({
      programStart: null,
      programEnd: null,
      firstUsEntry: null,
    });
    await saveF1Profile({
      programStart: "2026-08-24",
      programEnd: "2028-05-20",
      firstUsEntry: "2026-08-15",
    });
    await saveF1Profile({ programStart: "2026-08-24", programEnd: "2028-05-21", firstUsEntry: "" });
    expect(await getF1Profile()).toEqual({
      programStart: "2026-08-24",
      programEnd: "2028-05-21",
      firstUsEntry: null,
    });
    const db = await getDb();
    expect(await db.select().from(schema.f1Profile)).toHaveLength(1);
    await expect(
      saveF1Profile({ programStart: "2028-01-01", programEnd: "2027-01-01", firstUsEntry: "" }),
    ).rejects.toThrow(UserError);
  });
});

describe("credit builder", () => {
  test("card utilisation from live balances; score log", async () => {
    const checking = await account({ openingBalance: "1000" });
    void checking;
    const card = await account({
      name: "Discover",
      type: "credit_card",
      openingBalance: "0",
      creditLimit: "500",
      statementDay: 25,
      dueDay: 20,
    });
    await createTransaction({
      accountId: card,
      date: "2026-11-20",
      amount: -4500n,
      payee: "Giant",
    });
    const [view] = await listCards(TODAY);
    expect(view.owed).toBe(4500n);
    expect(view.utilisationBps).toBe(900);
    expect(view.band).toBe("great");
    expect(view.nextStatement).toBe("2026-11-25");
    expect(view.nextDue).toBe("2026-12-20");

    await saveCreditScore(null, { date: "2026-11-01", score: "702", source: "Discover" });
    await saveCreditScore(null, { date: "2026-10-01", score: "689", source: "" });
    expect((await listCreditScores()).map((s) => s.score)).toEqual([689, 702]);
    await expect(
      saveCreditScore(null, { date: "2026-11-01", score: "900", source: "" }),
    ).rejects.toThrow(/300 and 850/);
  });
});

describe("tax season pack", () => {
  test("income by tax tag, withholding, days in the US, checklist and CSV", async () => {
    const chase = await account({ name: "Chase" });
    const hdfc = await account({ name: "HDFC", type: "savings", currency: "INR" });
    const wages = await categoryId("On-campus job");
    await createTransaction({
      accountId: chase,
      date: "2026-10-16",
      amount: 60_000n,
      payee: "JHU",
      categoryId: wages,
    });
    await createTransaction({
      accountId: chase,
      date: "2026-10-30",
      amount: 60_000n,
      payee: "JHU",
      categoryId: wages,
    });
    await createTransaction({
      accountId: chase,
      date: "2027-01-08",
      amount: 60_000n,
      payee: "JHU",
      categoryId: wages,
    });
    await createTransaction({
      accountId: chase,
      date: "2026-09-01",
      amount: 500_000n,
      payee: "Dad",
      categoryId: await categoryId("Family support"),
    });
    await createTransaction({
      accountId: chase,
      date: "2026-10-20",
      amount: -5_000n,
      payee: "Giant",
      categoryId: await categoryId("Groceries"),
    });
    const interest = await categoryId("Interest (India)");
    // FY 2025-26 (Jan–Mar 2026), FY 2026-27 (Apr 2026 onwards), and one in early 2027 (still FY 2026-27).
    await createTransaction({
      accountId: hdfc,
      date: "2026-03-31",
      amount: 100_000n,
      payee: "HDFC",
      categoryId: interest,
    });
    await createTransaction({
      accountId: hdfc,
      date: "2026-04-01",
      amount: 170_000n,
      payee: "HDFC",
      categoryId: interest,
    });
    await createTransaction({
      accountId: hdfc,
      date: "2027-01-01",
      amount: 85_000n,
      payee: "HDFC",
      categoryId: interest,
    });
    await savePaystub(null, {
      payDate: "2026-10-16",
      employer: "JHU",
      gross: "650",
      federalWh: "30",
      stateWh: "20",
      ficaSs: "40.30",
      net: "559.70",
    });
    await saveStay(null, { dateIn: "2026-08-15", dateOut: "" });
    await setChecklistItem(2026, "w2", true);
    await setChecklistItem(2026, "form_8843", true);
    await setChecklistItem(2026, "w2", false);
    await setChecklistItem(2027, "maryland", true);

    const pack = await loadTaxPack(2026, TODAY);
    const income = Object.fromEntries(pack.income.map((i) => [i.tag, i.usd]));
    expect(income.us_wages).toBe(120_000n);
    expect(income.family_support).toBe(500_000n);
    // ₹1,000 + ₹1,700 in calendar 2026 at 85 → $31.76 (11.76 + 20.00)
    expect(income.in_interest).toBe(1_176n + 2_000n);
    expect(income.us_interest).toBe(0n);
    expect(pack.missingRates).toBe(0);
    expect(pack.hadWages).toBe(true);
    expect(pack.deadline).toBe("2027-04-15");
    expect(pack.withholding.federalWh).toBe(3_000n);
    expect(pack.withholding.flagged).toBe(1);
    expect(pack.daysInUs).toBe(101);
    expect(pack.checked).toEqual(["form_8843"]);
    expect(await getChecked(2027)).toEqual(["maryland"]);
    expect(pack.exempt?.lastExemptYear).toBe(2030);
    expect(pack.indianInterest).toEqual([
      { indianFy: "2025-26", inr: 100_000n },
      { indianFy: "2026-27", inr: 255_000n },
    ]);
    expect(pack.standardDeduction.usdCents).toBe(1_610_000);

    const csv = parseCsv(await taxPackCsv(2026, TODAY), ",");
    expect(csv[0]).toEqual(["Section", "Item", "Amount", "Currency", "Note"]);
    expect(csv.find((r) => r[1] === "US wages")![2]).toBe("1200.00");
    expect(csv.find((r) => r[1] === "Days in the US")![2]).toBe("101");
    expect(csv.find((r) => r[1] === "Federal tax withheld")![2]).toBe("30.00");

    await expect(setChecklistItem(2026, "made_up", true)).rejects.toThrow(UserError);
    await expect(loadTaxPack(1500, TODAY)).rejects.toThrow(UserError);
  });

  test("no wages → June 15; presence falls back to the first-entry date", async () => {
    await saveF1Profile({
      programStart: "2026-08-24",
      programEnd: "2028-05-20",
      firstUsEntry: "2026-08-15",
    });
    const pack = await loadTaxPack(2026, TODAY);
    expect(pack.hadWages).toBe(false);
    expect(pack.deadline).toBe("2027-06-15");
    expect(pack.daysInUs).toBe(101);
    await saveStay(null, { dateIn: "2026-08-20", dateOut: "2026-08-29" });
    expect((await loadTaxPack(2026, TODAY)).daysInUs).toBe(10);
    await expect(saveStay(null, { dateIn: "2026-09-10", dateOut: "2026-09-01" })).rejects.toThrow(
      /arrive/,
    );
  });
});

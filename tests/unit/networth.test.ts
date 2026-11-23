import "../helpers/next-mocks";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";
import { getDb, schema } from "@/db";
import { RateBook } from "@/lib/fx";
import { formatMoney } from "@/lib/money";
import { netWorth } from "@/lib/networth";
import { listAccounts } from "@/server/data/accounts";
import { loadBudget, setAssigned } from "@/server/data/budget";
import { loadFacts, totalsIn } from "@/server/data/facts";
import { loadRateBook, setManualRate } from "@/server/data/fx";
import { updateProfile } from "@/server/data/profile";
import { createTransaction, getTransaction, listTransactions } from "@/server/data/transactions";
import { account, categoryId, freshLedger } from "../helpers/fixtures";

const book = new RateBook([
  { date: "2027-01-15", base: "USD", quote: "INR", rate: "85.0000000000" },
]);

describe("net worth", () => {
  const holdings = [
    { currency: "INR", country: "IN", balance: 85000000n }, // ₹8,50,000 → $10,000
    { currency: "USD", country: "US", balance: 250000n }, // $2,500
    { currency: "USD", country: "US", balance: -40000n }, // card: owes $400
    { currency: "INR", country: "IN", balance: -17000000n }, // loan: owes ₹1,70,000 → $2,000
  ];

  test("assets − liabilities in dollars", () => {
    const nw = netWorth(holdings, book, "USD", "2027-01-15");
    expect(nw).toMatchObject({
      assets: 1250000n,
      liabilities: 240000n,
      net: 1010000n,
      missingRates: 0,
    });
  });

  test("the same holdings in rupees", () => {
    const nw = netWorth(holdings, book, "INR", "2027-01-15");
    expect(nw).toMatchObject({ assets: 106250000n, liabilities: 20400000n, net: 85850000n });
  });

  test("split by currency (native, plus converted) and by country", () => {
    const nw = netWorth(holdings, book, "USD", "2027-01-15");
    expect(nw.byCurrency).toEqual([
      {
        currency: "INR",
        assets: 85000000n,
        liabilities: 17000000n,
        net: 68000000n,
        converted: 800000n,
      },
      { currency: "USD", assets: 250000n, liabilities: 40000n, net: 210000n, converted: 210000n },
    ]);
    expect(nw.byCountry).toEqual([
      { country: "IN", net: 800000n },
      { country: "US", net: 210000n },
    ]);
  });

  test("a currency without a rate is left out and counted, never guessed", () => {
    const nw = netWorth(
      [...holdings, { currency: "JPY", country: "··", balance: 50000n }],
      book,
      "USD",
      "2027-01-15",
    );
    expect(nw.net).toBe(1010000n);
    expect(nw.missingRates).toBe(1);
    expect(nw.byCurrency.find((c) => c.currency === "JPY")).toMatchObject({
      net: 50000n,
      converted: null,
    });
  });

  test("an overpaid card is an asset; empty ledger is zero", () => {
    expect(
      netWorth([{ currency: "USD", country: "US", balance: 1500n }], book, "USD", "2027-01-15")
        .assets,
    ).toBe(1500n);
    expect(netWorth([], book, "USD", "2027-01-15")).toMatchObject({
      assets: 0n,
      liabilities: 0n,
      net: 0n,
    });
  });
});

describe("formatting snapshots", () => {
  test("the same amounts in both locales", () => {
    const samples = [0n, 5n, 100n, 99999n, 12500000n, 1234567890n, -4000n];
    expect(samples.map((s) => `${formatMoney(s, "INR")} | ${formatMoney(s, "USD")}`))
      .toMatchInlineSnapshot(`
      [
        "₹0.00 | $0.00",
        "₹0.05 | $0.05",
        "₹1.00 | $1.00",
        "₹999.99 | $999.99",
        "₹1,25,000.00 | $125,000.00",
        "₹1,23,45,678.90 | $12,345,678.90",
        "−₹40.00 | −$40.00",
      ]
    `);
  });
});

describe("switching the base currency", () => {
  beforeEach(async () => {
    await freshLedger();
    await setManualRate("2027-01-01", "USD", "INR", "85");
  });

  test("changes how totals are shown but never the stored data", async () => {
    const db = await getDb();
    const chase = await account({ name: "Chase", openingBalance: "100" });
    const hdfc = await account({ name: "HDFC", currency: "INR", openingBalance: "8500" });
    const groceries = await categoryId("Groceries");
    await createTransaction({
      accountId: chase,
      date: "2027-01-10",
      amount: -2000n,
      payee: "Safeway",
      categoryId: groceries,
    });
    await createTransaction({
      accountId: hdfc,
      date: "2027-01-11",
      amount: -170000n,
      payee: "Big Bazaar",
      categoryId: groceries,
    });
    await setAssigned("2027-01-01", groceries, 10000n, "USD");

    const snapshot = async () => ({
      transactions: await db.select().from(schema.transaction).orderBy(schema.transaction.id),
      splits: await db.select().from(schema.transactionSplit).orderBy(schema.transactionSplit.id),
      accounts: (await listAccounts()).map((a) => [a.name, a.currency, a.balance]),
      budget: await db.select().from(schema.budgetMonth),
    });
    const before = await snapshot();
    const facts = await loadFacts("2027-01-01", "2027-01-31");
    const rates = await loadRateBook();
    expect(totalsIn(facts, "USD", rates).spending).toBe(2000n + 2000n); // ₹1,700 → $20
    expect((await loadBudget("2027-01-01", "USD")).budget.rows.get(groceries)).toMatchObject({
      assigned: 10000n,
      activity: -4000n,
    });

    const [user] = await db.select().from(schema.user);
    await updateProfile(user.id, {
      displayName: "Shiva",
      baseCurrency: "INR",
      timezone: "America/New_York",
    });

    expect(await snapshot()).toEqual(before);
    expect(totalsIn(facts, "INR", rates).spending).toBe(170000n + 170000n); // $20 → ₹1,700
    expect((await loadBudget("2027-01-01", "INR")).budget.rows.get(groceries)).toMatchObject({
      assigned: 850000n, // the $100 budget shown as ₹8,500
      activity: -340000n,
    });
    const [after] = await db.select().from(schema.user).where(eq(schema.user.id, user.id));
    expect(after).toMatchObject({
      baseCurrency: "INR",
      locale: "en-IN",
      timezone: "America/New_York",
    });
  });

  test("a manual rate on a transaction beats the daily rate, only for its own target currency", async () => {
    const hdfc = await account({ name: "HDFC", currency: "INR" });
    const id = await createTransaction({
      accountId: hdfc,
      date: "2027-01-11",
      amount: -850000n, // ₹8,500
      payee: "Forex card load",
      categoryId: null,
      fxRate: "0.0125", // the bank gave 1 INR = 0.0125 USD (80 INR per USD)
      fxQuote: "USD",
    });
    expect(await getTransaction(id)).toMatchObject({ fxRate: "0.0125000000", fxQuote: "USD" });
    const facts = await loadFacts("2027-01-01", "2027-01-31");
    const rates = await loadRateBook();
    expect(totalsIn(facts, "USD", rates).spending).toBe(10625n); // 8,500 × 0.0125 = $106.25, not $100
    expect(totalsIn(facts, "INR", rates).spending).toBe(850000n);
    expect((await listTransactions()).items).toHaveLength(1);
  });

  test("profile validation", async () => {
    const db = await getDb();
    const [user] = await db.select().from(schema.user);
    await expect(
      updateProfile(user.id, { displayName: "x", baseCurrency: "XXX", timezone: "UTC" }),
    ).rejects.toThrow();
    await expect(
      updateProfile(user.id, { displayName: "x", baseCurrency: "USD", timezone: "Mars/Olympus" }),
    ).rejects.toThrow("time zone");
  });
});

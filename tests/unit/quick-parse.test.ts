import { describe, expect, test } from "vitest";
import { parseQuick, type QuickContext } from "@/lib/quick-parse";

const cat = (name: string, isIncome = false) => ({ id: `c:${name}`, name, isIncome });

const ctx: QuickContext = {
  today: "2027-02-15",
  defaultAccountId: "chase",
  accounts: [
    { id: "chase", name: "Chase Checking", currency: "USD", type: "checking", aliases: [] },
    {
      id: "visa",
      name: "Secured Card",
      currency: "USD",
      type: "credit_card",
      aliases: ["visa", "cc"],
    },
    { id: "hdfc", name: "HDFC Savings", currency: "INR", type: "savings", aliases: ["hd"] },
    { id: "cash-inr", name: "Cash INR", currency: "INR", type: "cash", aliases: [] },
    { id: "wallet", name: "Wallet", currency: "USD", type: "cash", aliases: ["cash"] },
  ],
  categories: [
    cat("Coffee & snacks"),
    cat("Rideshare"),
    cat("Groceries"),
    cat("Eating out"),
    cat("Rent"),
    cat("Subscriptions"),
    cat("Phone plan"),
    cat("Indian phone"),
    cat("Books & supplies"),
    cat("Gifts"),
    cat("On-campus job", true),
    cat("Refunds", true),
    cat("Family support", true),
  ],
  payees: [
    { name: "Trader Joe's", defaultCategoryId: "c:Groceries" },
    { name: "Arjun", defaultCategoryId: "c:Gifts" },
    { name: "JHU Payroll", defaultCategoryId: "c:On-campus job" },
    { name: "Amazon", defaultCategoryId: null },
  ],
};

type Expected = Partial<{
  kind: string;
  amount: bigint;
  accountId: string;
  currency: string;
  payee: string;
  categoryId: string | null;
  date: string;
}>;

const cases: [string, Expected][] = [
  // The two examples from the spec
  [
    "chai 40",
    {
      amount: 4000n,
      currency: "INR",
      accountId: "cash-inr",
      categoryId: "c:Coffee & snacks",
      payee: "Chai",
      kind: "expense",
    },
  ],
  [
    "uber 14.5 visa",
    { amount: 1450n, currency: "USD", accountId: "visa", categoryId: "c:Rideshare", payee: "Uber" },
  ],
  // Amount position and formats
  ["40 chai", { amount: 4000n, accountId: "cash-inr" }],
  ["coffee 4.75", { amount: 475n, accountId: "chase", categoryId: "c:Coffee & snacks" }],
  ["coffee $4", { amount: 400n, currency: "USD" }],
  ["coffee 4$", { amount: 400n, currency: "USD" }],
  ["lunch ₹250", { amount: 25000n, currency: "INR", categoryId: "c:Eating out" }],
  ["lunch rs250", { amount: 25000n, currency: "INR" }],
  ["lunch 250 rs", { amount: 25000n, currency: "INR" }],
  ["lunch 250 inr", { amount: 25000n, currency: "INR" }],
  ["dinner 18 usd", { amount: 1800n, currency: "USD", accountId: "chase" }],
  ["groceries 1,250.50 hdfc", { amount: 125050n, accountId: "hdfc", categoryId: "c:Groceries" }],
  ["rent 1.2k", { amount: 120000n, categoryId: "c:Rent", accountId: "chase" }],
  ["rent 45k hdfc", { amount: 4500000n, accountId: "hdfc" }],
  ["snacks .99", { amount: 99n }],
  // Decimals
  ["uber 14.50", { amount: 1450n }],
  ["uber 14.05", { amount: 1405n }],
  ["uber 14", { amount: 1400n }],
  // Account aliases and names
  ["netflix 15.49 cc", { accountId: "visa", categoryId: "c:Subscriptions" }],
  ["pizza 12 cash", { accountId: "wallet", currency: "USD" }],
  ["biryani 300 hd", { accountId: "hdfc", amount: 30000n }],
  ["books 60 chase", { accountId: "chase", categoryId: "c:Books & supplies" }],
  ["visa 20 spotify", { accountId: "visa", payee: "Spotify", amount: 2000n }],
  // India-only keywords pick an INR account even though the default is USD
  ["swiggy 420", { currency: "INR", categoryId: "c:Eating out" }],
  ["auto 60", { accountId: "cash-inr", categoryId: "c:Rideshare" }],
  ["jio 299", { currency: "INR", categoryId: "c:Indian phone" }],
  // …but an explicit currency or account wins over the keyword
  ["chai 4 usd", { currency: "USD", accountId: "chase", amount: 400n }],
  ["chai 40 hdfc", { accountId: "hdfc" }],
  // Known payees: saved spelling and learned category
  ["trader joe's 32.18", { payee: "Trader Joe's", categoryId: "c:Groceries", amount: 3218n }],
  ["trader 20", { payee: "Trader Joe's", categoryId: "c:Groceries" }],
  ["arjun 500 hdfc", { payee: "Arjun", categoryId: "c:Gifts", accountId: "hdfc" }],
  ["amazon 23.99", { payee: "Amazon", categoryId: null }],
  // Unknown payee: title-cased, uncategorised
  ["dosa corner 180 inr", { payee: "Dosa Corner", categoryId: null, currency: "INR" }],
  // A word that is itself a category name
  ["gifts 30", { categoryId: "c:Gifts" }],
  // Income
  ["+500 stipend", { kind: "income", amount: 50000n, categoryId: "c:On-campus job" }],
  ["salary 480", { kind: "income", categoryId: "c:On-campus job" }],
  ["jhu payroll 512.40", { kind: "income", payee: "JHU Payroll", amount: 51240n }],
  ["refund 12.99", { kind: "income", categoryId: "c:Refunds" }],
  [
    "+20000 mom hdfc",
    { kind: "income", accountId: "hdfc", amount: 2000000n, payee: "Mom", categoryId: null },
  ],
  // Dates
  ["uber 9 yesterday", { date: "2027-02-14" }],
  ["uber 9 today", { date: "2027-02-15", payee: "Uber" }],
  ["yday chai 20", { date: "2027-02-14", payee: "Chai" }],
  // Just an amount
  ["12", { amount: 1200n, payee: "", categoryId: null, accountId: "chase" }],
  // Extra whitespace and capitals
  ["  UBER   14.5   VISA ", { amount: 1450n, accountId: "visa", payee: "UBER" }],
];

describe("natural quick-add parser", () => {
  test.each(cases)("%j", (input, expected) => {
    const result = parseQuick(input, ctx);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.entry).toMatchObject(expected);
  });

  test("there are at least 30 cases", () => {
    expect(cases.length).toBeGreaterThanOrEqual(30);
  });

  test.each(["", "   ", "chai", "uber visa", "coffee 0", "coffee 4.999"])(
    "%j is rejected with a helpful message",
    (input) => {
      const result = parseQuick(input, ctx);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.length).toBeGreaterThan(5);
    },
  );

  test("only the first number is the amount; later numbers stay in the payee", () => {
    const result = parseQuick("pizza 12 store 24", ctx);
    expect(result.ok && result.entry).toMatchObject({ amount: 1200n, payee: "Pizza Store 24" });
  });

  test("without any hint, the last-used account is the default", () => {
    const result = parseQuick("stuff 5", { ...ctx, defaultAccountId: "hdfc" });
    expect(result.ok && result.entry).toMatchObject({
      accountId: "hdfc",
      currency: "INR",
      amount: 500n,
    });
  });

  test("a currency with no matching account falls back to the default account", () => {
    const usdOnly = { ...ctx, accounts: ctx.accounts.filter((a) => a.currency === "USD") };
    const result = parseQuick("chai 40", usdOnly);
    expect(result.ok && result.entry).toMatchObject({
      accountId: "chase",
      currency: "USD",
      amount: 4000n,
    });
  });

  test("no accounts yet", () => {
    expect(parseQuick("chai 40", { ...ctx, accounts: [] })).toEqual({
      ok: false,
      error: "Add an account first.",
    });
  });

  test("a renamed or missing category just leaves the entry uncategorised", () => {
    const result = parseQuick("uber 10", { ...ctx, categories: [] });
    expect(result.ok && result.entry.categoryId).toBeNull();
  });
});

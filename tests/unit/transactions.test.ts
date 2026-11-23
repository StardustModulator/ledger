import "../helpers/next-mocks";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";
import { getDb, schema } from "@/db";
import { parseFilter } from "@/lib/filter";
import {
  getAccount,
  listAccounts,
  setAccountArchived,
  updateAccount,
} from "@/server/data/accounts";
import { listPayees } from "@/server/data/payees";
import {
  bulkCategorize,
  bulkSetStatus,
  createTransaction,
  createTransfer,
  deleteTransactions,
  getTransaction,
  listTransactions,
  normalizeSplits,
  snapshotCreated,
  transactionHistory,
  transferRateLabel,
  undo,
  updateTransaction,
  updateTransfer,
} from "@/server/data/transactions";
import { account, categoryId, freshLedger } from "../helpers/fixtures";

const TODAY = "2027-02-15";
const balance = async (id: string) => (await getAccount(id))!.balance;
const search = async (q: string) => (await listTransactions(parseFilter(q, TODAY))).items;

beforeEach(async () => {
  await freshLedger();
});

describe("account balances", () => {
  test("balance = opening balance + all transactions; pending excluded from cleared", async () => {
    const id = await account({ openingBalance: "1,000.00" });
    await createTransaction({
      accountId: id,
      date: "2027-01-02",
      amount: -2550n,
      payee: "Safeway",
    });
    await createTransaction({
      accountId: id,
      date: "2027-01-03",
      amount: 50000n,
      payee: "JHU Payroll",
    });
    await createTransaction({
      accountId: id,
      date: "2027-01-04",
      amount: -1000n,
      payee: "Uber",
      status: "pending",
    });
    const a = (await getAccount(id))!;
    expect(a.balance).toBe(100000n - 2550n + 50000n - 1000n);
    expect(a.clearedBalance).toBe(100000n - 2550n + 50000n);
  });

  test("deleted transactions do not count; undo brings them back", async () => {
    const id = await account({ openingBalance: "100" });
    const tx = await createTransaction({ accountId: id, date: "2027-01-02", amount: -4000n });
    expect(await balance(id)).toBe(6000n);
    const undoId = await deleteTransactions([tx]);
    expect(await balance(id)).toBe(10000n);
    expect(await getTransaction(tx)).toBeNull();
    await undo(undoId);
    expect(await balance(id)).toBe(6000n);
    await expect(undo(undoId)).rejects.toThrow("no longer be undone");
  });

  test("debts are entered positive and stored negative", async () => {
    const card = await account({
      name: "Secured card",
      type: "credit_card",
      openingBalance: "120.50",
    });
    expect(await balance(card)).toBe(-12050n);
    await createTransaction({ accountId: card, date: "2027-01-02", amount: -999n });
    expect(await balance(card)).toBe(-13049n);
  });

  test("sensitive account fields are encrypted in the database", async () => {
    const id = await account({ name: "HDFC Salary", last4: "4321" });
    const db = await getDb();
    const [row] = await db.select().from(schema.account).where(eq(schema.account.id, id));
    expect(row.nameEnc).toMatch(/^v1:/);
    expect(row.nameEnc).not.toContain("HDFC");
    expect(row.last4Enc).not.toContain("4321");
    expect((await getAccount(id))!).toMatchObject({ name: "HDFC Salary", last4: "4321" });
  });

  test("full card numbers are refused; only the last four digits are accepted", async () => {
    await expect(account({ last4: "4111111111111111" })).rejects.toThrow("Last 4 digits only");
    await expect(account({ last4: "12" })).rejects.toThrow();
  });

  test("currency is locked once an account has transactions; archived accounts are hidden", async () => {
    const id = await account();
    await createTransaction({ accountId: id, date: "2027-01-02", amount: -100n });
    const input = {
      name: "Checking",
      type: "checking",
      openingDate: "2026-01-01",
      openingBalance: "0",
    } as const;
    await expect(updateAccount(id, { ...input, currency: "INR" })).rejects.toThrow(
      "currency can't change",
    );
    await updateAccount(id, { ...input, name: "Everyday", currency: "USD" });
    expect((await getAccount(id))!.name).toBe("Everyday");
    await setAccountArchived(id, true);
    expect(await listAccounts()).toHaveLength(0);
    expect(await listAccounts({ includeArchived: true })).toHaveLength(1);
  });
});

describe("splits", () => {
  test("pure rule: splits must add up to the total", () => {
    expect(normalizeSplits(-1000n, undefined, "cat")).toEqual([
      { categoryId: "cat", amount: -1000n, memo: null },
    ]);
    expect(() => normalizeSplits(0n, undefined, null)).toThrow("can't be zero");
    expect(() =>
      normalizeSplits(
        -1000n,
        [
          { categoryId: "a", amount: -600n },
          { categoryId: "b", amount: -300n },
        ],
        null,
      ),
    ).toThrow("must add up");
    expect(() =>
      normalizeSplits(
        -1000n,
        [
          { categoryId: "a", amount: 0n },
          { categoryId: "b", amount: -1000n },
        ],
        null,
      ),
    ).toThrow("can't be zero");
  });

  test("a split transaction stores one row per category and they always sum to the amount", async () => {
    const id = await account();
    const groceries = await categoryId("Groceries");
    const toiletries = await categoryId("Toiletries");
    const tax = await categoryId("Sales tax");
    const tx = await createTransaction({
      accountId: id,
      date: "2027-01-05",
      amount: -5300n,
      payee: "Target",
      splits: [
        { categoryId: groceries, amount: -3000n },
        { categoryId: toiletries, amount: -2000n, memo: "shampoo" },
        { categoryId: tax, amount: -300n },
      ],
    });
    const view = (await getTransaction(tx))!;
    expect(view.splits.map((s) => [s.categoryName, s.amount, s.memo])).toEqual(
      expect.arrayContaining([
        ["Groceries", -3000n, null],
        ["Toiletries", -2000n, "shampoo"],
        ["Sales tax", -300n, null],
      ]),
    );
    expect(view.splits.reduce((a, s) => a + s.amount, 0n)).toBe(view.amount);
  });

  test("a mismatched split is rejected and nothing is saved", async () => {
    const id = await account();
    const groceries = await categoryId("Groceries");
    await expect(
      createTransaction({
        accountId: id,
        date: "2027-01-05",
        amount: -5300n,
        payee: "Target",
        splits: [{ categoryId: groceries, amount: -5000n }],
      }),
    ).rejects.toThrow("must add up");
    expect(await search("")).toHaveLength(0);
    expect(await listPayees()).toHaveLength(0); // the whole DB transaction rolled back
  });

  test("editing replaces splits atomically; a bad edit leaves the original intact", async () => {
    const id = await account();
    const groceries = await categoryId("Groceries");
    const rent = await categoryId("Rent");
    const tx = await createTransaction({
      accountId: id,
      date: "2027-01-05",
      amount: -5000n,
      categoryId: groceries,
    });
    await expect(
      updateTransaction(tx, {
        accountId: id,
        date: "2027-01-05",
        amount: -6000n,
        splits: [{ categoryId: rent, amount: -1n }],
      }),
    ).rejects.toThrow("must add up");
    expect((await getTransaction(tx))!).toMatchObject({ amount: -5000n });
    expect((await getTransaction(tx))!.splits[0].categoryName).toBe("Groceries");

    const undoId = await updateTransaction(tx, {
      accountId: id,
      date: "2027-01-06",
      amount: -6000n,
      notes: "with deposit",
      tags: ["Move-in", "#move-in", "baltimore"],
      splits: [
        { categoryId: rent, amount: -5500n },
        { categoryId: groceries, amount: -500n },
      ],
    });
    const edited = (await getTransaction(tx))!;
    expect(edited).toMatchObject({ amount: -6000n, date: "2027-01-06", notes: "with deposit" });
    expect(edited.tags.sort()).toEqual(["baltimore", "move-in"]);
    expect(edited.splits).toHaveLength(2);

    await undo(undoId);
    const restored = (await getTransaction(tx))!;
    expect(restored).toMatchObject({ amount: -5000n, date: "2027-01-05", notes: null, tags: [] });
    expect(restored.splits.map((s) => s.categoryName)).toEqual(["Groceries"]);
  });
});

describe("payees learn their category", () => {
  test("the next entry for a payee is pre-categorised", async () => {
    const id = await account();
    const groceries = await categoryId("Groceries");
    await createTransaction({
      accountId: id,
      date: "2027-01-05",
      amount: -1000n,
      payee: "Safeway",
      categoryId: groceries,
    });
    const next = await createTransaction({
      accountId: id,
      date: "2027-01-06",
      amount: -2000n,
      payee: "  SAFEWAY ",
    });
    expect((await getTransaction(next))!.splits[0].categoryName).toBe("Groceries");
    const payees = await listPayees();
    expect(payees).toHaveLength(1);
    expect(payees[0]).toMatchObject({ name: "Safeway", useCount: 2 });
  });

  test("explicitly uncategorised stays uncategorised", async () => {
    const id = await account();
    await createTransaction({
      accountId: id,
      date: "2027-01-05",
      amount: -1000n,
      payee: "Safeway",
      categoryId: await categoryId("Groceries"),
    });
    const tx = await createTransaction({
      accountId: id,
      date: "2027-01-06",
      amount: -2000n,
      payee: "Safeway",
      categoryId: null,
    });
    expect((await getTransaction(tx))!.splits[0].categoryId).toBeNull();
  });
});

describe("transfers", () => {
  test("a transfer is a linked pair that changes both balances and is never income or spending", async () => {
    const checking = await account({ openingBalance: "1000" });
    const savings = await account({ name: "Savings", type: "savings" });
    const { ids } = await createTransfer({
      fromAccountId: checking,
      toAccountId: savings,
      date: "2027-01-10",
      amount: 25000n,
    });
    expect(await balance(checking)).toBe(75000n);
    expect(await balance(savings)).toBe(25000n);
    const [out, into] = await Promise.all(ids.map((i) => getTransaction(i)));
    expect(out).toMatchObject({ isTransfer: true, amount: -25000n, splits: [] });
    expect(out!.counterpart).toMatchObject({ accountName: "Savings", amount: 25000n });
    expect(into!.counterpart).toMatchObject({ accountName: "Checking", amount: -25000n });
    expect(await search("is:income")).toHaveLength(0);
    expect(await search("is:expense")).toHaveLength(0);
    expect(await search("is:transfer")).toHaveLength(2);
  });

  test("cross-currency transfers store both amounts exactly and expose the effective rate", async () => {
    const hdfc = await account({ name: "HDFC", currency: "INR", openingBalance: "10,00,000" });
    const chase = await account({ name: "Chase" });
    await expect(
      createTransfer({
        fromAccountId: hdfc,
        toAccountId: chase,
        date: "2027-01-10",
        amount: 85000000n,
      }),
    ).rejects.toThrow("how much arrived in USD");
    const { ids } = await createTransfer({
      fromAccountId: hdfc,
      toAccountId: chase,
      date: "2027-01-10",
      amount: 85000000n, // ₹8,50,000.00
      receivedAmount: 1000000n, // $10,000.00
    });
    expect(await balance(hdfc)).toBe(100000000n - 85000000n);
    expect(await balance(chase)).toBe(1000000n);
    expect(transferRateLabel((await getTransaction(ids[0]))!)).toBe("1 USD = 85.0000 INR");
    expect(transferRateLabel((await getTransaction(ids[1]))!)).toBe("1 USD = 85.0000 INR");
  });

  test("editing a transfer keeps both sides in sync", async () => {
    const a = await account({ name: "A" });
    const b = await account({ name: "B" });
    const c = await account({ name: "C" });
    const { transferGroupId, ids } = await createTransfer({
      fromAccountId: a,
      toAccountId: b,
      date: "2027-01-10",
      amount: 10000n,
    });
    const undoId = await updateTransfer(transferGroupId, {
      fromAccountId: a,
      toAccountId: c,
      date: "2027-01-12",
      amount: 12345n,
      notes: "corrected",
      status: "pending",
    });
    const [out, into] = await Promise.all(ids.map((i) => getTransaction(i)));
    expect(out).toMatchObject({
      accountId: a,
      amount: -12345n,
      date: "2027-01-12",
      status: "pending",
      notes: "corrected",
    });
    expect(into).toMatchObject({
      accountId: c,
      amount: 12345n,
      date: "2027-01-12",
      status: "pending",
      notes: "corrected",
    });
    expect(await balance(b)).toBe(0n);

    await undo(undoId);
    expect(await balance(a)).toBe(-10000n);
    expect(await balance(b)).toBe(10000n);
    expect(await balance(c)).toBe(0n);
  });

  test("deleting either side deletes both; undo restores both", async () => {
    const a = await account({ name: "A" });
    const b = await account({ name: "B" });
    const { ids } = await createTransfer({
      fromAccountId: a,
      toAccountId: b,
      date: "2027-01-10",
      amount: 10000n,
    });
    const undoId = await deleteTransactions([ids[1]]);
    expect(await search("")).toHaveLength(0);
    expect(await balance(a)).toBe(0n);
    expect(await balance(b)).toBe(0n);
    await undo(undoId);
    expect(await search("is:transfer")).toHaveLength(2);
    expect(await balance(a)).toBe(-10000n);
  });

  test("a transfer cannot be edited as a normal transaction, or go to the same account", async () => {
    const a = await account({ name: "A" });
    const b = await account({ name: "B" });
    const { ids } = await createTransfer({
      fromAccountId: a,
      toAccountId: b,
      date: "2027-01-10",
      amount: 100n,
    });
    await expect(
      updateTransaction(ids[0], { accountId: a, date: "2027-01-10", amount: -5n }),
    ).rejects.toThrow("transfer form");
    await expect(
      createTransfer({ fromAccountId: a, toAccountId: a, date: "2027-01-10", amount: 100n }),
    ).rejects.toThrow("two different accounts");
    await expect(
      createTransfer({ fromAccountId: a, toAccountId: b, date: "2027-01-10", amount: 0n }),
    ).rejects.toThrow();
  });

  test("status changes apply to both halves", async () => {
    const a = await account({ name: "A" });
    const b = await account({ name: "B" });
    const { ids } = await createTransfer({
      fromAccountId: a,
      toAccountId: b,
      date: "2027-01-10",
      amount: 100n,
      status: "pending",
    });
    await bulkSetStatus([ids[0]], "reconciled");
    expect((await getTransaction(ids[1]))!.status).toBe("reconciled");
  });
});

describe("search and filters", () => {
  let usd: string;
  let inr: string;

  beforeEach(async () => {
    usd = await account({ name: "Chase Checking", aliases: "chase visa" });
    inr = await account({ name: "HDFC Savings", currency: "INR", type: "savings" });
    const groceries = await categoryId("Groceries");
    const rideshare = await categoryId("Rideshare");
    const snacks = await categoryId("Coffee & snacks");
    const job = await categoryId("On-campus job");
    await createTransaction({
      accountId: usd,
      date: "2027-02-10",
      amount: -6012n,
      payee: "Safeway",
      categoryId: groceries,
      notes: "weekly shop",
    });
    await createTransaction({
      accountId: usd,
      date: "2027-02-11",
      amount: -1450n,
      payee: "Uber",
      categoryId: rideshare,
      tags: ["work"],
    });
    await createTransaction({
      accountId: usd,
      date: "2027-02-12",
      amount: -1299n,
      payee: "Spotify",
      categoryId: null,
      status: "pending",
    });
    await createTransaction({
      accountId: usd,
      date: "2027-02-14",
      amount: 48000n,
      payee: "JHU Payroll",
      categoryId: job,
    });
    await createTransaction({
      accountId: inr,
      date: "2027-01-20",
      amount: -4000n,
      payee: "Chai Point",
      categoryId: snacks,
      notes: "masala chai with Arjun",
    });
    await createTransaction({
      accountId: inr,
      date: "2026-12-25",
      amount: -60000n,
      payee: "Big Bazaar",
      categoryId: groceries,
    });
  });

  const payees = async (q: string) => (await search(q)).map((t) => t.payee);

  test("no filter: everything, newest first", async () => {
    expect(await payees("")).toEqual([
      "JHU Payroll",
      "Spotify",
      "Uber",
      "Safeway",
      "Chai Point",
      "Big Bazaar",
    ]);
  });

  test("text matches payee, category, tag, account and (encrypted) notes", async () => {
    expect(await payees("safe")).toEqual(["Safeway"]);
    expect(await payees("groceries")).toEqual(["Safeway", "Big Bazaar"]);
    expect(await payees("arjun")).toEqual(["Chai Point"]);
    expect(await payees("weekly shop")).toEqual(["Safeway"]);
    expect(await payees("hdfc chai")).toEqual(["Chai Point"]);
    expect(await payees("nothing-matches")).toEqual([]);
  });

  test("amount comparisons use the absolute value", async () => {
    expect(await payees(">500")).toEqual(["Big Bazaar"]);
    expect(await payees("=12.99")).toEqual(["Spotify"]);
    expect(await payees(">=14.50 <100")).toEqual(["Uber", "Safeway", "Chai Point"]);
    expect(await payees("<13")).toEqual(["Spotify"]);
  });

  test("structured filters", async () => {
    expect(await payees("category:groceries")).toEqual(["Safeway", "Big Bazaar"]);
    expect(await payees("category:food")).toEqual(["Safeway", "Chai Point", "Big Bazaar"]); // group name
    expect(await payees("tag:work")).toEqual(["Uber"]);
    expect(await payees("#work")).toEqual(["Uber"]);
    expect(await payees("account:hdfc")).toEqual(["Chai Point", "Big Bazaar"]);
    expect(await payees("account:visa")).toHaveLength(4); // alias
    expect(await payees("payee:uber")).toEqual(["Uber"]);
    expect(await payees("currency:inr")).toEqual(["Chai Point", "Big Bazaar"]);
    expect(await payees("status:pending")).toEqual(["Spotify"]);
    expect(await payees("is:uncategorized")).toEqual(["Spotify"]);
    expect(await payees("is:income")).toEqual(["JHU Payroll"]);
    expect(await payees("is:expense currency:usd")).toEqual(["Spotify", "Uber", "Safeway"]);
  });

  test("date ranges", async () => {
    expect(await payees("date:2027-01")).toEqual(["Chai Point"]);
    expect(await payees("from:2027-02-11 to:2027-02-12")).toEqual(["Spotify", "Uber"]);
    expect(await payees("date:2026")).toEqual(["Big Bazaar"]);
    expect(await payees("date:month")).toHaveLength(4);
  });

  test("filters combine with AND", async () => {
    expect(await payees("category:groceries currency:usd >50")).toEqual(["Safeway"]);
    expect(await payees("category:groceries currency:usd >100")).toEqual([]);
  });

  test("pagination", async () => {
    const first = await listTransactions(parseFilter("", TODAY), { limit: 4 });
    expect(first.items).toHaveLength(4);
    expect(first.hasMore).toBe(true);
    const rest = await listTransactions(parseFilter("", TODAY), { limit: 4, offset: 4 });
    expect(rest.items.map((t) => t.payee)).toEqual(["Chai Point", "Big Bazaar"]);
    expect(rest.hasMore).toBe(false);
  });

  test("bulk categorise skips transfers and splits, and can be undone", async () => {
    const all = await search("currency:usd");
    const savings = await account({ name: "Savings", type: "savings" });
    const { ids: transferIds } = await createTransfer({
      fromAccountId: usd,
      toAccountId: savings,
      date: "2027-02-13",
      amount: 500n,
    });
    const subscriptions = await categoryId("Subscriptions");
    const { undoId, count } = await bulkCategorize(
      [...all.map((t) => t.id), ...transferIds],
      subscriptions,
    );
    expect(count).toBe(4);
    expect(await payees("category:subscriptions")).toHaveLength(4);
    expect(await payees("is:uncategorized")).toEqual([]);
    await undo(undoId);
    expect(await payees("category:subscriptions")).toEqual([]);
    expect(await payees("is:uncategorized")).toEqual(["Spotify"]);
  });

  test("undo of a creation removes it", async () => {
    const tx = await createTransaction({
      accountId: usd,
      date: "2027-02-15",
      amount: -100n,
      payee: "Oops",
    });
    await undo(await snapshotCreated([tx]));
    expect(await payees("oops")).toEqual([]);
  });

  test("history lists changes without amounts or notes", async () => {
    const [safeway] = await search("safeway");
    await updateTransaction(safeway.id, {
      accountId: usd,
      date: safeway.date,
      amount: -7000n,
      payee: "Safeway",
      notes: "secret note",
    });
    const history = await transactionHistory(safeway.id);
    expect(history.map((h) => h.action)).toEqual(["transaction.updated", "transaction.created"]);
    expect(String(history[0].meta?.fields)).toContain("amount");
    expect(JSON.stringify(history)).not.toMatch(/7000|secret note/);
  });
});

import "../helpers/next-mocks";
import { beforeEach, describe, expect, test } from "vitest";
import { UNCATEGORIZED } from "@/lib/budget";
import { parseFilter } from "@/lib/filter";
import { getAccount } from "@/server/data/accounts";
import {
  copyPreviousMonth,
  loadBudget,
  moveMoney,
  setAssigned,
  setCategoryRollover,
} from "@/server/data/budget";
import { setManualRate } from "@/server/data/fx";
import { listGoals, saveGoal, setGoalAchieved } from "@/server/data/goals";
import {
  dueSoon,
  listRecurring,
  postDueRecurring,
  recurringSuggestions,
  saveRecurring,
  setRecurringActive,
  upcoming,
} from "@/server/data/recurring";
import {
  applyRulesToUncategorized,
  deleteRule,
  listRules,
  ruleSuggestions,
  saveRule,
} from "@/server/data/rules";
import {
  bulkCategorize,
  createTransaction,
  createTransfer,
  getTransaction,
  listTransactions,
  undo,
  updateTransaction,
} from "@/server/data/transactions";
import { account, categoryId, freshLedger } from "../helpers/fixtures";

const JAN = "2027-01-01";
const FEB = "2027-02-01";
const row = async (month: string, category: string, base = "USD") =>
  (await loadBudget(month, base)).budget.rows.get(category)!;

beforeEach(async () => {
  await freshLedger();
  await setManualRate("2026-12-01", "USD", "INR", "85");
});

describe("budget from real transactions", () => {
  test("activity, rollover and ready-to-assign across two months", async () => {
    const checking = await account({ openingBalance: "500" });
    const groceries = await categoryId("Groceries");
    const job = await categoryId("On-campus job");
    await createTransaction({
      accountId: checking,
      date: "2027-01-08",
      amount: 100000n,
      payee: "JHU",
      categoryId: job,
    });
    await createTransaction({
      accountId: checking,
      date: "2027-01-10",
      amount: -30000n,
      payee: "Safeway",
      categoryId: groceries,
    });
    await createTransaction({
      accountId: checking,
      date: "2027-02-03",
      amount: -12000n,
      payee: "Safeway",
      categoryId: groceries,
    });
    await setAssigned(JAN, groceries, 40000n, "USD");
    await setAssigned(FEB, groceries, 40000n, "USD");

    expect(await row(JAN, groceries)).toMatchObject({
      assigned: 40000n,
      activity: -30000n,
      available: 10000n,
    });
    expect(await row(FEB, groceries)).toMatchObject({
      carriedIn: 10000n,
      activity: -12000n,
      available: 38000n,
    });
    const jan = (await loadBudget(JAN, "USD")).budget;
    const feb = (await loadBudget(FEB, "USD")).budget;
    expect(jan.readyToAssign).toBe(50000n + 100000n - 40000n);
    expect(feb.readyToAssign).toBe(50000n + 100000n - 80000n);
    expect(feb.leftToSpend).toBe(10000n + 40000n - 12000n);
  });

  test("rupee spending counts against a dollar budget at the day's rate", async () => {
    const hdfc = await account({ name: "HDFC", currency: "INR" });
    const snacks = await categoryId("Coffee & snacks");
    await createTransaction({
      accountId: hdfc,
      date: "2027-01-10",
      amount: -85000n,
      payee: "Chai",
      categoryId: snacks,
    }); // ₹850 → $10
    await setAssigned(JAN, snacks, 5000n, "USD");
    expect(await row(JAN, snacks)).toMatchObject({ activity: -1000n, available: 4000n });
    // The same month viewed in rupees: budget $50 → ₹4,250; spent ₹850.
    expect(await row(JAN, snacks, "INR")).toMatchObject({ assigned: 425000n, activity: -85000n });
  });

  test("transfers, income and tracking-only accounts are not spending", async () => {
    const checking = await account({ openingBalance: "100" });
    const savings = await account({ name: "Savings", type: "savings" });
    const fd = await account({
      name: "FD",
      type: "investment",
      onBudget: false,
      openingBalance: "1000",
    });
    const groceries = await categoryId("Groceries");
    await createTransfer({
      fromAccountId: checking,
      toAccountId: savings,
      date: "2027-01-05",
      amount: 5000n,
    });
    await createTransaction({
      accountId: fd,
      date: "2027-01-06",
      amount: -2000n,
      payee: "Bank",
      categoryId: groceries,
    });
    const view = await loadBudget(JAN, "USD");
    expect(view.budget.totalSpent).toBe(0n);
    expect(view.budget.readyToAssign).toBe(10000n); // the FD's balance is not budget money
  });

  test("uncategorised spending is visible as its own row", async () => {
    const checking = await account();
    await createTransaction({
      accountId: checking,
      date: "2027-01-05",
      amount: -700n,
      payee: "Mystery",
      categoryId: null,
    });
    expect(await row(JAN, UNCATEGORIZED)).toMatchObject({ activity: -700n, available: -700n });
  });

  test("recoverable TCS is neither spending nor income", async () => {
    const hdfc = await account({ name: "HDFC", currency: "INR", openingBalance: "0" });
    await createTransaction({
      accountId: hdfc,
      date: "2027-01-05",
      amount: -5000000n,
      payee: "HDFC TCS",
      categoryId: await categoryId("TCS (recoverable)"),
    });
    const view = await loadBudget(JAN, "USD");
    expect(view.budget.totalSpent).toBe(0n);
    expect(view.budget.rows.has(await categoryId("TCS (recoverable)"))).toBe(false);
  });

  test("turning rollover off resets a category each month", async () => {
    const fun = await categoryId("Entertainment");
    await setAssigned(JAN, fun, 10000n, "USD");
    expect((await row(FEB, fun)).carriedIn).toBe(10000n);
    await setCategoryRollover(fun, false);
    expect((await row(FEB, fun)).carriedIn).toBe(0n);
  });

  test("assign, move money, copy last month — each undoable", async () => {
    const groceries = await categoryId("Groceries");
    const rent = await categoryId("Rent");
    await setAssigned(JAN, groceries, 40000n, "USD");
    const undoAssign = await setAssigned(JAN, groceries, 55000n, "USD");
    expect((await row(JAN, groceries)).assigned).toBe(55000n);
    await undo(undoAssign);
    expect((await row(JAN, groceries)).assigned).toBe(40000n);

    await expect(moveMoney(JAN, groceries, rent, 50000n, "USD")).rejects.toThrow(
      "more than is assigned",
    );
    const undoMove = await moveMoney(JAN, groceries, rent, 15000n, "USD");
    expect((await row(JAN, groceries)).assigned).toBe(25000n);
    expect((await row(JAN, rent)).assigned).toBe(15000n);
    await undo(undoMove);
    expect((await row(JAN, groceries)).assigned).toBe(40000n);
    expect((await row(JAN, rent)).assigned).toBe(0n);

    const { undoId, count } = await copyPreviousMonth(FEB);
    expect(count).toBe(1);
    expect((await row(FEB, groceries)).assigned).toBe(40000n);
    await expect(copyPreviousMonth(FEB)).rejects.toThrow("Nothing to copy");
    await undo(undoId);
    expect((await row(FEB, groceries)).assigned).toBe(0n);

    await setAssigned(JAN, groceries, 0n, "USD"); // zero removes the row
    expect((await loadBudget(JAN, "USD")).hasAnyBudget).toBe(false);
    await expect(setAssigned(JAN, groceries, -1n, "USD")).rejects.toThrow();
    await expect(setAssigned("2027-01-15", groceries, 1n, "USD")).rejects.toThrow("valid month");
  });
});

describe("rules on new transactions", () => {
  test("a rule categorises, renames the payee and tags — unless a category was chosen by hand", async () => {
    const checking = await account();
    const groceries = await categoryId("Groceries");
    const rent = await categoryId("Rent");
    await saveRule(null, {
      match: [{ field: "payee", op: "contains", value: "SAFEWAY" }],
      actions: { categoryId: groceries, payee: "Safeway", tag: "#Food" },
    });
    const auto = await createTransaction({
      accountId: checking,
      date: "2027-01-05",
      amount: -4200n,
      payee: "SAFEWAY #1234 BALTIMORE MD",
    });
    expect(await getTransaction(auto)).toMatchObject({ payee: "Safeway", tags: ["food"] });
    expect((await getTransaction(auto))!.splits[0].categoryName).toBe("Groceries");
    expect((await listRules())[0].hitCount).toBe(1);

    const manual = await createTransaction({
      accountId: checking,
      date: "2027-01-05",
      amount: -4200n,
      payee: "SAFEWAY #1234",
      categoryId: rent,
    });
    expect((await getTransaction(manual))!.splits[0].categoryName).toBe("Rent");
    expect((await getTransaction(manual))!.payee).toBe("SAFEWAY #1234");
  });

  test("rules beat the payee's remembered category; priority decides between rules", async () => {
    const checking = await account();
    const groceries = await categoryId("Groceries");
    const dining = await categoryId("Eating out");
    const gifts = await categoryId("Gifts");
    await createTransaction({
      accountId: checking,
      date: "2027-01-01",
      amount: -100n,
      payee: "Costco",
      categoryId: gifts,
    });
    await saveRule(null, {
      priority: 50,
      match: [{ field: "payee", op: "contains", value: "costco" }],
      actions: { categoryId: dining },
    });
    await saveRule(null, {
      priority: 10,
      match: [
        { field: "payee", op: "contains", value: "costco" },
        { field: "amount", op: "gt", value: "50" },
      ],
      actions: { categoryId: groceries },
    });
    const big = await createTransaction({
      accountId: checking,
      date: "2027-01-05",
      amount: -12000n,
      payee: "Costco",
    });
    const small = await createTransaction({
      accountId: checking,
      date: "2027-01-05",
      amount: -800n,
      payee: "Costco",
    });
    expect((await getTransaction(big))!.splits[0].categoryName).toBe("Groceries");
    expect((await getTransaction(small))!.splits[0].categoryName).toBe("Eating out");
  });

  test("validation, apply to existing uncategorised, delete", async () => {
    const checking = await account();
    const rideshare = await categoryId("Rideshare");
    await expect(saveRule(null, { match: [], actions: { categoryId: rideshare } })).rejects.toThrow(
      "at least one condition",
    );
    await expect(
      saveRule(null, { match: [{ field: "payee", op: "contains", value: "x" }], actions: {} }),
    ).rejects.toThrow("what the rule should do");
    await expect(
      saveRule(null, {
        match: [{ field: "payee", op: "gt", value: "5" }],
        actions: { categoryId: rideshare },
      }),
    ).rejects.toThrow("only work with Amount");

    await createTransaction({
      accountId: checking,
      date: "2027-01-05",
      amount: -1450n,
      payee: "UBER TRIP",
      categoryId: null,
    });
    await createTransaction({
      accountId: checking,
      date: "2027-01-06",
      amount: -900n,
      payee: "Corner shop",
      categoryId: null,
    });
    const id = await saveRule(null, {
      match: [{ field: "payee", op: "starts_with", value: "uber" }],
      actions: { categoryId: rideshare },
    });
    expect(await applyRulesToUncategorized()).toBe(1);
    const uncategorised = await listTransactions(parseFilter("is:uncategorized", "2027-01-10"));
    expect(uncategorised.items.map((t) => t.payee)).toEqual(["Corner shop"]);
    await deleteRule(id);
    expect(await listRules()).toEqual([]);
  });

  test("re-categorising a payee twice suggests a rule, until one exists", async () => {
    const checking = await account();
    const groceries = await categoryId("Groceries");
    const dining = await categoryId("Eating out");
    const a = await createTransaction({
      accountId: checking,
      date: "2027-01-05",
      amount: -500n,
      payee: "Giant",
      categoryId: dining,
    });
    const b = await createTransaction({
      accountId: checking,
      date: "2027-01-06",
      amount: -700n,
      payee: "Giant",
      categoryId: dining,
    });
    expect(await ruleSuggestions()).toEqual([]);
    await updateTransaction(a, {
      accountId: checking,
      date: "2027-01-05",
      amount: -500n,
      payee: "Giant",
      categoryId: groceries,
    });
    expect(await ruleSuggestions()).toEqual([]);
    await bulkCategorize([b], groceries);
    expect(await ruleSuggestions()).toEqual([
      { payee: "Giant", categoryId: groceries, categoryName: "Groceries" },
    ]);
    // Saving the same category again is not a re-categorisation.
    await bulkCategorize([a, b], groceries);
    await saveRule(null, {
      match: [{ field: "payee", op: "contains", value: "giant" }],
      actions: { categoryId: groceries },
    });
    expect(await ruleSuggestions()).toEqual([]);
  });
});

describe("recurring items", () => {
  const rent = (accountId: string, over = {}) =>
    saveRecurring(null, {
      name: "Rent",
      kind: "expense",
      accountId,
      amount: "950",
      scheduleRrule: "FREQ=MONTHLY;BYMONTHDAY=1",
      nextDate: "2027-02-01",
      ...over,
    });

  test("upcoming occurrences and the reminder window", async () => {
    const checking = await account({ openingBalance: "3000" });
    await rent(checking);
    await saveRecurring(null, {
      name: "Stipend",
      kind: "income",
      accountId: checking,
      amount: "480",
      scheduleRrule: "FREQ=WEEKLY;INTERVAL=2",
      nextDate: "2027-02-05",
    });
    const items = await listRecurring();
    expect(
      upcoming(items, "2027-01-25", "2027-03-05").map((u) => [u.recurring.name, u.date]),
    ).toEqual([
      ["Rent", "2027-02-01"],
      ["Stipend", "2027-02-05"],
      ["Stipend", "2027-02-19"],
      ["Rent", "2027-03-01"],
      ["Stipend", "2027-03-05"],
    ]);
    expect(dueSoon(items, "2027-01-28").map((r) => r.name)).toEqual([]);
    expect(dueSoon(items, "2027-01-29").map((r) => r.name)).toEqual(["Rent"]); // 3 days before
    expect(dueSoon(items, "2027-02-04").map((r) => r.name)).toEqual([]); // income is not a bill
  });

  test("a due item is posted once as pending and the schedule moves on", async () => {
    const checking = await account({ openingBalance: "3000" });
    await rent(checking, { categoryId: await categoryId("Rent") });
    expect(await postDueRecurring("2027-01-31")).toEqual({ posted: 0 });
    expect(await postDueRecurring("2027-02-01")).toEqual({ posted: 1 });
    expect(await postDueRecurring("2027-02-01")).toEqual({ posted: 0 }); // idempotent
    const [tx] = (await listTransactions()).items;
    expect(tx).toMatchObject({
      payee: "Rent",
      amount: -95000n,
      date: "2027-02-01",
      status: "pending",
    });
    expect(tx.splits[0].categoryName).toBe("Rent");
    expect(tx.recurringId).not.toBeNull();
    expect((await listRecurring())[0].nextDate).toBe("2027-03-01");
    // Pending items affect the balance but not the cleared balance.
    expect(await getAccount(checking)).toMatchObject({ balance: 205000n, clearedBalance: 300000n });
  });

  test("missed periods are caught up; stopped and expired items are left alone", async () => {
    const checking = await account();
    const id = await rent(checking);
    expect(await postDueRecurring("2027-04-15")).toEqual({ posted: 3 }); // Feb, Mar, Apr
    expect((await listRecurring())[0].nextDate).toBe("2027-05-01");
    await setRecurringActive(id, false);
    expect(await postDueRecurring("2027-08-01")).toEqual({ posted: 0 });

    await saveRecurring(null, {
      name: "Lease fee",
      kind: "expense",
      accountId: checking,
      amount: "50",
      scheduleRrule: "FREQ=MONTHLY;BYMONTHDAY=10;UNTIL=20270310",
      nextDate: "2027-02-10",
    });
    expect(await postDueRecurring("2027-06-01")).toEqual({ posted: 2 });
    expect((await listRecurring()).map((r) => r.name)).toEqual([]); // series ended → inactive
  });

  test("estimates are marked; invalid input is refused", async () => {
    const checking = await account();
    await saveRecurring(null, {
      name: "BGE",
      kind: "expense",
      accountId: checking,
      amount: "85",
      isEstimate: true,
      scheduleRrule: "FREQ=MONTHLY;BYMONTHDAY=5",
      nextDate: "2027-02-05",
    });
    await postDueRecurring("2027-02-05");
    expect((await listTransactions()).items[0].notes).toContain("Estimated");
    await expect(rent(checking, { scheduleRrule: "FREQ=HOURLY" })).rejects.toThrow(
      "isn't supported",
    );
    await expect(rent(checking, { amount: "0" })).rejects.toThrow("greater than zero");
  });

  test("suggestions come from history and disappear once set up", async () => {
    const checking = await account();
    for (const date of ["2026-11-12", "2026-12-12", "2027-01-12"]) {
      await createTransaction({
        accountId: checking,
        date,
        amount: -1299n,
        payee: "Spotify",
        categoryId: await categoryId("Subscriptions"),
      });
    }
    const [s] = await recurringSuggestions("2027-01-20");
    expect(s).toMatchObject({
      payee: "Spotify",
      amount: -1299n,
      rrule: "FREQ=MONTHLY;BYMONTHDAY=12",
    });
    await saveRecurring(null, {
      name: "Spotify",
      kind: "expense",
      accountId: checking,
      amount: "12.99",
      scheduleRrule: s.rrule,
      nextDate: s.nextDate,
    });
    expect(await recurringSuggestions("2027-01-20")).toEqual([]);
  });
});

describe("goals", () => {
  test("progress from a linked account (converted), a budget category, or by hand", async () => {
    const savings = await account({
      name: "Tuition fund",
      currency: "INR",
      type: "savings",
      openingBalance: "8,50,000",
    });
    const jacket = await categoryId("Clothing");
    await setAssigned(JAN, jacket, 12000n, "USD");
    await saveGoal(null, {
      name: "Spring tuition",
      currency: "USD",
      targetAmount: "20000",
      targetDate: "2027-05-31",
      linkedAccountId: savings,
    });
    await saveGoal(null, {
      name: "Winter jacket",
      currency: "USD",
      targetAmount: "200",
      targetDate: "",
      categoryId: jacket,
    });
    const flightId = await saveGoal(null, {
      name: "Flight home",
      currency: "INR",
      targetAmount: "90,000",
      targetDate: "2027-12-01",
      savedAmount: "30000",
    });

    const goals = await listGoals("2027-01-15", "USD");
    expect(goals[0]).toMatchObject({
      source: "account",
      sourceName: "Tuition fund",
      current: 1000000n,
    }); // ₹8.5L → $10,000
    expect(goals[0].progress).toMatchObject({ percent: 50, monthsLeft: 5, monthlyNeeded: 200000n });
    expect(goals[1]).toMatchObject({ source: "category", sourceName: "Clothing", current: 12000n });
    expect(goals[1].progress).toMatchObject({ percent: 60, monthlyNeeded: null });
    expect(goals[2]).toMatchObject({ source: "manual", current: 3000000n });
    expect(goals[2].progress).toMatchObject({
      remaining: 6000000n,
      monthsLeft: 12,
      monthlyNeeded: 500000n,
    });

    await setGoalAchieved(flightId, true);
    expect((await listGoals("2027-01-15", "USD"))[2].achieved).toBe(true);
    await expect(
      saveGoal(null, { name: "Bad", currency: "USD", targetAmount: "0", targetDate: "" }),
    ).rejects.toThrow();
  });
});

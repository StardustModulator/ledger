import { expect, test, type Page } from "@playwright/test";
import { E2E_STATE_FILE } from "./env";

// Runs after ledger.spec.ts and builds on its accounts (HDFC Savings in INR, Chase Checking in USD).
test.describe.configure({ mode: "serial" });

let page: Page;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ storageState: E2E_STATE_FILE });
  page = await context.newPage();
});
test.afterAll(async () => {
  await page.context().close();
});

test("budget: assign money, see it on the row, undo, and move between categories", async () => {
  await page.goto("/budget");
  await expect(page.getByText("Ready to assign")).toBeVisible();

  await page.getByRole("button", { name: /^Groceries/ }).click();
  const dialog = page.getByRole("dialog", { name: "Groceries" });
  await dialog.getByLabel(/^Assigned/).fill("400");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: /^Groceries/ })).toContainText("of $400");

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: /^Groceries/ })).toContainText("of $0");

  await page.getByRole("button", { name: /^Groceries/ }).click();
  await dialog.getByLabel(/^Assigned/).fill("400");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: /^Groceries/ })).toContainText("of $400");

  await page.getByRole("button", { name: /^Groceries/ }).click();
  await dialog.getByLabel("Move to category").selectOption({ label: "Eating out" });
  await dialog.getByLabel("Amount to move").fill("75");
  await dialog.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Groceries/ })).toContainText("of $325");
  await expect(page.getByRole("button", { name: /^Eating out/ })).toContainText("of $75");
});

test("budget: limits mode shows left to spend, and so does Today", async () => {
  await page.goto("/budget");
  await page.getByText("Limits", { exact: true }).click();
  await expect(page.getByText("Left to spend this month")).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("Left to spend this month")).toBeVisible();
  await page.goto("/budget");
  await page.getByText("Zero-based", { exact: true }).click();
  await expect(page.getByText("Ready to assign")).toBeVisible();
});

test("budget: month switcher keeps months separate", async () => {
  await page.goto("/budget");
  await page.getByRole("link", { name: "Next month" }).click();
  await expect(page.getByRole("button", { name: /^Eating out/ })).toContainText("rolled over");
  await expect(page.getByRole("button", { name: "Copy last month" })).toBeVisible();
});

test("recurring: add rent and see it in the next 30 days", async () => {
  await page.goto("/recurring");
  await page.getByRole("button", { name: "Add recurring item" }).click();
  const dialog = page.getByRole("dialog", { name: "New recurring item" });
  await dialog.getByLabel("Name").fill("Rent");
  await dialog.getByRole("textbox", { name: "Amount" }).fill("950");
  await dialog.getByLabel("Account").selectOption({ label: "Chase Checking · USD" });
  await dialog.getByLabel("Category").selectOption({ label: "Rent" });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Next 30 days")).toBeVisible();
  await expect(page.getByRole("button", { name: /Rent.*Every month/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Calendar" })).toBeVisible();
});

test("goals: create from a template and see what's needed", async () => {
  await page.goto("/goals");
  await page.getByRole("button", { name: "Winter jacket" }).click();
  const dialog = page.getByRole("dialog", { name: "New goal" });
  await dialog.getByLabel("Target amount").fill("200");
  await dialog.getByLabel("Saved so far").fill("50");
  await dialog.getByRole("button", { name: "Save goal" }).click();
  const card = page.getByRole("button", { name: /Winter jacket/ });
  await expect(card).toContainText("25%");
  await expect(card).toContainText("$150.00 to go");
});

test("rules: a new rule categorises the next matching entry automatically", async () => {
  await page.goto("/settings/rules");
  await page.getByRole("button", { name: "New rule" }).click();
  const dialog = page.getByRole("dialog", { name: "New rule" });
  await dialog.getByLabel("Value 1").fill("metro");
  await dialog.getByLabel("Set category").selectOption({ label: "MTA / transit" });
  await dialog.getByRole("button", { name: "Save rule" }).click();
  await expect(page.getByText("If Payee contains “metro”")).toBeVisible();

  await page.goto("/");
  await page.getByRole("button", { name: "Add transaction" }).click();
  const sheet = page.getByRole("dialog", { name: "Add transaction" });
  await sheet.getByLabel("Quick entry").fill("Metro pass 22 chase");
  await sheet.getByLabel("Quick entry").press("Enter");
  // The parser has no keyword for "pass"; the rule supplies the category on the server.
  await expect(page.getByRole("link", { name: /Metro Pass/ })).toContainText("MTA / transit");
});

test("the More menu reaches every section", async () => {
  await page.goto("/more");
  for (const name of ["Accounts", "Recurring & bills", "Goals", "Settings"]) {
    await expect(page.getByRole("link", { name: new RegExp(name) }).first()).toBeVisible();
  }
});

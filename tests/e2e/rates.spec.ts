import { expect, test, type Page } from "@playwright/test";
import { E2E_STATE_FILE } from "./env";

// Runs after planning.spec.ts. Accounts so far: HDFC Savings (INR) and Chase Checking (USD).
test.describe.configure({ mode: "serial" });

let page: Page;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ storageState: E2E_STATE_FILE });
  page = await context.newPage();
});
test.afterAll(async () => {
  await page.context().close();
});

test("without a rate, rupee balances are left out of net worth — and the app says so", async () => {
  await page.goto("/accounts");
  await expect(page.getByText(/left out: no exchange rate yet/)).toBeVisible();
});

test("enter a rate by hand; net worth then includes both currencies", async () => {
  await page.goto("/settings/currency");
  await page.getByLabel("1 USD = … INR").fill("85");
  await page.getByRole("button", { name: "Save rate" }).click();
  await expect(page.getByRole("cell", { name: "85.0000" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "entered by hand" })).toBeVisible();

  await page.goto("/accounts");
  await expect(page.getByText(/left out: no exchange rate yet/)).toHaveCount(0);
  await expect(page.getByText("Net worth")).toBeVisible();
  await expect(page.getByRole("link", { name: "USD", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  );

  // The same net worth, shown in rupees: every dollar figure × 85.
  const dollars = await page.locator("main .num").first().innerText();
  await page.getByRole("link", { name: "INR", exact: true }).click();
  await expect(page.getByRole("link", { name: "INR", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  );
  const rupees = await page.locator("main .num").first().innerText();
  const value = (s: string) => Number(s.replace(/[^0-9.]/g, ""));
  expect(rupees).toContain("₹");
  expect(Math.abs(value(rupees) - value(dollars) * 85)).toBeLessThan(1);
});

test("switching the base currency re-expresses totals without touching the entries", async () => {
  await page.goto("/transactions?q=chai");
  await expect(page.getByRole("link", { name: /Chai/ })).toContainText("−₹40.00");

  await page.goto("/settings/profile");
  await page.getByLabel("Base currency").selectOption("INR");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Profile saved" })).toBeVisible();
  await page.goto("/");
  await expect(page.locator("main").getByText(/₹/).first()).toBeVisible();
  await page.goto("/transactions?q=safeway");
  await expect(page.getByRole("link", { name: /Safeway/ }).first()).toContainText("$"); // entries keep their own currency

  await page.goto("/settings/profile");
  await page.getByLabel("Base currency").selectOption("USD");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Profile saved" })).toBeVisible();
});

test("a transaction can carry the rate the bank actually gave", async () => {
  await page.goto("/transactions?q=chai");
  await page.getByRole("link", { name: /Chai/ }).click();
  await expect(page.getByText("1 USD =")).toBeVisible();
  await page.getByLabel("Exchange rate (optional)").fill("80");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Exchange rate (optional)")).toHaveValue("80");
});

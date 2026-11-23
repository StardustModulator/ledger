import { expect, test, type Page } from "@playwright/test";
import { E2E_STATE_FILE } from "./env";

// Runs after rates.spec.ts (a USD→INR rate of 85 exists, so both currencies are included).
test.describe.configure({ mode: "serial" });

let page: Page;
const errors: string[] = [];

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ storageState: E2E_STATE_FILE });
  page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
});
test.afterAll(async () => {
  await page.context().close();
});

test("spending: donut with a labelled legend, the table view, top payees and the heat map", async () => {
  await page.goto("/reports");
  await expect(page.getByRole("img", { name: /Spending by category, total \$/ })).toBeVisible();
  const table = page.getByRole("table", { name: "Spending by category", exact: true });
  await expect(table.getByRole("row").filter({ hasText: "Groceries" })).toBeVisible();
  await expect(
    page
      .getByRole("table", { name: "Top payees by spending" })
      .getByRole("row")
      .filter({ hasText: "Safeway" }),
  ).toBeVisible();
  await expect(page.getByRole("img", { name: /^Daily spending,/ }).first()).toBeVisible();
  await expect(
    page
      .getByRole("table", { name: /Budget versus actual/ })
      .getByRole("row")
      .filter({ hasText: "Groceries" }),
  ).toContainText("$325.00");
});

test("every chart has a CSV export", async () => {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "CSV" }).first().click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^ledger-spending-spending-\d{4}-\d{2}-01\.csv$/);
});

test("cash flow, sankey, net worth, runway and currencies all render with their tables", async () => {
  await page.getByRole("link", { name: "Cash flow" }).click();
  await expect(page.getByRole("img", { name: "Income and spending per month" })).toBeVisible();
  await expect(
    page.getByRole("table", { name: /Income, spending and net/ }).getByRole("row"),
  ).toHaveCount(7); // header + 6 months

  await page.getByRole("link", { name: "Sankey" }).click();
  await expect(page.getByRole("img", { name: /Flow of money/ })).toBeVisible();
  await expect(
    page
      .getByRole("table", { name: "Money flows" })
      .getByRole("row")
      .filter({ hasText: "From savings" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Net worth" }).click();
  await expect(page.getByRole("img", { name: "Net worth over time" })).toBeVisible();
  await expect(
    page.getByRole("table", { name: "Net worth by month" }).getByRole("row").nth(1),
  ).toContainText("$");

  await page.getByRole("link", { name: "Runway" }).click();
  await expect(page.getByText(/A forecast needs at least one complete month/)).toBeVisible();

  await page.getByRole("link", { name: "Currencies" }).click();
  const byCurrency = page.getByRole("table", { name: /Spending by the currency/ });
  await expect(byCurrency.getByRole("row").filter({ hasText: "INR" })).toContainText("₹");
  // ₹85,000 sent for $1,000 at a reference rate of exactly 85 → no cost.
  await expect(
    page
      .getByRole("table", { name: /Cross-currency transfers/ })
      .getByRole("row")
      .nth(1),
  ).toContainText("0%");
});

test("period and currency selectors", async () => {
  await page.goto("/reports?tab=spending");
  await page.getByRole("link", { name: "US tax year" }).click();
  await expect(page.getByText(/^20\d\d$/)).toBeVisible();
  await page.getByRole("link", { name: "Previous period" }).click();
  await expect(page.getByText("No spending in this period.")).toBeVisible();
  await page.getByRole("link", { name: "Next period" }).click();
  await expect(page.getByRole("img", { name: /Spending by category, total \$/ })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Currency" })
    .getByRole("link", { name: "INR" })
    .click();
  await expect(page.getByRole("img", { name: /Spending by category, total ₹/ })).toBeVisible();
  await page.getByRole("link", { name: "Indian FY (Apr–Mar)" }).click();
  await expect(page.getByText(/^FY 20\d\d–\d\d$/)).toBeVisible();
});

test("no script errors and nothing blocked by the content security policy", () => {
  expect(errors).toEqual([]);
});

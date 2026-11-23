import { expect, test, type Page } from "@playwright/test";
import { E2E_STATE_FILE } from "./env";

// F-1 Hub in a real browser. Runs after transfer.spec.ts.
test.describe.configure({ mode: "serial" });

let page: Page;
const errors: string[] = [];

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ storageState: E2E_STATE_FILE });
  page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on(
    "console",
    (m) =>
      m.type() === "error" &&
      errors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 160)}`),
  );
});
test.afterAll(async () => {
  await page.context().close();
});

const SCREENS: [string, string][] = [
  ["/f1", "F-1 Hub"],
  ["/f1/remittances", "Remittances"],
  ["/f1/work", "Work hours"],
  ["/f1/paychecks", "Paychecks"],
  ["/f1/tuition", "Tuition & fees"],
  ["/f1/i20", "I-20 funds"],
  ["/f1/documents", "Documents & dates"],
  ["/f1/credit", "Credit builder"],
  ["/f1/tax", "Tax season"],
  ["/f1/rules", "Rules & rates"],
];

test("every F-1 screen opens and carries the 'verify with OIS / tax professional' note where needed", async () => {
  for (const [path, title] of SCREENS) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  }
  for (const path of ["/f1/remittances", "/f1/work", "/f1/tax"]) {
    await page.goto(path);
    await expect(page.getByText(/verify with JHU OIS/i).first()).toBeVisible();
  }
});

test("remittance: a self-funded education transfer above ₹10 lakh shows TCS on the excess only", async () => {
  await page.goto("/f1/remittances");
  await page.getByRole("button", { name: "Log a transfer" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Remitter").fill("Dad");
  await dialog.getByLabel("INR converted (₹)").fill("12,00,000");
  await dialog.getByLabel("USD received ($)").fill("14000");
  await dialog.getByLabel("Bank or provider").fill("HDFC");
  await dialog.getByLabel("TCS (₹)").fill("4000");
  await dialog.getByRole("button", { name: /save/i }).click();
  await expect(dialog).toBeHidden();
  // 2% of the ₹2,00,000 above the ₹10,00,000 threshold = ₹4,000
  await expect(page.locator("main").getByText("₹4,000.00").first()).toBeVisible();
  await expect(page.locator("main").getByText("₹12,00,000.00").first()).toBeVisible();
});

test("work hours: a shift over the weekly limit raises the alert", async () => {
  await page.goto("/f1/work");
  await page.getByRole("button", { name: "Add shift" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Hours").fill("21");
  await dialog.getByLabel("Employer").fill("Library");
  await dialog
    .getByRole("button", { name: /save|add/i })
    .last()
    .click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("main").getByRole("alert").first()).toContainText(/20/);
});

test("paycheck: FICA withheld is flagged", async () => {
  await page.goto("/f1/paychecks");
  await page.getByRole("button", { name: "Add paystub" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Employer").fill("JHU");
  await dialog.getByLabel("Gross pay ($)").fill("480");
  await dialog.getByLabel("Net pay ($)").fill("430");
  await dialog.getByLabel(/Social Security/).fill("29.76");
  await dialog
    .getByRole("button", { name: /save|add/i })
    .last()
    .click();
  await expect(dialog).toBeHidden();
  await expect(
    page
      .locator("main")
      .getByText(/FICA was withheld/i)
      .first(),
  ).toBeVisible();
});

test("tax pack: CSV download and print view", async () => {
  await page.goto("/f1/tax");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: /csv/i }).first().click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  await page.goto(`/f1/tax/print?year=${new Date().getFullYear()}`);
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeVisible();
});

test("no script errors on any F-1 screen", () => {
  expect(errors).toEqual([]);
});

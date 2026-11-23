import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { E2E_STATE_FILE } from "./env";

// "transfer" = moving data in and out: statement import, receipts, export. Runs after rates.spec.ts.
test.describe.configure({ mode: "serial" });

let page: Page;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ storageState: E2E_STATE_FILE });
  page = await context.newPage();
});
test.afterAll(async () => {
  await page.context().close();
});

async function chooseStatement() {
  await page.goto("/import");
  await page.getByLabel("Into account").selectOption({ label: "Chase Checking · USD" });
  await page.getByLabel("Statement file").setInputFiles("tests/fixtures/chase.csv");
}

test("import a Chase CSV: layout recognised, preview, import, balances updated", async () => {
  await chooseStatement();
  await expect(page.getByText("Chase layout")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "3 new" })).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "SAFEWAY #1234 BALTIMORE MD", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Import 3 transactions" }).click();
  await expect(
    page.getByRole("heading", { name: "3 transactions imported into Chase Checking" }),
  ).toBeVisible();

  await page.goto("/transactions?q=date:2027-01");
  await expect(page.getByRole("link", { name: /BGE ONLINE PMT/ })).toContainText("−$86.40");
  await expect(page.getByRole("link", { name: /JOHNS HOPKINS/ })).toContainText("+$480.00");
});

test("the same file again: every line is recognised as already imported", async () => {
  await chooseStatement();
  await expect(page.getByRole("status").filter({ hasText: "0 new" })).toContainText(
    "3 already imported",
  );
  await expect(page.getByRole("button", { name: /^Import 0 transactions/ })).toBeDisabled();
});

test("an import can be undone as a whole", async () => {
  await page.goto("/import");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(
    page.getByRole("status").filter({ hasText: "Import undone — 3 removed" }),
  ).toBeVisible();
  await page.goto("/transactions?q=date:2027-01");
  await expect(page.getByRole("heading", { name: "Nothing matches" })).toBeVisible();
});

test("attach a receipt: thumbnail appears, the file is served only to the owner", async ({
  request,
}) => {
  await page.goto("/transactions?q=safeway");
  await page
    .getByRole("link", { name: /Safeway/ })
    .first()
    .click();
  const png = await sharp({
    create: { width: 800, height: 600, channels: 3, background: "#cc8844" },
  })
    .png()
    .toBuffer();
  await page
    .getByLabel("Receipt photo or PDF")
    .setInputFiles({ name: "IMG_0001.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("status").filter({ hasText: "Receipt attached" })).toBeVisible();
  const link = page.getByRole("link", { name: "Open receipt" });
  await expect(link).toBeVisible();
  await expect(link.getByRole("img")).toHaveJSProperty("complete", true);

  const href = (await link.getAttribute("href"))!;
  const mine = await page.request.get(href);
  expect(mine.headers()["content-type"]).toBe("image/jpeg");
  expect(mine.headers()["content-security-policy"]).toContain("sandbox");
  expect((await request.get(href)).status()).toBe(404); // a stranger
});

test("files that aren't photos or PDFs are refused", async () => {
  await page.getByLabel("Receipt photo or PDF").setInputFiles({
    name: "invoice.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("<html><script>alert(1)</script></html>"),
  });
  await expect(
    page.locator("main").getByRole("alert").filter({ hasText: "Only photos" }),
  ).toBeVisible();
});

test("export: CSV and JSON download after the identity check", async () => {
  await page.goto("/settings/data");
  const [csv] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download CSV" }).click(),
  ]);
  expect(csv.suggestedFilename()).toMatch(/^ledger-transactions-\d{4}-\d{2}-\d{2}\.csv$/);
  const [json] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download JSON" }).click(),
  ]);
  expect(json.suggestedFilename()).toMatch(/^ledger-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(page.getByRole("button", { name: "Download backup" })).toBeDisabled(); // no age key in tests
});

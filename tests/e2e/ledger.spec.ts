import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { E2E_PORT, E2E_SETUP_TOKEN, E2E_STATE_FILE, E2E_UNLOCK_PATH } from "./env";

// Runs after auth.spec.ts (alphabetical) and reuses its signed-in session. Run on its own, it completes
// first-run setup itself with a virtual passkey.

const ORIGIN = `http://localhost:${E2E_PORT}`;
test.describe.configure({ mode: "serial" });

let page: Page;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext(
    existsSync(E2E_STATE_FILE) ? { storageState: E2E_STATE_FILE } : {},
  );
  page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page.goto(`/${E2E_UNLOCK_PATH}`);
  // Stand-alone run (setup not done yet): go through the wizard with a passkey only.
  if (await page.getByRole("heading", { name: "Set up Ledger" }).isVisible()) {
    await page.getByLabel("Setup token").fill(E2E_SETUP_TOKEN);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Create passkey" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Skip for now" }).click();
    await page.getByRole("button", { name: "Show my recovery codes" }).click();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("What should I call you?").fill("Shiva");
    await page.getByRole("button", { name: "Finish setup" }).click();
  }
  await expect(page).toHaveURL(`${ORIGIN}/`);
});

test.afterAll(async () => {
  await page.context().close();
});

async function addAccount(name: string, bank: string, opening: string) {
  await page.goto("/accounts/new");
  await page.getByLabel("Bank or provider").selectOption({ label: bank });
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Opening balance").fill(opening);
  await page.getByRole("button", { name: "Add account" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

/** Opens the + sheet and switches from the keypad to the full form. */
async function openFullForm() {
  await page.keyboard.press("Escape");
  await page.locator("body").press("n");
  const sheet = page.getByRole("dialog", { name: "Add transaction" });
  await sheet.getByRole("button", { name: "More options" }).click();
  return sheet;
}

test("add an Indian and a US account; currency follows the bank", async () => {
  await addAccount("HDFC Savings", "HDFC Bank", "10,00,000");
  await expect(page.getByText("₹10,00,000.00")).toBeVisible();
  await addAccount("Chase Checking", "Chase", "500");
  await expect(page.getByText("$500.00")).toBeVisible();

  await page.goto("/accounts");
  await expect(page.getByRole("heading", { name: "India" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "United States" })).toBeVisible();
});

test("add an expense from the + sheet; the balance updates", async () => {
  await page.goto("/accounts");
  const sheet = await openFullForm();
  await sheet.getByLabel(/^Amount/).fill("60.12");
  await sheet.getByLabel("Account").selectOption({ label: "Chase Checking · USD" });
  await sheet.getByLabel("Payee").fill("Safeway");
  await sheet.getByLabel("Category").selectOption({ label: "Groceries" });
  await sheet.getByLabel("Note").fill("weekly shop");
  await sheet.getByRole("button", { name: "Add transaction" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Transaction added" })).toBeVisible();

  await page.goto("/transactions");
  await expect(page.getByRole("link", { name: /Safeway/ })).toContainText("−$60.12");
  await page.goto("/accounts");
  await expect(page.getByRole("link", { name: /Chase Checking/ })).toContainText("$439.88");
});

test("the payee's category is remembered for the next entry", async () => {
  await page.goto("/transactions");
  const sheet = await openFullForm();
  await sheet.getByLabel(/^Amount/).fill("12");
  await sheet.getByLabel("Payee").fill("safeway");
  await expect(sheet.getByLabel("Category")).toHaveValue(/.+/);
  await expect(sheet.getByLabel("Category").locator("option:checked")).toHaveText("Groceries");
  await page.keyboard.press("Escape");
});

test("split one payment across categories; a mismatch is refused", async () => {
  await page.goto("/transactions");
  const sheet = await openFullForm();
  await sheet.getByLabel(/^Amount/).fill("53.00");
  await sheet.getByLabel("Account").selectOption({ label: "Chase Checking · USD" });
  await sheet.getByLabel("Payee").fill("Target");
  await sheet.getByRole("button", { name: "Split" }).click();
  await sheet.getByLabel("Category for split 1").selectOption({ label: "Groceries" });
  await sheet.getByLabel("Amount for split 1").fill("30");
  await sheet.getByLabel("Category for split 2").selectOption({ label: "Toiletries" });
  await sheet.getByLabel("Amount for split 2").fill("20");
  await expect(sheet.getByText("$3.00 left to assign")).toBeVisible();
  await sheet.getByRole("button", { name: "Add transaction" }).click();
  await expect(sheet.getByRole("alert")).toContainText("must add up");

  await sheet.getByLabel("Amount for split 2").fill("23");
  await expect(sheet.getByText("Adds up")).toBeVisible();
  await sheet.getByRole("button", { name: "Add transaction" }).click();
  await expect(page.getByRole("link", { name: /Target/ })).toContainText("Split · 2 categories");
});

test("a cross-currency transfer moves money without counting as spending", async () => {
  await page.goto("/transactions");
  const sheet = await openFullForm();
  await sheet.getByText("Transfer", { exact: true }).click();
  await sheet.getByLabel("From").selectOption({ label: "HDFC Savings · INR" });
  await sheet.getByLabel("To", { exact: true }).selectOption({ label: "Chase Checking · USD" });
  await sheet.getByLabel(/^Amount \(₹\)/).fill("85,000");
  await sheet.getByLabel(/^Amount received/).fill("1000");
  await sheet.getByRole("button", { name: "Add transfer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Transfer added" })).toBeVisible();

  await page.goto("/accounts");
  await expect(page.getByRole("link", { name: /HDFC Savings/ })).toContainText("₹9,15,000.00");
  await expect(page.getByRole("link", { name: /Chase Checking/ })).toContainText("$1,386.88");

  await page.goto("/transactions?q=is:transfer");
  await page.getByRole("link", { name: /Transfer to Chase Checking/ }).click();
  await expect(page.getByText("1 USD = 85.0000 INR")).toBeVisible();
});

test("search: text, amount and filters", async () => {
  await page.goto("/transactions");
  const search = page.getByRole("searchbox", { name: "Search transactions" });
  await search.fill("weekly");
  await search.press("Enter");
  await expect(page.getByRole("link", { name: /Safeway/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Target/ })).toHaveCount(0);

  await search.fill(">55 currency:usd is:expense");
  await search.press("Enter");
  await expect(page.getByRole("link", { name: /Safeway/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Target/ })).toHaveCount(0);

  await search.fill("nothing-like-this");
  await search.press("Enter");
  await expect(page.getByRole("heading", { name: "Nothing matches" })).toBeVisible();
});

test("delete with undo", async () => {
  await page.goto("/transactions?q=target");
  await page.getByRole("link", { name: /Target/ }).click();
  await page.getByRole("button", { name: "Delete transaction" }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByRole("link", { name: /Target/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("link", { name: /Target/ })).toBeVisible();
});

test("bulk select and categorise", async () => {
  await page.goto("/transactions?q=is:expense");
  await page.getByRole("button", { name: "Select" }).click();
  await page.getByRole("checkbox", { name: "Select Safeway" }).check();
  await page
    .getByRole("toolbar", { name: "Bulk actions" })
    .getByRole("button", { name: "Categorise" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Categorise" });
  await dialog.getByLabel("Category").selectOption({ label: "Campus dining" });
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("link", { name: /Safeway/ })).toContainText("Campus dining");
});

test("reconcile: a mismatch shows the difference, a match locks the period", async () => {
  await page.goto("/accounts");
  await page.getByRole("link", { name: /Chase Checking/ }).click();
  await page.getByRole("button", { name: "Reconcile" }).click();
  const dialog = page.getByRole("dialog", { name: "Reconcile with your bank" });
  await dialog.getByLabel("Statement balance").fill("1400");
  await dialog.getByRole("button", { name: "Compare" }).click();
  await expect(dialog.getByText("Off by $13.12")).toBeVisible();
  await dialog.getByLabel("Statement balance").fill("1386.88");
  await dialog.getByRole("button", { name: "Check again" }).click();
  await expect(dialog.getByText(/Balanced\. 3 transactions locked/)).toBeVisible();
});

test("categories can be added and archived", async () => {
  await page.goto("/settings/categories");
  await page.getByRole("button", { name: "Add category to Food" }).click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Tiffin service");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Tiffin service")).toBeVisible();
  await page.getByRole("button", { name: "Archive Tiffin service" }).click();
  await expect(page.getByRole("button", { name: "Restore Tiffin service" })).toBeVisible();
});

test.describe("daily check-in", () => {
  test("the whole check-in takes well under 60 seconds: keypad entry, typed entry, close the day", async () => {
    const started = Date.now();
    await page.goto("/");
    await expect(page.getByText("Spent this month")).toBeVisible();

    // 1. Keypad: 4 . 5 0 → suggestion chip → save
    await page.getByRole("button", { name: "Add transaction" }).click();
    const sheet = page.getByRole("dialog", { name: "Add transaction" });
    for (const key of ["4", "Decimal point", "5", "0"]) {
      await sheet
        .getByRole("group", { name: "Keypad" })
        .getByRole("button", { name: key, exact: true })
        .click();
    }
    await expect(sheet.getByRole("status", { name: "Amount" })).toContainText("4.50");
    await sheet.getByLabel("Account").selectOption({ label: "Chase Checking · USD" });
    await sheet.getByRole("button", { name: "Safeway", exact: true }).click();
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("link", { name: /Safeway.*−\$4\.50/ })).toBeVisible();

    // 2. Natural text: "chai 40" → ₹40 in the INR account, Coffee & snacks
    await page.getByRole("button", { name: "Add transaction" }).click();
    await sheet.getByLabel("Quick entry").fill("chai 40");
    await expect(sheet.getByText("₹40.00")).toBeVisible();
    await expect(sheet.getByText(/Coffee & snacks · HDFC Savings/)).toBeVisible();
    await sheet.getByLabel("Quick entry").press("Enter");
    await expect(page.getByRole("link", { name: /Chai.*−₹40\.00/ })).toBeVisible();

    // 3. Nothing else today → streak
    await page.getByRole("button", { name: "Nothing else today" }).click();
    await expect(page.getByText(/Day closed · 1-day streak/)).toBeVisible();
    await expect(page.getByText("day streak", { exact: true })).toBeAttached();

    expect(Date.now() - started).toBeLessThan(60_000);
  });

  test("typed entries understand accounts and reject nonsense", async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "Add transaction" }).click();
    const sheet = page.getByRole("dialog", { name: "Add transaction" });
    await sheet.getByLabel("Quick entry").fill("uber 14.5 chase");
    await expect(sheet.getByText("$14.50")).toBeVisible();
    await expect(sheet.getByText(/Rideshare · Chase Checking/)).toBeVisible();
    await sheet.getByLabel("Quick entry").fill("just words");
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet.getByRole("alert")).toContainText("Add an amount");
    await page.keyboard.press("Escape");
  });

  test("offline: an entry is kept on the device and synced when the connection returns", async () => {
    await page.goto("/");
    await page.getByRole("button", { name: "Add transaction" }).click();
    const sheet = page.getByRole("dialog", { name: "Add transaction" });
    await page.context().setOffline(true);
    await sheet.getByLabel("Quick entry").fill("samosa 25");
    await sheet.getByLabel("Quick entry").press("Enter");
    await expect(page.getByText(/1 entry waiting to sync/)).toBeVisible();
    await page.context().setOffline(false);
    await expect(page.getByRole("link", { name: /Samosa.*−₹25\.00/ })).toBeVisible();
    await expect(page.getByText(/waiting to sync/)).toHaveCount(0);
  });

  test("installable: manifest, icons and service worker are served to a signed-in browser only", async ({
    request,
  }) => {
    const manifest = await page.request.get("/manifest.webmanifest");
    expect(manifest.ok()).toBe(true);
    const body = await manifest.json();
    expect(body).toMatchObject({
      name: "Ledger",
      display: "standalone",
      start_url: `/${E2E_UNLOCK_PATH}`,
    });
    expect((await page.request.get("/icons/icon-512.png")).headers()["content-type"]).toBe(
      "image/png",
    );
    const sw = await page.request.get("/sw.js");
    expect(sw.ok()).toBe(true);
    expect(await sw.text()).toContain("NEVER cached");
    const offline = await page.request.get("/offline.html");
    expect(offline.headers()["content-security-policy"]).toContain("script-src 'self'");

    // A stranger gets nothing — not even the manifest that names the start URL.
    for (const path of [
      "/manifest.webmanifest",
      "/sw.js",
      "/offline.html",
      "/icons/icon-192.png",
    ]) {
      expect((await request.get(path)).status()).toBe(404);
    }
  });
});

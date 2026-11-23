import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { E2E_STATE_FILE, E2E_UNLOCK_PATH } from "./env";

// Accessibility (WCAG 2.1 A + AA) scan of every main screen, in both themes, plus keyboard flows.
test.describe.configure({ mode: "serial" });

const PAGES = [
  "/",
  "/transactions",
  "/budget",
  "/reports",
  "/reports?tab=cashflow",
  "/reports?tab=networth",
  "/accounts",
  "/accounts/new",
  "/recurring",
  "/goals",
  "/import",
  "/f1",
  "/f1/remittances",
  "/f1/work",
  "/f1/paychecks",
  "/f1/tuition",
  "/f1/i20",
  "/f1/documents",
  "/f1/credit",
  "/f1/tax",
  "/f1/rules",
  "/more",
  "/settings",
  "/settings/security",
  "/settings/categories",
  "/settings/rules",
  "/settings/profile",
  "/settings/currency",
  "/settings/data",
  "/settings/reminders",
];

let page: Page;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ storageState: E2E_STATE_FILE });
  page = await context.newPage();
});
test.afterAll(async () => {
  await page.context().close();
});

async function scan(path: string) {
  await page.goto(path);
  await page.locator("main").waitFor();
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return results.violations.map(
    (v) =>
      `${v.id}: ${v.nodes
        .map((n) => n.target.join(" "))
        .slice(0, 3)
        .join(" | ")}`,
  );
}

for (const theme of ["dark", "light"] as const) {
  test(`no accessibility violations (${theme} theme)`, async () => {
    test.setTimeout(120_000);
    await page
      .context()
      .addCookies([{ name: "theme", value: theme, url: "http://localhost:3100" }]);
    const problems: Record<string, string[]> = {};
    for (const path of PAGES) {
      const found = await scan(path);
      if (found.length) problems[path] = found;
    }
    expect(problems).toEqual({});
  });
}

test("dialogs are accessible too (quick-add sheet)", async () => {
  await page.goto("/");
  await page.getByRole("button", { name: "Add transaction" }).click();
  await page.getByRole("dialog", { name: "Add transaction" }).waitFor();
  await page.waitForTimeout(400); // let the sheet's fade-in finish before measuring contrast
  const results = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
  ).toEqual([]);
  await page.keyboard.press("Escape");
});

test("the unlock screen is accessible", async ({ browser }) => {
  const context = await browser.newContext();
  const fresh = await context.newPage();
  await fresh.goto(`/${E2E_UNLOCK_PATH}`);
  const results = await new AxeBuilder({ page: fresh }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
  await context.close();
});

test("keyboard: command palette jumps to a screen, and g-shortcuts work", async ({ browser }) => {
  const context = await browser.newContext({
    storageState: E2E_STATE_FILE,
    viewport: { width: 1280, height: 800 },
  });
  const desk = await context.newPage();
  await desk.goto("/");
  await desk.keyboard.press("Control+k");
  const palette = desk.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("budg");
  await expect(palette.getByRole("option", { name: /Go to Budget/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await desk.keyboard.press("Enter");
  await expect(desk).toHaveURL(/\/budget$/);

  await desk.locator("body").press("g");
  await desk.locator("body").press("t");
  await expect(desk).toHaveURL(/\/transactions$/);

  await desk.keyboard.press("Control+k");
  await palette.getByRole("combobox").fill("safeway");
  await desk.keyboard.press("ArrowUp"); // wraps to the last item: search
  await desk.keyboard.press("Enter");
  await expect(desk).toHaveURL(/\/transactions\?q=safeway$/);

  // Skip link is the first tab stop.
  await desk.goto("/");
  await desk.keyboard.press("Tab");
  await expect(desk.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await context.close();
});

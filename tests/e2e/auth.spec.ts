import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { generate } from "otplib";
import { checkSecurityHeaders } from "../../src/lib/header-check";
import { E2E_CRON_SECRET, E2E_PORT, E2E_SETUP_TOKEN, E2E_STATE_FILE, E2E_UNLOCK_PATH } from "./env";

const UNLOCK = `/${E2E_UNLOCK_PATH}`;
const ORIGIN = `http://localhost:${E2E_PORT}`;

test.describe.configure({ mode: "serial" });

let context: BrowserContext;
let page: Page;
let totpSecret = "";
let lastStep = 0;

/** A code for a time step that has not been used yet (codes are single-use). */
async function freshCode() {
  const step = Math.max(Math.floor(Date.now() / 30_000), lastStep + 1);
  if (step > Math.floor(Date.now() / 30_000) + 1) {
    await new Promise((r) => setTimeout(r, 30_000));
  }
  lastStep = step;
  return generate({ secret: totpSecret, epoch: step * 30 });
}

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext();
  page = await context.newPage();
  // Virtual platform authenticator (like Face ID / Touch ID) that always verifies the user.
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
});

test.afterAll(async () => {
  // Later spec files reuse this signed-in session.
  await context.storageState({ path: E2E_STATE_FILE });
  await context.close();
});

test.describe("stealth: nothing exists without a session", () => {
  for (const path of [
    "/",
    "/settings",
    "/settings/security",
    "/unlock",
    "/login",
    "/api/auth/totp",
    "/_next/static/x.js",
    "/favicon.ico",
  ]) {
    test(`GET ${path} → bare 404`, async ({ request }) => {
      const res = await request.get(path);
      expect(res.status()).toBe(404);
      const body = await res.text();
      expect(body).toContain("Not Found");
      expect(body).not.toMatch(/next|ledger|script/i);
      expect(res.headers()["x-powered-by"]).toBeUndefined();
    });
  }

  test("wrong Host header → 404, even on the unlock path", async ({ request }) => {
    const res = await request.get(UNLOCK, { headers: { host: "evil.example" } });
    expect(res.status()).toBe(404);
  });

  test("auth API is hidden without the pre-auth cookie", async ({ request }) => {
    const res = await request.post("/api/auth/totp", {
      headers: { origin: ORIGIN },
      data: { code: "123456" },
    });
    expect(res.status()).toBe(404);
  });

  test("job endpoint rejects missing and wrong secrets, accepts the right one", async ({
    request,
  }) => {
    expect((await request.post("/api/jobs/run")).status()).toBe(404);
    expect(
      (
        await request.post("/api/jobs/run", {
          headers: { authorization: "Bearer wrong-secret-value" },
        })
      ).status(),
    ).toBe(404);
    const ok = await request.post("/api/jobs/run", {
      headers: { authorization: `Bearer ${E2E_CRON_SECRET}` },
    });
    expect(ok.status()).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true });
  });

  test("robots.txt disallows everything", async ({ request }) => {
    const res = await request.get("/robots.txt");
    expect(await res.text()).toContain("Disallow: /");
  });

  test("unlock page sends the full set of security headers", async ({ request }) => {
    const res = await request.get(UNLOCK);
    expect(res.status()).toBe(200);
    expect(checkSecurityHeaders(new Headers(res.headers()), { https: false })).toEqual([]);
    expect(await res.text()).toContain('name="robots" content="noindex, nofollow');
  });
});

test("first-run wizard: token → passkey → authenticator → recovery codes → profile", async () => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await page.goto(UNLOCK);
  await expect(page.getByRole("heading", { name: "Set up Ledger" })).toBeVisible();

  await page.getByLabel("Setup token").fill("wrong-token");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("didn't match");

  await page.getByLabel("Setup token").fill(E2E_SETUP_TOKEN);
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Create a passkey" })).toBeVisible();
  await page.getByLabel("Name for this device").fill("Test phone");
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page.getByText("Passkey saved on this device.")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Add an authenticator app" })).toBeVisible();
  await page.getByRole("button", { name: "Show QR code" }).click();
  await expect(page.getByAltText(/QR code/)).toBeVisible();
  await page.getByText("Can't scan?").click();
  totpSecret = (await page.locator("code").innerText()).trim();
  expect(totpSecret).toMatch(/^[A-Z2-7]{16,}$/);
  await page.getByLabel("Six-digit code").fill(await freshCode());
  await expect(page.getByText("Authenticator app connected.")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Save your recovery codes" })).toBeVisible();
  await page.getByRole("button", { name: "Show my recovery codes" }).click();
  await expect(
    page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem"),
  ).toHaveCount(10);
  const next = page.getByRole("button", { name: "Continue" });
  await expect(next).toBeDisabled();
  await page.getByRole("checkbox").check();
  await next.click();

  await page.getByLabel("What should I call you?").fill("Shiva");
  await page.getByText("$ US dollar").click();
  await page.getByRole("button", { name: "Finish setup" }).click();

  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole("heading", { name: "Hi, Shiva" })).toBeVisible();
  // A strict CSP that blocked something would show up as a console error.
  expect(errors.filter((e) => /content security policy/i.test(e))).toEqual([]);
});

test("setup is permanently closed afterwards", async () => {
  const res = await page.request.post("/api/auth/setup-start", {
    headers: { origin: ORIGIN },
    data: { token: E2E_SETUP_TOKEN },
  });
  expect(res.status()).toBe(404);
});

test("cross-site POSTs are refused even with a valid session", async () => {
  const res = await page.request.post("/api/auth/logout", {
    headers: { origin: "https://evil.example" },
  });
  expect(res.status()).toBe(404);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Hi, Shiva" })).toBeVisible();
});

test("lock now, then unlock with the passkey", async () => {
  await page.getByRole("button", { name: "Lock now" }).first().click();
  await expect(page.getByRole("button", { name: "Unlock with passkey" })).toBeVisible();

  // Locked means gone: the app answers 404 again.
  expect((await page.request.get("/")).status()).toBe(404);

  await page.getByRole("button", { name: "Unlock with passkey" }).click();
  await expect(page).toHaveURL(`${ORIGIN}/`);
  await expect(page.getByRole("heading", { name: "Hi, Shiva" })).toBeVisible();
});

test("unlock with an authenticator code; a wrong code is refused", async () => {
  await page.getByRole("button", { name: "Lock now" }).first().click();
  await page.getByRole("button", { name: "Use authenticator code" }).click();
  await page.getByLabel("Six-digit code").fill("000000");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("didn't match");
  await page.getByLabel("Six-digit code").fill(await freshCode());
  await expect(page.getByRole("heading", { name: "Hi, Shiva" })).toBeVisible();
});

test("security settings list the passkey, this device and recent activity", async () => {
  await page.goto("/settings/security");
  await expect(page.getByText("Test phone")).toBeVisible();
  await expect(page.getByText("this device")).toBeVisible();
  await expect(page.getByText("10 of 10 unused")).toBeVisible();
  await expect(page.getByRole("cell", { name: /Setup completed/ })).toBeVisible();
  await expect(page.getByRole("cell", { name: /Failed sign-in attempt/ }).first()).toBeVisible();
});

test("privacy mode blurs amounts and survives a reload", async () => {
  await page.goto("/settings/security");
  await page.getByRole("switch", { name: "Privacy mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-privacy", "on");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-privacy", "on");
  await page.getByRole("button", { name: "Show amounts" }).first().click();
  await expect(page.locator("html")).toHaveAttribute("data-privacy", "off");
});

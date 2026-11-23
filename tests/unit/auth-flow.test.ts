import { jar, requestHeaders, resetRequest } from "../helpers/next-mocks";
import { eq } from "drizzle-orm";
import { generate } from "otplib";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { getDb, resetDbForTests, schema } from "@/db";
import { runAuthAction } from "@/server/auth/handlers";
import {
  AuthError,
  getSession,
  requireFreshAuth,
  requireSession,
  REAUTH_WINDOW_MS,
  SESSION_ABSOLUTE_MS,
} from "@/server/auth/session";

const SETUP = { token: "unit-test-setup-token" };
const T0 = new Date("2027-01-15T15:00:00Z").getTime();

async function call<T = Record<string, unknown>>(action: string, input: unknown = {}) {
  const res = await runAuthAction(action, input);
  return { status: res.status, body: (res.body ?? {}) as T };
}

const codeNow = (secret: string) => generate({ secret, epoch: Math.floor(Date.now() / 1000) });

/** Runs the wizard with TOTP only (passkeys are covered by the browser tests). */
async function completeSetup() {
  expect((await call("setup-start", SETUP)).status).toBe(200);
  const start = await call<{ secret: string }>("totp-start");
  expect(start.status).toBe(200);
  const secret = start.body.secret;
  expect((await call("totp-confirm", { code: await codeNow(secret) })).status).toBe(200);
  const recovery = await call<{ codes: string[] }>("recovery-generate");
  expect(recovery.body.codes).toHaveLength(10);
  const done = await call("setup-complete", {
    savedRecoveryCodes: true,
    displayName: "Shiva",
    baseCurrency: "USD",
    timezone: "Asia/Kolkata",
  });
  expect(done.status).toBe(200);
  return { secret, codes: recovery.body.codes };
}

const lock = () => call("logout");
const advance = (ms: number) => vi.setSystemTime(Date.now() + ms);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  resetRequest();
  await resetDbForTests();
});
afterEach(() => vi.useRealTimers());

describe("first-run setup", () => {
  test("a wrong setup token is rejected and enrolment stays hidden", async () => {
    expect((await call("setup-start", { token: "nope" })).status).toBe(401);
    expect((await call("totp-start")).status).toBe(404);
    expect((await call("recovery-generate")).status).toBe(404);
    expect((await call("passkey-register-options")).status).toBe(404);
    expect((await call("setup-complete", {})).status).toBe(404);
  });

  test("sign-in endpoints do not exist before setup", async () => {
    for (const action of ["passkey-options", "passkey-verify", "totp", "recovery"]) {
      expect((await call(action, { code: "123456" })).status).toBe(404);
    }
  });

  test("setup cannot finish without a sign-in method and recovery codes", async () => {
    await call("setup-start", SETUP);
    const profile = { savedRecoveryCodes: true, baseCurrency: "USD", timezone: "Asia/Kolkata" };
    expect((await call("setup-complete", profile)).body).toMatchObject({
      error: "no_sign_in_method",
    });
    const { body } = await call<{ secret: string }>("totp-start");
    await call("totp-confirm", { code: await codeNow(body.secret) });
    expect((await call("setup-complete", profile)).body).toMatchObject({
      error: "no_recovery_codes",
    });
    await call("recovery-generate");
    expect((await call("setup-complete", { ...profile, savedRecoveryCodes: false })).status).toBe(
      400,
    );
    expect((await call("setup-complete", profile)).status).toBe(200);
  });

  test("completing setup signs in and locks setup permanently", async () => {
    await completeSetup();
    const current = await getSession();
    expect(current?.user.displayName).toBe("Shiva");
    expect(current?.session.authMethod).toBe("setup");

    // The setup route is gone for good — even with the right token, signed in or not.
    expect((await call("setup-start", SETUP)).status).toBe(404);
    expect((await call("setup-complete", {})).status).toBe(404);
    await lock();
    expect((await call("setup-start", SETUP)).status).toBe(404);
    expect((await call("totp-start")).status).toBe(404);
  });

  test("secrets are never stored in plain text", async () => {
    const { secret, codes } = await completeSetup();
    const db = await getDb();
    const [totp] = await db.select().from(schema.totpSecret);
    expect(totp.secretEnc).toMatch(/^v1:/);
    expect(totp.secretEnc).not.toContain(secret);
    const stored = await db.select().from(schema.recoveryCode);
    expect(stored).toHaveLength(10);
    for (const row of stored) expect(row.codeHash.startsWith("$argon2id$")).toBe(true);
    expect(JSON.stringify(stored)).not.toContain(codes[0]);
    const [session] = await db.select().from(schema.session);
    expect(session.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect([...jar.values()].some((v) => v.includes(session.tokenHash))).toBe(false);
    const log = await db.select().from(schema.auditLog);
    expect(JSON.stringify(log)).not.toContain(secret);
  });
});

describe("signing in", () => {
  test("TOTP unlocks; the same code never works twice", async () => {
    const { secret } = await completeSetup();
    await lock();
    expect(await getSession()).toBeNull();

    advance(60_000);
    const code = await codeNow(secret);
    expect((await call("totp", { code })).status).toBe(200);
    expect((await getSession())?.session.authMethod).toBe("totp");

    await lock();
    expect((await call("totp", { code })).status).toBe(401);
    expect(await getSession()).toBeNull();
  });

  test("the code used to confirm setup cannot be replayed to sign in", async () => {
    const { secret } = await completeSetup();
    const code = await codeNow(secret);
    await lock();
    expect((await call("totp", { code })).status).toBe(401);
  });

  test("each recovery code works exactly once", async () => {
    const { codes } = await completeSetup();
    await lock();
    expect((await call("recovery", { code: codes[3].toLowerCase() })).status).toBe(200);
    expect((await getSession())?.session.authMethod).toBe("recovery");
    await lock();
    expect((await call("recovery", { code: codes[3] })).status).toBe(401);
    expect((await call("recovery", { code: codes[4] })).status).toBe(200);
    const db = await getDb();
    const used = (await db.select().from(schema.recoveryCode)).filter((c) => c.usedAt);
    expect(used).toHaveLength(2);
  });

  test("five wrong codes lock the IP for 15 minutes, even for the right code", async () => {
    const { secret } = await completeSetup();
    await lock();
    advance(60_000);
    for (let i = 0; i < 4; i++) expect((await call("totp", { code: "000000" })).status).toBe(401);
    const fifth = await call<{ error: string; retryAt: number }>("totp", { code: "000000" });
    expect(fifth.status).toBe(429);
    expect(fifth.body.retryAt).toBe(Date.now() + 15 * 60_000);

    expect((await call("totp", { code: await codeNow(secret) })).status).toBe(429);
    expect((await call("recovery", { code: "AAAAA-AAAAA" })).status).toBe(429);

    // A different IP is not affected…
    requestHeaders.set("x-real-ip", "198.51.100.9");
    expect((await call("totp", { code: await codeNow(secret) })).status).toBe(200);
    await lock();

    // …and the original IP may try again after the lock expires.
    requestHeaders.set("x-real-ip", "203.0.113.7");
    advance(15 * 60_000 + 1000);
    expect((await call("totp", { code: await codeNow(secret) })).status).toBe(200);

    const db = await getDb();
    const lockouts = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "auth.lockout"));
    expect(lockouts.length).toBeGreaterThan(0);
  });

  test("unknown actions look like nothing is there", async () => {
    await completeSetup();
    expect((await call("does-not-exist")).status).toBe(404);
    expect((await call("__proto__")).status).toBe(404);
    expect((await call("constructor")).status).toBe(404);
  });
});

describe("sessions", () => {
  test("a forged or unsigned cookie is not a session", async () => {
    await completeSetup();
    const [name] = [...jar.keys()].filter((k) => k.includes("session"));
    const real = jar.get(name)!;
    jar.set(name, real.split(".")[0]);
    expect(await getSession()).toBeNull();
    jar.set(name, `${real.split(".")[0]}.AAAA`);
    expect(await getSession()).toBeNull();
    jar.set(name, real);
    expect(await getSession()).not.toBeNull();
  });

  test("idle for 30 minutes → locked", async () => {
    await completeSetup();
    advance(29 * 60_000);
    expect(await getSession()).not.toBeNull(); // activity refreshes the idle timer
    advance(29 * 60_000);
    expect(await getSession()).not.toBeNull();
    advance(30 * 60_000);
    expect(await getSession()).toBeNull();
    await expect(requireSession()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  test("absolute lifetime is 12 hours no matter how active", async () => {
    await completeSetup();
    for (let elapsed = 0; elapsed < SESSION_ABSOLUTE_MS - 20 * 60_000; elapsed += 20 * 60_000) {
      advance(20 * 60_000);
      expect(await getSession()).not.toBeNull();
    }
    advance(20 * 60_000);
    expect(await getSession()).toBeNull();
  });

  test("locking revokes the session on the server, not just the cookie", async () => {
    await completeSetup();
    const [name] = [...jar.keys()].filter((k) => k.includes("session"));
    const stolen = jar.get(name)!;
    await lock();
    jar.set(name, stolen);
    expect(await getSession()).toBeNull();
  });

  test("sensitive actions need a re-auth within five minutes", async () => {
    const { secret } = await completeSetup();
    await expect(requireFreshAuth()).resolves.toBeTruthy();

    advance(REAUTH_WINDOW_MS + 1000);
    await expect(requireFreshAuth()).rejects.toBeInstanceOf(AuthError);
    expect((await call("recovery-generate")).body).toMatchObject({ error: "reauth_required" });
    expect((await call("totp-start")).status).toBe(403);
    expect((await call("passkey-register-options")).status).toBe(403);

    // Entering a TOTP code while signed in refreshes the window instead of opening a new session.
    const before = (await getSession())!.session.id;
    const res = await call("totp", { code: await codeNow(secret) });
    expect(res.body).toMatchObject({ ok: true, reauth: true });
    expect((await getSession())!.session.id).toBe(before);
    await expect(requireFreshAuth()).resolves.toBeTruthy();
    expect((await call<{ codes: string[] }>("recovery-generate")).body.codes).toHaveLength(10);
  });

  test("regenerating recovery codes invalidates the old set", async () => {
    const { codes: oldCodes } = await completeSetup();
    const { body } = await call<{ codes: string[] }>("recovery-generate");
    await lock();
    expect((await call("recovery", { code: oldCodes[0] })).status).toBe(401);
    expect((await call("recovery", { code: body.codes[0] })).status).toBe(200);
  });
});

describe("exports need a fresh identity check", () => {
  const get = async (kind: string) => {
    const { GET } = await import("@/app/api/export/[kind]/route");
    return GET(new Request(`https://ledger.test/api/export/${kind}`), {
      params: Promise.resolve({ kind }),
    });
  };

  test("signed out → 404; signed in and fresh → file; after five minutes → reauth required", async () => {
    expect((await get("json")).status).toBe(404);
    const { secret } = await completeSetup();

    const fresh = await get("json");
    expect(fresh.status).toBe(200);
    expect(fresh.headers.get("content-disposition")).toMatch(
      /^attachment; filename="ledger-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(fresh.headers.get("cache-control")).toContain("no-store");
    expect(await fresh.json()).toMatchObject({ format: "ledger-export" });
    expect((await get("transactions.csv")).headers.get("content-type")).toContain("text/csv");
    expect((await get("sessions.csv")).status).toBe(404); // only whitelisted tables
    expect((await get("backup")).status).toBe(409); // no age key configured in tests

    advance(REAUTH_WINDOW_MS + 1000);
    for (const kind of ["json", "transactions.csv", "backup"]) {
      const stale = await get(kind);
      expect(stale.status).toBe(403);
      expect(await stale.json()).toEqual({ error: "reauth_required" });
    }

    await call("totp", { code: await codeNow(secret) });
    expect((await get("json")).status).toBe(200);
    const db = await getDb();
    const exports = (await db.select().from(schema.auditLog)).filter((l) =>
      l.action.startsWith("export."),
    );
    expect(exports.map((l) => l.action).sort()).toEqual([
      "export.csv",
      "export.json",
      "export.json",
    ]);
  });
});

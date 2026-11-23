import { describe, expect, test } from "vitest";
import { checkSecurityHeaders } from "@/lib/header-check";
import {
  generateRecoveryCode,
  hashRecoveryCode,
  normalizeRecoveryCode,
  verifyRecoveryCode,
} from "@/server/auth/recovery";
import { isFreshAuth, REAUTH_WINDOW_MS, sessionState } from "@/server/auth/session";
import { BASE_SECURITY_HEADERS } from "@/server/not-found-response";
import { buildCsp } from "@/server/proxy-logic";

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const session = (over: { expiresIn?: number; seenAgo?: number; revoked?: boolean } = {}) => ({
  expiresAt: new Date(NOW + (over.expiresIn ?? 60 * MIN)),
  lastSeenAt: new Date(NOW - (over.seenAgo ?? 0)),
  revokedAt: over.revoked ? new Date(NOW - 1) : null,
});

describe("session validity", () => {
  test("fresh session is valid", () => {
    expect(sessionState(session(), 30, NOW)).toBe("valid");
  });
  test("idle timeout (30 min default, configurable)", () => {
    expect(sessionState(session({ seenAgo: 30 * MIN - 1 }), 30, NOW)).toBe("valid");
    expect(sessionState(session({ seenAgo: 30 * MIN }), 30, NOW)).toBe("idle");
    expect(sessionState(session({ seenAgo: 6 * MIN }), 5, NOW)).toBe("idle");
  });
  test("absolute expiry wins even if recently active", () => {
    expect(sessionState(session({ expiresIn: 0 }), 30, NOW)).toBe("expired");
    expect(sessionState(session({ expiresIn: -1 }), 30, NOW)).toBe("expired");
  });
  test("revoked sessions are dead immediately", () => {
    expect(sessionState(session({ revoked: true }), 30, NOW)).toBe("revoked");
  });
  test("re-auth is fresh for exactly five minutes", () => {
    expect(isFreshAuth({ reauthAt: new Date(NOW - REAUTH_WINDOW_MS + 1) }, NOW)).toBe(true);
    expect(isFreshAuth({ reauthAt: new Date(NOW - REAUTH_WINDOW_MS) }, NOW)).toBe(false);
  });
});

describe("recovery codes", () => {
  test("format: XXXXX-XXXXX without ambiguous characters", () => {
    for (let i = 0; i < 50; i++) {
      expect(generateRecoveryCode()).toMatch(/^[2-9A-HJKMNP-Z]{5}-[2-9A-HJKMNP-Z]{5}$/);
    }
  });
  test("stored as Argon2id hashes and verified regardless of case, spaces or dashes", async () => {
    const code = generateRecoveryCode();
    const hash = await hashRecoveryCode(code);
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(hash).not.toContain(normalizeRecoveryCode(code));
    expect(await verifyRecoveryCode(hash, code)).toBe(true);
    expect(await verifyRecoveryCode(hash, ` ${code.toLowerCase().replace("-", " ")} `)).toBe(true);
    expect(await verifyRecoveryCode(hash, generateRecoveryCode())).toBe(false);
    expect(await verifyRecoveryCode(hash, "")).toBe(false);
    expect(await verifyRecoveryCode("not-a-hash", code)).toBe(false);
  });
});

describe("security header checker", () => {
  const good = () =>
    new Headers({
      ...BASE_SECURITY_HEADERS,
      "Content-Security-Policy": buildCsp("abc", { dev: false, secure: true }),
    });

  test("passes for the headers the proxy sends", () => {
    expect(checkSecurityHeaders(good(), { https: true })).toEqual([]);
  });
  test("flags missing or weakened headers", () => {
    const h = good();
    h.delete("Strict-Transport-Security");
    h.set("X-Powered-By", "Next.js");
    h.set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'");
    const problems = checkSecurityHeaders(h, { https: true });
    expect(problems).toContain("missing strict-transport-security");
    expect(problems).toContain("x-powered-by must not be sent");
    expect(problems).toContain("script-src must not allow 'unsafe-inline'");
  });
});

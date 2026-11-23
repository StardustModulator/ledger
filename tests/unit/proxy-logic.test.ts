import { describe, expect, test } from "vitest";
import { buildCsp, decide, type GateConfig, type GateRequest } from "@/server/proxy-logic";

const cfg: GateConfig = {
  allowedHost: "q7m3x9vk2t.example.xyz",
  unlockPath: "abcdefghijklmnop1234",
  origin: "https://q7m3x9vk2t.example.xyz",
};

const req = (over: Partial<GateRequest> = {}): GateRequest => ({
  host: cfg.allowedHost,
  method: "GET",
  pathname: "/",
  origin: null,
  hasSession: false,
  hasPreauth: false,
  hasJobSecret: false,
  ...over,
});

const kind = (over: Partial<GateRequest>) => decide(req(over), cfg).kind;

describe("host allow-list", () => {
  test.each([
    "other.example.xyz",
    "example.xyz",
    "www.example.xyz",
    "ledger-abc123.vercel.app",
    "q7m3x9vk2t.example.xyz.evil.com",
    "",
  ])("wrong host %j → 404 even with a session", (host) => {
    expect(kind({ host, hasSession: true })).toBe("not_found");
    expect(kind({ host, pathname: `/${cfg.unlockPath}` })).toBe("not_found");
    expect(kind({ host, pathname: "/api/jobs/run", hasJobSecret: true })).toBe("not_found");
  });

  test("missing host header → 404", () => {
    expect(kind({ host: null, hasSession: true })).toBe("not_found");
  });

  test("host match is case-insensitive", () => {
    expect(kind({ host: "Q7M3X9VK2T.example.xyz", hasSession: true })).toBe("pass");
  });
});

describe("stealth mode", () => {
  const paths = [
    "/",
    "/transactions",
    "/settings/security",
    "/login",
    "/admin",
    "/api/anything",
    "/favicon.ico",
    "/manifest.webmanifest",
    "/sw.js",
    "/unlock",
    "/unlock/",
    "/_next/static/chunks/main.js",
    "/api/auth/totp",
    "/.env",
    "/wp-login.php",
  ];

  test.each(paths)("no session: %s → 404", (pathname) => {
    expect(kind({ pathname })).toBe("not_found");
  });

  test("the unlock path is the only page that answers without a session", () => {
    expect(kind({ pathname: `/${cfg.unlockPath}` })).toBe("unlock");
    expect(kind({ pathname: `/${cfg.unlockPath}/` })).toBe("not_found");
    expect(kind({ pathname: `/${cfg.unlockPath}x` })).toBe("not_found");
    expect(kind({ pathname: `/${cfg.unlockPath.toUpperCase()}` })).toBe("not_found");
  });

  test("robots.txt is public (it only says Disallow)", () => {
    expect(kind({ pathname: "/robots.txt" })).toBe("pass");
  });

  test("pre-auth cookie opens only the sign-in API and static assets", () => {
    expect(kind({ pathname: "/_next/static/chunks/main.js", hasPreauth: true })).toBe("pass");
    expect(
      kind({ pathname: "/api/auth/totp", method: "POST", origin: cfg.origin, hasPreauth: true }),
    ).toBe("pass");
    expect(kind({ pathname: "/", hasPreauth: true })).toBe("not_found");
    expect(kind({ pathname: "/settings", hasPreauth: true })).toBe("not_found");
  });

  test("installable-app files need the pre-auth cookie or a session", () => {
    for (const pathname of [
      "/manifest.webmanifest",
      "/sw.js",
      "/offline.html",
      "/offline.js",
      "/icons/icon-192.png",
    ]) {
      expect(kind({ pathname })).toBe("not_found");
      expect(kind({ pathname, hasPreauth: true })).toBe("pass");
      expect(kind({ pathname, hasSession: true })).toBe("pass");
    }
  });

  test("a session opens the app, but never the internal unlock route", () => {
    expect(kind({ pathname: "/", hasSession: true })).toBe("pass");
    expect(kind({ pathname: "/settings/security", hasSession: true })).toBe("pass");
    expect(kind({ pathname: "/unlock", hasSession: true })).toBe("not_found");
  });
});

describe("CSRF: origin check on mutating requests", () => {
  test.each(["POST", "PUT", "PATCH", "DELETE"])("%s without our origin → 404", (method) => {
    expect(kind({ method, hasSession: true, origin: null })).toBe("not_found");
    expect(kind({ method, hasSession: true, origin: "https://evil.example" })).toBe("not_found");
    expect(kind({ method, hasSession: true, origin: "https://example.xyz" })).toBe("not_found");
    expect(kind({ method, hasSession: true, origin: cfg.origin })).toBe("pass");
  });

  test("unusual methods are refused", () => {
    expect(kind({ method: "TRACE", hasSession: true })).toBe("not_found");
    expect(kind({ method: "OPTIONS", hasSession: true, origin: cfg.origin })).toBe("not_found");
  });

  test("the unlock page cannot be POSTed to", () => {
    expect(kind({ pathname: `/${cfg.unlockPath}`, method: "POST", origin: cfg.origin })).toBe(
      "not_found",
    );
  });
});

describe("job endpoints", () => {
  test("need the bearer secret; a session is not enough", () => {
    expect(kind({ pathname: "/api/jobs/run", method: "POST" })).toBe("not_found");
    expect(
      kind({ pathname: "/api/jobs/run", method: "POST", hasSession: true, origin: cfg.origin }),
    ).toBe("not_found");
    expect(kind({ pathname: "/api/jobs/run", method: "POST", hasJobSecret: true })).toBe("pass");
  });

  test("the job secret opens nothing else", () => {
    expect(kind({ pathname: "/", hasJobSecret: true })).toBe("not_found");
    expect(kind({ pathname: "/api/jobsx", hasJobSecret: true })).toBe("not_found");
  });
});

describe("content security policy", () => {
  test("production policy is strict", () => {
    const csp = buildCsp("NONCE", { dev: false, secure: true });
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'nonce-NONCE' 'strict-dynamic'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toContain("unsafe-eval");
    const scriptSrc = csp.split("; ").find((d) => d.startsWith("script-src"))!;
    expect(scriptSrc).not.toContain("unsafe-inline");
  });

  test("unsafe-eval appears only in development", () => {
    expect(buildCsp("N", { dev: true, secure: false })).toContain("'unsafe-eval'");
  });
});

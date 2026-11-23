/**
 * Pure request-gating rules for the proxy ("stealth middleware"). No framework imports, so the
 * whole policy is unit-testable. Anything not explicitly allowed is answered with a bare 404.
 */

export type GateConfig = {
  allowedHost: string;
  unlockPath: string;
  origin: string;
};

export type GateRequest = {
  host: string | null;
  method: string;
  pathname: string;
  origin: string | null;
  /** A session cookie with a valid signature is present (DB validity is checked later). */
  hasSession: boolean;
  /** A fresh pre-auth cookie (set only by the unlock page) is present. */
  hasPreauth: boolean;
  /** `Authorization: Bearer <CRON_SECRET>` matched. */
  hasJobSecret: boolean;
};

export type Decision =
  | { kind: "not_found" }
  | { kind: "pass" }
  /** Serve the unlock screen (internal rewrite) and issue a pre-auth cookie. */
  | { kind: "unlock" };

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const NOT_FOUND: Decision = { kind: "not_found" };
const PASS: Decision = { kind: "pass" };

/** Installable-app files. They carry no data, but still need a pre-auth or session cookie. */
export const PWA_FILES: ReadonlySet<string> = new Set([
  "/manifest.webmanifest",
  "/sw.js",
  "/offline.html",
  "/offline.css",
  "/offline.js",
]);

/** CSP for the static offline page (no nonce available: it is served from the service-worker cache). */
export const STATIC_PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** CSP for decrypted files (receipts, exports): nothing may run, even if a file were opened as a page. */
export const FILE_CSP = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox";
export const isFilePath = (path: string) =>
  path.startsWith("/api/receipts/") || path.startsWith("/api/export/");

/** Internal route the unlock path is rewritten to; never reachable directly. */
export const UNLOCK_INTERNAL_PATH = "/unlock";

export function decide(req: GateRequest, cfg: GateConfig): Decision {
  // Layer 4a: only the one secret host exists.
  if (!req.host || req.host.toLowerCase() !== cfg.allowedHost.toLowerCase()) return NOT_FOUND;

  const path = req.pathname;

  // Scheduler endpoints: bearer secret only (no cookies, no Origin).
  if (path === "/api/jobs" || path.startsWith("/api/jobs/")) {
    return req.hasJobSecret ? PASS : NOT_FOUND;
  }

  // CSRF: every state-changing request must come from our own origin.
  if (MUTATING.has(req.method) && req.origin !== cfg.origin) return NOT_FOUND;
  if (!["GET", "HEAD", ...MUTATING].includes(req.method)) return NOT_FOUND;

  if (path === "/robots.txt") return PASS;

  if (path === `/${cfg.unlockPath}`) {
    return req.method === "GET" || req.method === "HEAD" ? { kind: "unlock" } : NOT_FOUND;
  }
  if (path === UNLOCK_INTERNAL_PATH || path.startsWith(`${UNLOCK_INTERNAL_PATH}/`)) {
    return NOT_FOUND;
  }

  // Sign-in API, static assets and the PWA shell the unlock screen needs: pre-auth or session.
  if (
    path.startsWith("/api/auth/") ||
    path.startsWith("/_next/") ||
    path.startsWith("/__nextjs") ||
    path.startsWith("/icons/") ||
    PWA_FILES.has(path)
  ) {
    return req.hasSession || req.hasPreauth ? PASS : NOT_FOUND;
  }

  // Everything else is the app itself.
  return req.hasSession ? PASS : NOT_FOUND;
}

export function buildCsp(nonce: string, opts: { dev: boolean; secure: boolean }): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${opts.dev ? " 'unsafe-eval'" : ""}`,
    opts.dev ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ];
  if (opts.secure) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

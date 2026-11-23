import { NextResponse, type NextRequest } from "next/server";
import { cookieNames, cookieOptions, PREAUTH_TTL_MS, SIGN_PURPOSE } from "@/server/auth/cookies";
import { safeEqual, signExpiring, unsign, unsignExpiring } from "@/server/crypto";
import { BASE_SECURITY_HEADERS, notFoundResponse } from "@/server/not-found-response";
import {
  buildCsp,
  decide,
  FILE_CSP,
  isFilePath,
  STATIC_PAGE_CSP,
  UNLOCK_INTERNAL_PATH,
} from "@/server/proxy-logic";

/**
 * Layer 4 ("stealth"): runs before every request. Unknown host, no session, wrong origin →
 * a bare 404, as if nothing is deployed here. Also sets the CSP nonce and security headers.
 * The rules live in `server/proxy-logic.ts`; real session checks happen again in the app.
 */
export function proxy(request: NextRequest) {
  const allowedHost = process.env.ALLOWED_HOST ?? "";
  const unlockPath = process.env.UNLOCK_PATH ?? "";
  const origin = process.env.WEBAUTHN_ORIGIN ?? "";
  const cronSecret = process.env.CRON_SECRET ?? "";
  if (!allowedHost || unlockPath.length < 16 || !origin || !process.env.SESSION_SECRET) {
    return notFoundResponse(); // Misconfigured → fail closed.
  }
  const secure = origin.startsWith("https://");
  const names = cookieNames(secure);
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];

  const decision = decide(
    {
      host: request.headers.get("host"),
      method: request.method,
      pathname: request.nextUrl.pathname,
      origin: request.headers.get("origin"),
      hasSession: unsign(SIGN_PURPOSE.session, request.cookies.get(names.session)?.value) !== null,
      hasPreauth:
        unsignExpiring(SIGN_PURPOSE.preauth, request.cookies.get(names.preauth)?.value) !== null,
      hasJobSecret: Boolean(bearer && cronSecret.length >= 16 && safeEqual(bearer, cronSecret)),
    },
    { allowedHost, unlockPath, origin },
  );

  if (decision.kind === "not_found") return notFoundResponse();

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp =
    request.nextUrl.pathname === "/offline.html"
      ? STATIC_PAGE_CSP
      : isFilePath(request.nextUrl.pathname)
        ? FILE_CSP
        : buildCsp(nonce, { dev: process.env.NODE_ENV === "development", secure });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  let response: NextResponse;
  if (decision.kind === "unlock") {
    const url = request.nextUrl.clone();
    url.pathname = UNLOCK_INTERNAL_PATH;
    response = NextResponse.rewrite(url, { request: { headers: requestHeaders } });
    response.cookies.set(
      names.preauth,
      signExpiring(SIGN_PURPOSE.preauth, "1", PREAUTH_TTL_MS),
      cookieOptions(secure, PREAUTH_TTL_MS / 1000),
    );
  } else {
    response = NextResponse.next({ request: { headers: requestHeaders } });
  }

  response.headers.set("Content-Security-Policy", csp);
  for (const [name, value] of Object.entries(BASE_SECURITY_HEADERS)) {
    response.headers.set(name, value);
  }
  const path = request.nextUrl.pathname;
  if (path === "/sw.js") {
    response.headers.set("Cache-Control", "no-cache");
    response.headers.set("Service-Worker-Allowed", "/");
  } else if (!path.startsWith("/_next/static/") && !path.startsWith("/icons/")) {
    response.headers.set("Cache-Control", "no-store");
  }
  return response;
}

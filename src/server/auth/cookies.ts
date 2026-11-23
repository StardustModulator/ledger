import "server-only";

/**
 * Cookie names. Over HTTPS they use the `__Host-` prefix (browser-enforced: Secure, Path=/,
 * no Domain → cannot be set or read by sibling subdomains). Plain names are used on
 * http://localhost, where `__Host-` cookies are not accepted by every browser.
 */
export function cookieNames(secure: boolean) {
  const p = secure ? "__Host-" : "";
  return {
    session: `${p}session`,
    preauth: `${p}preauth`,
    setup: `${p}setup`,
    challenge: `${p}wa`,
  };
}

export function cookieOptions(secure: boolean, maxAgeSeconds?: number) {
  return {
    httpOnly: true,
    secure,
    sameSite: "strict" as const,
    path: "/",
    ...(maxAgeSeconds === undefined ? {} : { maxAge: maxAgeSeconds }),
  };
}

export const SIGN_PURPOSE = {
  session: "session",
  preauth: "preauth",
  setup: "setup",
  challenge: "wa-challenge",
  ip: "ip",
} as const;

export const PREAUTH_TTL_MS = 10 * 60_000;
export const SETUP_TTL_MS = 30 * 60_000;
export const CHALLENGE_TTL_MS = 5 * 60_000;

import "server-only";
import { and, desc, eq, gt, isNull, ne } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getDb, schema } from "@/db";
import { hmac, randomToken, sha256, sign, unsign } from "../crypto";
import { isSecureOrigin } from "../env";
import { cookieNames, cookieOptions, SIGN_PURPOSE } from "./cookies";

export const SESSION_ABSOLUTE_MS = 12 * 60 * 60_000;
export const REAUTH_WINDOW_MS = 5 * 60_000;
const TOUCH_INTERVAL_MS = 60_000;

export type AuthMethod = "passkey" | "totp" | "recovery" | "setup";
export type SessionRow = typeof schema.session.$inferSelect;
export type UserRow = typeof schema.user.$inferSelect;

/** Pure session validity check (unit-tested). */
export function sessionState(
  s: Pick<SessionRow, "expiresAt" | "lastSeenAt" | "revokedAt">,
  idleTimeoutMinutes: number,
  now: number,
): "valid" | "expired" | "idle" | "revoked" {
  if (s.revokedAt) return "revoked";
  if (s.expiresAt.getTime() <= now) return "expired";
  if (s.lastSeenAt.getTime() + idleTimeoutMinutes * 60_000 <= now) return "idle";
  return "valid";
}

export function isFreshAuth(s: Pick<SessionRow, "reauthAt">, now = Date.now()): boolean {
  return s.reauthAt.getTime() + REAUTH_WINDOW_MS > now;
}

export async function clientInfo() {
  const h = await headers();
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  return {
    ipHash: hmac(SIGN_PURPOSE.ip, ip).slice(0, 32),
    userAgent: (h.get("user-agent") ?? "").slice(0, 300),
  };
}

export const getUser = cache(async (): Promise<UserRow | null> => {
  const db = await getDb();
  const [row] = await db.select().from(schema.user).limit(1);
  return row ?? null;
});

export async function isSetupComplete(): Promise<boolean> {
  return Boolean((await getUser())?.setupCompletedAt);
}

/** Creates a session row and sets the cookie. */
export async function createSession(method: AuthMethod) {
  const db = await getDb();
  const token = randomToken(32);
  const { ipHash, userAgent } = await clientInfo();
  const now = new Date();
  const [row] = await db
    .insert(schema.session)
    .values({
      tokenHash: sha256(token),
      expiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_MS),
      ipHash,
      userAgent,
      authMethod: method,
      reauthAt: now,
    })
    .returning();
  const secure = isSecureOrigin();
  const jar = await cookies();
  // Session cookie (no Max-Age): the browser drops it on close; the server enforces timeouts.
  jar.set(cookieNames(secure).session, sign(SIGN_PURPOSE.session, token), cookieOptions(secure));
  return row;
}

/** The current valid session, or null. Cached per request. */
export const getSession = cache(
  async (): Promise<{ session: SessionRow; user: UserRow } | null> => {
    const jar = await cookies();
    const token = unsign(
      SIGN_PURPOSE.session,
      jar.get(cookieNames(isSecureOrigin()).session)?.value,
    );
    if (!token) return null;
    const user = await getUser();
    if (!user?.setupCompletedAt) return null;
    const db = await getDb();
    const [row] = await db
      .select()
      .from(schema.session)
      .where(eq(schema.session.tokenHash, sha256(token)))
      .limit(1);
    if (!row) return null;
    const now = Date.now();
    if (sessionState(row, user.idleTimeoutMinutes, now) !== "valid") return null;
    if (now - row.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await db
        .update(schema.session)
        .set({ lastSeenAt: new Date(now) })
        .where(eq(schema.session.id, row.id));
    }
    return { session: row, user };
  },
);

/** For pages and layouts: anything without a valid session looks like it doesn't exist. */
export async function requireSession() {
  const current = await getSession();
  if (!current) notFound();
  return current;
}

export class AuthError extends Error {
  constructor(public code: "unauthenticated" | "reauth_required") {
    super(code);
  }
}

/** For Server Actions: throws instead of rendering a 404. */
export async function requireSessionForAction() {
  const current = await getSession();
  if (!current) throw new AuthError("unauthenticated");
  return current;
}

/** Sensitive actions need a passkey/TOTP check within the last 5 minutes. */
export async function requireFreshAuth() {
  const current = await requireSessionForAction();
  if (!isFreshAuth(current.session)) throw new AuthError("reauth_required");
  return current;
}

export async function markReauthenticated(sessionId: string) {
  const db = await getDb();
  await db
    .update(schema.session)
    .set({ reauthAt: new Date() })
    .where(eq(schema.session.id, sessionId));
}

export async function revokeSession(sessionId: string) {
  const db = await getDb();
  await db
    .update(schema.session)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.session.id, sessionId), isNull(schema.session.revokedAt)));
}

export async function revokeOtherSessions(keepId: string) {
  const db = await getDb();
  await db
    .update(schema.session)
    .set({ revokedAt: new Date() })
    .where(and(ne(schema.session.id, keepId), isNull(schema.session.revokedAt)));
}

export async function clearSessionCookie() {
  const jar = await cookies();
  const secure = isSecureOrigin();
  // `__Host-` cookies can only be overwritten with Secure + Path=/, so expire it explicitly.
  jar.set(cookieNames(secure).session, "", cookieOptions(secure, 0));
}

/** Sessions that would still be accepted right now. */
export async function listActiveSessions(idleTimeoutMinutes: number) {
  const db = await getDb();
  const now = Date.now();
  const rows = await db
    .select()
    .from(schema.session)
    .where(and(isNull(schema.session.revokedAt), gt(schema.session.expiresAt, new Date(now))))
    .orderBy(desc(schema.session.lastSeenAt));
  return rows.filter((s) => sessionState(s, idleTimeoutMinutes, now) === "valid");
}

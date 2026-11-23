import "server-only";
import { and, desc, eq, gte } from "drizzle-orm";
import { getDb, schema } from "@/db";

export const RATE_LIMIT = {
  /** Failures allowed per IP before the first lock. */
  perIpFailures: 5,
  /** First lock length; doubles for every further `perIpFailures` failures. */
  baseLockMs: 15 * 60_000,
  maxLockMs: 24 * 60 * 60_000,
  /** Failures from anywhere (since the last success) that lock sign-in for everyone. */
  globalFailures: 20,
  globalLockMs: 60 * 60_000,
  /** How far back attempts are considered. */
  lookbackMs: 24 * 60 * 60_000,
} as const;

export type Attempt = { at: number; success: boolean };
export type Verdict =
  { allowed: true } | { allowed: false; reason: "ip" | "global"; retryAt: number };

/** Failures since the most recent success, newest first input not required. */
function failuresSinceLastSuccess(attempts: Attempt[], now: number): number[] {
  const recent = attempts
    .filter((a) => a.at <= now && a.at > now - RATE_LIMIT.lookbackMs)
    .sort((a, b) => a.at - b.at);
  const lastSuccess = recent.findLastIndex((a) => a.success);
  return recent.slice(lastSuccess + 1).map((a) => a.at);
}

/**
 * Pure lockout policy.
 * Per IP: 5 failures → locked 15 min; 10 → 30 min; 15 → 60 min … (capped at 24 h).
 * Global: 20 failures since the last successful sign-in → everything locked for 1 h.
 */
export function evaluate(ipAttempts: Attempt[], allAttempts: Attempt[], now: number): Verdict {
  const global = failuresSinceLastSuccess(allAttempts, now);
  if (global.length >= RATE_LIMIT.globalFailures) {
    const retryAt = global[global.length - 1] + RATE_LIMIT.globalLockMs;
    if (retryAt > now) return { allowed: false, reason: "global", retryAt };
  }
  const mine = failuresSinceLastSuccess(ipAttempts, now);
  if (mine.length >= RATE_LIMIT.perIpFailures) {
    const level = Math.floor(mine.length / RATE_LIMIT.perIpFailures) - 1;
    const lock = Math.min(RATE_LIMIT.baseLockMs * 2 ** level, RATE_LIMIT.maxLockMs);
    const retryAt = mine[mine.length - 1] + lock;
    if (retryAt > now) return { allowed: false, reason: "ip", retryAt };
  }
  return { allowed: true };
}

export async function checkRateLimit(ipHash: string, now = Date.now()): Promise<Verdict> {
  const db = await getDb();
  const rows = await db
    .select({
      ipHash: schema.authAttempt.ipHash,
      at: schema.authAttempt.createdAt,
      success: schema.authAttempt.success,
    })
    .from(schema.authAttempt)
    .where(gte(schema.authAttempt.createdAt, new Date(now - RATE_LIMIT.lookbackMs)))
    .orderBy(desc(schema.authAttempt.createdAt))
    .limit(500);
  const all = rows.map((r) => ({ at: r.at.getTime(), success: r.success }));
  const mine = rows
    .filter((r) => r.ipHash === ipHash)
    .map((r) => ({ at: r.at.getTime(), success: r.success }));
  return evaluate(mine, all, now);
}

export async function recordAttempt(ipHash: string, kind: string, success: boolean) {
  const db = await getDb();
  await db.insert(schema.authAttempt).values({ ipHash, kind, success });
}

/** Break-glass / successful recovery: forget failures for an IP. */
export async function clearFailures(ipHash: string) {
  const db = await getDb();
  await db
    .delete(schema.authAttempt)
    .where(and(eq(schema.authAttempt.ipHash, ipHash), eq(schema.authAttempt.success, false)));
}

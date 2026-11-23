import { describe, expect, test } from "vitest";
import { evaluate, RATE_LIMIT, type Attempt } from "@/server/auth/ratelimit";

const MIN = 60_000;
const NOW = 1_800_000_000_000;
const fails = (n: number, endAt = NOW, gapMs = 1000): Attempt[] =>
  Array.from({ length: n }, (_, i) => ({ at: endAt - (n - 1 - i) * gapMs, success: false }));

describe("lockout policy", () => {
  test("four failures are still allowed", () => {
    expect(evaluate(fails(4), fails(4), NOW)).toEqual({ allowed: true });
  });

  test("the fifth failure locks that IP for 15 minutes from the last failure", () => {
    const attempts = fails(5);
    expect(evaluate(attempts, attempts, NOW)).toEqual({
      allowed: false,
      reason: "ip",
      retryAt: NOW + 15 * MIN,
    });
    expect(evaluate(attempts, attempts, NOW + 15 * MIN - 1).allowed).toBe(false);
    expect(evaluate(attempts, attempts, NOW + 15 * MIN).allowed).toBe(true);
  });

  test("back-off doubles: 10 failures → 30 min, 15 → 60 min", () => {
    const ten = fails(10);
    expect(evaluate(ten, ten, NOW)).toMatchObject({ retryAt: NOW + 30 * MIN });
    const fifteen = fails(15);
    expect(evaluate(fifteen, fifteen, NOW)).toMatchObject({ retryAt: NOW + 60 * MIN });
  });

  test("back-off is capped at 24 hours", () => {
    const many = fails(19).concat([]);
    const huge = [...fails(60, NOW, 10)];
    expect(evaluate(many, [], NOW)).toMatchObject({ reason: "ip" });
    const verdict = evaluate(huge, [], NOW);
    expect(verdict).toMatchObject({ retryAt: NOW + RATE_LIMIT.maxLockMs });
  });

  test("a successful sign-in resets the failure count", () => {
    const attempts: Attempt[] = [
      ...fails(4, NOW - 10 * MIN),
      { at: NOW - 5 * MIN, success: true },
      ...fails(4),
    ];
    expect(evaluate(attempts, attempts, NOW)).toEqual({ allowed: true });
  });

  test("failures older than 24 hours are forgotten", () => {
    const old = fails(5, NOW - RATE_LIMIT.lookbackMs - 1);
    expect(evaluate(old, old, NOW)).toEqual({ allowed: true });
  });

  test("another IP is unaffected by one IP's lock", () => {
    expect(evaluate([], fails(5), NOW)).toEqual({ allowed: true });
  });

  test("20 failures from anywhere lock sign-in globally for an hour", () => {
    const all = fails(20);
    expect(evaluate([], all, NOW)).toEqual({
      allowed: false,
      reason: "global",
      retryAt: NOW + 60 * MIN,
    });
    expect(evaluate([], all, NOW + 60 * MIN).allowed).toBe(true);
    expect(evaluate([], fails(19), NOW)).toEqual({ allowed: true });
  });

  test("a success anywhere clears the global counter", () => {
    const all: Attempt[] = [
      ...fails(19, NOW - MIN),
      { at: NOW - 30_000, success: true },
      ...fails(3),
    ];
    expect(evaluate([], all, NOW)).toEqual({ allowed: true });
  });
});

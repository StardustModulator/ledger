import { generate } from "otplib";
import { describe, expect, test } from "vitest";
import { newTotpSecret, TOTP_PERIOD, totpUri, verifyTotp } from "@/server/auth/totp";

const secret = newTotpSecret();
const T = 1_800_000_000_000; // fixed "now" in ms
const stepOf = (ms: number) => Math.floor(ms / 1000 / TOTP_PERIOD);
const codeAt = (ms: number) => generate({ secret, epoch: Math.floor(ms / 1000) });

describe("TOTP", () => {
  test("accepts the current code and reports its time step", async () => {
    const result = await verifyTotp(secret, await codeAt(T), 0, T);
    expect(result).toEqual({ ok: true, step: stepOf(T) });
  });

  test("accepts codes one step early or late, but not two", async () => {
    expect((await verifyTotp(secret, await codeAt(T - 30_000), 0, T)).ok).toBe(true);
    expect((await verifyTotp(secret, await codeAt(T + 30_000), 0, T)).ok).toBe(true);
    expect((await verifyTotp(secret, await codeAt(T - 90_000), 0, T)).ok).toBe(false);
    expect((await verifyTotp(secret, await codeAt(T + 90_000), 0, T)).ok).toBe(false);
  });

  test("rejects a code that was already used (replay)", async () => {
    const code = await codeAt(T);
    const first = await verifyTotp(secret, code, 0, T);
    expect(first.ok).toBe(true);
    const lastUsedStep = first.ok ? first.step : 0;
    expect((await verifyTotp(secret, code, lastUsedStep, T)).ok).toBe(false);
    // …and an older code from the tolerance window can't be used afterwards either.
    expect((await verifyTotp(secret, await codeAt(T - 30_000), lastUsedStep, T)).ok).toBe(false);
    // The next step's code works.
    expect((await verifyTotp(secret, await codeAt(T + 30_000), lastUsedStep, T + 30_000)).ok).toBe(
      true,
    );
  });

  test("rejects malformed input and wrong secrets", async () => {
    for (const bad of ["", "12345", "1234567", "abcdef", "12 34"]) {
      expect((await verifyTotp(secret, bad, 0, T)).ok).toBe(false);
    }
    expect((await verifyTotp(newTotpSecret(), await codeAt(T), 0, T)).ok).toBe(false);
  });

  test("tolerates spaces typed between digit groups", async () => {
    const code = await codeAt(T);
    expect((await verifyTotp(secret, `${code.slice(0, 3)} ${code.slice(3)}`, 0, T)).ok).toBe(true);
  });

  test("provisioning URI is a standard otpauth URL", () => {
    const uri = totpUri(secret, "Ledger");
    expect(uri.startsWith("otpauth://totp/")).toBe(true);
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain("issuer=Ledger");
  });
});

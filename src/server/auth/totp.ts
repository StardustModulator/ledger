import "server-only";
import { generateSecret, generateURI, verify } from "otplib";

export const TOTP_PERIOD = 30;

export function newTotpSecret(): string {
  return generateSecret();
}

export function totpUri(secret: string, label: string): string {
  return generateURI({ issuer: "Ledger", label, secret });
}

export type TotpResult = { ok: true; step: number } | { ok: false };

/**
 * Verifies a 6-digit code with a ±1 step window and replay protection:
 * a code from time step ≤ `lastUsedStep` is always rejected, so no code works twice.
 */
export async function verifyTotp(
  secret: string,
  code: string,
  lastUsedStep: number,
  nowMs = Date.now(),
): Promise<TotpResult> {
  const token = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(token)) return { ok: false };
  try {
    const result = await verify({
      secret,
      token,
      epoch: Math.floor(nowMs / 1000),
      period: TOTP_PERIOD,
      epochTolerance: TOTP_PERIOD,
      afterTimeStep: lastUsedStep,
    });
    if (!result.valid) return { ok: false };
    const step =
      "timeStep" in result && typeof result.timeStep === "number"
        ? result.timeStep
        : Math.floor(nowMs / 1000 / TOTP_PERIOD);
    return { ok: true, step };
  } catch {
    return { ok: false };
  }
}

import "server-only";
import { randomInt } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";

// No 0/O/1/I/L to avoid transcription mistakes.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const RECOVERY_CODE_COUNT = 10;

/** `XXXXX-XXXXX` — 10 symbols from a 31-letter alphabet (~49.5 bits). */
export function generateRecoveryCode(): string {
  const chars = Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]);
  return `${chars.slice(0, 5).join("")}-${chars.slice(5).join("")}`;
}

export function normalizeRecoveryCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Argon2id (the @node-rs/argon2 default algorithm) with OWASP-recommended parameters. */
export function hashRecoveryCode(code: string): Promise<string> {
  return hash(normalizeRecoveryCode(code), { memoryCost: 19_456, timeCost: 2, parallelism: 1 });
}

export async function verifyRecoveryCode(codeHash: string, input: string): Promise<boolean> {
  const normalized = normalizeRecoveryCode(input);
  if (normalized.length !== 10) return false;
  try {
    return await verify(codeHash, normalized);
  } catch {
    return false;
  }
}

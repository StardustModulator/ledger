import "server-only";
import { z } from "zod";
import { isISODate } from "@/lib/dates";
import { parseAmount } from "@/lib/money";
import { UserError } from "../../action";

export const requiredDate = (message = "Pick a valid date") =>
  z.string().refine(isISODate, message);
export const optionalDate = (message = "Pick a valid date") =>
  z.string().refine((v) => v === "" || isISODate(v), message);
export const shortText = (max = 80) => z.string().trim().max(max);
export const last4 = z
  .string()
  .trim()
  .refine((v) => v === "" || /^[A-Za-z0-9]{4}$/.test(v), "Enter only the last 4 characters");

/** First validation message as a `UserError`, or the parsed data. */
export function parseForm<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
  return parsed.data;
}

/**
 * An amount typed by the user, in minor units. Blank means zero unless `required`.
 * Negative amounts are never valid in the F-1 Hub.
 */
export function amount(
  input: string,
  currency: "USD" | "INR",
  label: string,
  opts: { required?: boolean } = {},
): bigint {
  if (input.trim() === "") {
    if (opts.required) throw new UserError(`Enter ${label}.`);
    return 0n;
  }
  const minor = parseAmount(input, currency);
  if (minor === null || minor < 0n) throw new UserError(`${label} doesn't look right.`);
  if (opts.required && minor === 0n) throw new UserError(`${label} must be greater than zero.`);
  return minor;
}

import "server-only";
import { z } from "zod";

const base64Key = (minBytes: number) =>
  z.string().refine((v) => Buffer.from(v, "base64").length >= minBytes, {
    message: `must be base64 of at least ${minBytes} bytes`,
  });

const schema = z.object({
  APP_ENCRYPTION_KEY: base64Key(32),
  SESSION_SECRET: base64Key(32),
  SETUP_TOKEN: z.string().optional(),
  ALLOWED_HOST: z.string().min(1),
  UNLOCK_PATH: z.string().regex(/^[A-Za-z0-9_-]{16,}$/, "16+ letters, digits, - or _"),
  WEBAUTHN_RP_ID: z.string().min(1),
  WEBAUTHN_ORIGIN: z.url(),
  CRON_SECRET: z.string().min(16),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Validated server configuration. Throws (without echoing values) if anything is missing. */
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment configuration — ${problems.join("; ")}`);
  }
  cached = parsed.data;
  return cached;
}

export const isProduction = () => process.env.NODE_ENV === "production";

/** True when served over HTTPS (production, or any non-localhost origin). */
export const isSecureOrigin = () => env().WEBAUTHN_ORIGIN.startsWith("https://");

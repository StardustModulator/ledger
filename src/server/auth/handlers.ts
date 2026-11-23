import "server-only";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import QRCode from "qrcode";
import { z } from "zod";
import { getDb, schema } from "@/db";
import {
  decryptField,
  encryptField,
  safeEqual,
  sha256,
  signExpiring,
  unsignExpiring,
} from "../crypto";
import { env, isSecureOrigin } from "../env";
import { seedDefaults } from "../data/seed";
import { audit } from "./audit";
import {
  CHALLENGE_TTL_MS,
  cookieNames,
  cookieOptions,
  SETUP_TTL_MS,
  SIGN_PURPOSE,
} from "./cookies";
import { checkRateLimit, recordAttempt } from "./ratelimit";
import {
  generateRecoveryCode,
  hashRecoveryCode,
  RECOVERY_CODE_COUNT,
  verifyRecoveryCode,
} from "./recovery";
import {
  clearSessionCookie,
  clientInfo,
  createSession,
  getSession,
  getUser,
  isFreshAuth,
  markReauthenticated,
  revokeSession,
  type AuthMethod,
} from "./session";
import { newTotpSecret, totpUri, verifyTotp } from "./totp";

/** Result of an auth action: JSON body + HTTP status. `status: 404` renders the bare not-found. */
export type ActionResult = { status: number; body?: unknown };
const ok = (body: unknown = { ok: true }): ActionResult => ({ status: 200, body });
const fail = (status: number, error: string, extra: object = {}): ActionResult => ({
  status,
  body: { error, ...extra },
});
const HIDDEN: ActionResult = { status: 404 };

async function setSignedCookie(
  name: keyof ReturnType<typeof cookieNames>,
  purpose: string,
  payload: string,
  ttlMs: number,
) {
  const secure = isSecureOrigin();
  (await cookies()).set(
    cookieNames(secure)[name],
    signExpiring(purpose, payload, ttlMs),
    cookieOptions(secure, Math.floor(ttlMs / 1000)),
  );
}

async function readSignedCookie(name: keyof ReturnType<typeof cookieNames>, purpose: string) {
  const secure = isSecureOrigin();
  return unsignExpiring(purpose, (await cookies()).get(cookieNames(secure)[name])?.value);
}

async function clearCookie(name: keyof ReturnType<typeof cookieNames>) {
  const secure = isSecureOrigin();
  (await cookies()).set(cookieNames(secure)[name], "", cookieOptions(secure, 0));
}

/** Guards an attempt with the lockout policy. Returns a response if the caller must stop. */
async function throttle(ipHash: string): Promise<ActionResult | null> {
  const verdict = await checkRateLimit(ipHash);
  if (verdict.allowed) return null;
  return fail(429, "too_many_attempts", { retryAt: verdict.retryAt });
}

async function failedAttempt(ipHash: string, kind: string): Promise<ActionResult> {
  await recordAttempt(ipHash, kind, false);
  await audit("auth.failed", { meta: { kind } });
  const verdict = await checkRateLimit(ipHash);
  if (!verdict.allowed) {
    await audit("auth.lockout", { meta: { scope: verdict.reason } });
    return fail(429, "too_many_attempts", { retryAt: verdict.retryAt });
  }
  return fail(401, "invalid");
}

/** Either starts a session, or — if one is already open — refreshes its re-auth timestamp. */
async function succeed(ipHash: string, method: AuthMethod): Promise<ActionResult> {
  await recordAttempt(ipHash, method, true);
  const current = await getSession();
  if (current) {
    await markReauthenticated(current.session.id);
    await audit("auth.reauth", { meta: { method } });
    return ok({ ok: true, reauth: true });
  }
  await createSession(method);
  await clearCookie("preauth");
  await audit("auth.login", { meta: { method } });
  return ok();
}

/**
 * Who may enrol credentials (passkey / TOTP / recovery codes):
 *  - first-run: holder of a valid setup cookie while setup is not complete
 *  - afterwards: a signed-in session that re-authenticated in the last 5 minutes
 */
async function enrolmentGate(): Promise<"setup" | "session" | ActionResult> {
  const user = await getUser();
  if (!user?.setupCompletedAt) {
    return (await readSignedCookie("setup", SIGN_PURPOSE.setup)) ? "setup" : HIDDEN;
  }
  const current = await getSession();
  if (!current) return HIDDEN;
  return isFreshAuth(current.session) ? "session" : fail(403, "reauth_required");
}

// ── First-run setup ─────────────────────────────────────────────────────────

async function setupStart(input: unknown): Promise<ActionResult> {
  const user = await getUser();
  if (user?.setupCompletedAt) return HIDDEN;
  const parsed = z.object({ token: z.string().min(1).max(200) }).safeParse(input);
  if (!parsed.success) return fail(400, "bad_request");
  const { ipHash } = await clientInfo();
  const blocked = await throttle(ipHash);
  if (blocked) return blocked;

  const envToken = env().SETUP_TOKEN;
  const matchesEnv = Boolean(envToken) && safeEqual(parsed.data.token, envToken!);
  const matchesDb =
    Boolean(user?.setupTokenHash) && safeEqual(sha256(parsed.data.token), user!.setupTokenHash!);
  if (!matchesEnv && !matchesDb) return failedAttempt(ipHash, "setup");

  await recordAttempt(ipHash, "setup", true);
  await setSignedCookie("setup", SIGN_PURPOSE.setup, "1", SETUP_TTL_MS);
  return ok();
}

async function setupComplete(input: unknown): Promise<ActionResult> {
  const existing = await getUser();
  if (existing?.setupCompletedAt) return HIDDEN;
  if (!(await readSignedCookie("setup", SIGN_PURPOSE.setup))) return HIDDEN;
  const parsed = z
    .object({
      savedRecoveryCodes: z.literal(true),
      displayName: z.string().trim().max(60).default(""),
      baseCurrency: z.enum(["USD", "INR"]),
      timezone: z.string().min(1).max(64),
    })
    .safeParse(input);
  if (!parsed.success) return fail(400, "bad_request");

  const db = await getDb();
  const [passkeys, totps, codes] = await Promise.all([
    db.select({ id: schema.passkey.id }).from(schema.passkey),
    db
      .select({ id: schema.totpSecret.id })
      .from(schema.totpSecret)
      .where(isNotNull(schema.totpSecret.confirmedAt)),
    db.select({ id: schema.recoveryCode.id }).from(schema.recoveryCode),
  ]);
  if (passkeys.length + totps.length === 0) return fail(409, "no_sign_in_method");
  if (codes.length === 0) return fail(409, "no_recovery_codes");

  const values = {
    displayName: parsed.data.displayName,
    baseCurrency: parsed.data.baseCurrency,
    timezone: parsed.data.timezone,
    locale: parsed.data.baseCurrency === "INR" ? "en-IN" : "en-US",
    setupCompletedAt: new Date(),
    setupTokenHash: null,
  };
  if (existing) await db.update(schema.user).set(values).where(eq(schema.user.id, existing.id));
  else await db.insert(schema.user).values(values);

  await seedDefaults();
  await clearCookie("setup");
  await audit("setup.completed", {
    meta: { passkeys: passkeys.length, totp: totps.length > 0 },
  });
  await createSession("setup");
  await clearCookie("preauth");
  return ok();
}

// ── Passkeys ────────────────────────────────────────────────────────────────

async function passkeyRegisterOptions(): Promise<ActionResult> {
  const gate = await enrolmentGate();
  if (typeof gate !== "string") return gate;
  const db = await getDb();
  const existing = await db.select().from(schema.passkey);
  const options = await generateRegistrationOptions({
    rpName: "Ledger",
    rpID: env().WEBAUTHN_RP_ID,
    userName: "ledger",
    userDisplayName: "Ledger",
    // Stable handle so every passkey belongs to the same (single) account.
    userID: new TextEncoder().encode("ledger-owner"),
    attestationType: "none",
    excludeCredentials: existing.map((p) => ({
      id: p.credentialId,
      transports: p.transports,
    })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  await setSignedCookie(
    "challenge",
    SIGN_PURPOSE.challenge,
    `reg:${options.challenge}`,
    CHALLENGE_TTL_MS,
  );
  return ok(options);
}

async function passkeyRegisterVerify(input: unknown): Promise<ActionResult> {
  const gate = await enrolmentGate();
  if (typeof gate !== "string") return gate;
  const parsed = z
    .object({ response: z.looseObject({ id: z.string() }), deviceName: z.string().trim().max(60) })
    .safeParse(input);
  const challenge = await readSignedCookie("challenge", SIGN_PURPOSE.challenge);
  await clearCookie("challenge");
  if (!parsed.success || !challenge?.startsWith("reg:")) return fail(400, "bad_request");
  try {
    const result = await verifyRegistrationResponse({
      // Shape is validated by the library itself.
      response: parsed.data.response as never,
      expectedChallenge: challenge.slice(4),
      expectedOrigin: env().WEBAUTHN_ORIGIN,
      expectedRPID: env().WEBAUTHN_RP_ID,
      requireUserVerification: true,
    });
    if (!result.verified || !result.registrationInfo) return fail(400, "not_verified");
    const { credential } = result.registrationInfo;
    const db = await getDb();
    const [row] = await db
      .insert(schema.passkey)
      .values({
        credentialId: credential.id,
        publicKey: credential.publicKey,
        counter: credential.counter,
        transports: credential.transports ?? [],
        deviceName: parsed.data.deviceName || "Passkey",
      })
      .returning({ id: schema.passkey.id });
    await audit("passkey.added", { entity: "passkey", entityId: row.id });
    return ok();
  } catch {
    return fail(400, "not_verified");
  }
}

async function passkeyOptions(): Promise<ActionResult> {
  if (!(await getUser())?.setupCompletedAt) return HIDDEN;
  const options = await generateAuthenticationOptions({
    rpID: env().WEBAUTHN_RP_ID,
    userVerification: "required",
    // Discoverable credentials: the browser offers whichever passkey the device holds.
    allowCredentials: [],
  });
  await setSignedCookie(
    "challenge",
    SIGN_PURPOSE.challenge,
    `auth:${options.challenge}`,
    CHALLENGE_TTL_MS,
  );
  return ok(options);
}

async function passkeyVerify(input: unknown): Promise<ActionResult> {
  if (!(await getUser())?.setupCompletedAt) return HIDDEN;
  const { ipHash } = await clientInfo();
  const blocked = await throttle(ipHash);
  if (blocked) return blocked;
  const parsed = z.object({ response: z.looseObject({ id: z.string() }) }).safeParse(input);
  const challenge = await readSignedCookie("challenge", SIGN_PURPOSE.challenge);
  await clearCookie("challenge");
  if (!parsed.success || !challenge?.startsWith("auth:")) return fail(400, "bad_request");

  const db = await getDb();
  const [stored] = await db
    .select()
    .from(schema.passkey)
    .where(eq(schema.passkey.credentialId, parsed.data.response.id))
    .limit(1);
  if (!stored) return failedAttempt(ipHash, "passkey");
  try {
    const result = await verifyAuthenticationResponse({
      response: parsed.data.response as never,
      expectedChallenge: challenge.slice(5),
      expectedOrigin: env().WEBAUTHN_ORIGIN,
      expectedRPID: env().WEBAUTHN_RP_ID,
      requireUserVerification: true,
      credential: {
        id: stored.credentialId,
        publicKey: new Uint8Array(stored.publicKey),
        counter: stored.counter,
        transports: stored.transports,
      },
    });
    if (!result.verified) return failedAttempt(ipHash, "passkey");
    await db
      .update(schema.passkey)
      .set({ counter: result.authenticationInfo.newCounter, lastUsedAt: new Date() })
      .where(eq(schema.passkey.id, stored.id));
  } catch {
    return failedAttempt(ipHash, "passkey");
  }
  return succeed(ipHash, "passkey");
}

// ── TOTP ────────────────────────────────────────────────────────────────────

async function totpStart(): Promise<ActionResult> {
  const gate = await enrolmentGate();
  if (typeof gate !== "string") return gate;
  const db = await getDb();
  const secret = newTotpSecret();
  // Only one pending (unconfirmed) secret at a time; the confirmed one keeps working until replaced.
  await db.delete(schema.totpSecret).where(isNull(schema.totpSecret.confirmedAt));
  await db.insert(schema.totpSecret).values({ secretEnc: encryptField(secret) });
  const uri = totpUri(secret, "Ledger");
  const qr = await QRCode.toDataURL(uri, { margin: 1, width: 440, errorCorrectionLevel: "M" });
  return ok({ secret, uri, qr });
}

async function totpConfirm(input: unknown): Promise<ActionResult> {
  const gate = await enrolmentGate();
  if (typeof gate !== "string") return gate;
  const parsed = z.object({ code: z.string().max(12) }).safeParse(input);
  if (!parsed.success) return fail(400, "bad_request");
  const db = await getDb();
  const [pending] = await db
    .select()
    .from(schema.totpSecret)
    .where(isNull(schema.totpSecret.confirmedAt))
    .limit(1);
  if (!pending) return fail(409, "no_pending_secret");
  const result = await verifyTotp(decryptField(pending.secretEnc), parsed.data.code, 0);
  if (!result.ok) return fail(401, "invalid");
  await db.transaction(async (tx) => {
    await tx.delete(schema.totpSecret).where(isNotNull(schema.totpSecret.confirmedAt));
    await tx
      .update(schema.totpSecret)
      .set({ confirmedAt: new Date(), lastUsedStep: result.step })
      .where(eq(schema.totpSecret.id, pending.id));
  });
  await audit("totp.enabled", { meta: { during: gate } });
  return ok();
}

async function totpLogin(input: unknown): Promise<ActionResult> {
  if (!(await getUser())?.setupCompletedAt) return HIDDEN;
  const { ipHash } = await clientInfo();
  const blocked = await throttle(ipHash);
  if (blocked) return blocked;
  const parsed = z.object({ code: z.string().max(12) }).safeParse(input);
  if (!parsed.success) return fail(400, "bad_request");
  const db = await getDb();
  const [stored] = await db
    .select()
    .from(schema.totpSecret)
    .where(isNotNull(schema.totpSecret.confirmedAt))
    .limit(1);
  if (!stored) return failedAttempt(ipHash, "totp");
  const result = await verifyTotp(
    decryptField(stored.secretEnc),
    parsed.data.code,
    stored.lastUsedStep,
  );
  if (!result.ok) return failedAttempt(ipHash, "totp");
  // Conditional update: two requests racing with the same code cannot both win.
  const updated = await db
    .update(schema.totpSecret)
    .set({ lastUsedStep: result.step })
    .where(
      and(
        eq(schema.totpSecret.id, stored.id),
        eq(schema.totpSecret.lastUsedStep, stored.lastUsedStep),
      ),
    )
    .returning({ id: schema.totpSecret.id });
  if (updated.length === 0) return failedAttempt(ipHash, "totp");
  return succeed(ipHash, "totp");
}

// ── Recovery codes ──────────────────────────────────────────────────────────

async function recoveryGenerate(): Promise<ActionResult> {
  const gate = await enrolmentGate();
  if (typeof gate !== "string") return gate;
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode);
  const hashes = await Promise.all(codes.map(hashRecoveryCode));
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.delete(schema.recoveryCode);
    await tx.insert(schema.recoveryCode).values(hashes.map((codeHash) => ({ codeHash })));
  });
  await audit("recovery.generated", { meta: { during: gate } });
  return ok({ codes });
}

async function recoveryLogin(input: unknown): Promise<ActionResult> {
  if (!(await getUser())?.setupCompletedAt) return HIDDEN;
  const { ipHash } = await clientInfo();
  const blocked = await throttle(ipHash);
  if (blocked) return blocked;
  const parsed = z.object({ code: z.string().max(40) }).safeParse(input);
  if (!parsed.success) return fail(400, "bad_request");
  const db = await getDb();
  const unused = await db
    .select()
    .from(schema.recoveryCode)
    .where(isNull(schema.recoveryCode.usedAt));
  let matchId: string | null = null;
  // Check every code (no early exit) so timing doesn't reveal which one matched.
  for (const row of unused) {
    if (await verifyRecoveryCode(row.codeHash, parsed.data.code)) matchId = row.id;
  }
  if (!matchId) return failedAttempt(ipHash, "recovery");
  const used = await db
    .update(schema.recoveryCode)
    .set({ usedAt: new Date() })
    .where(and(eq(schema.recoveryCode.id, matchId), isNull(schema.recoveryCode.usedAt)))
    .returning({ id: schema.recoveryCode.id });
  if (used.length === 0) return failedAttempt(ipHash, "recovery");
  await audit("recovery.used", { meta: { remaining: unused.length - 1 } });
  return succeed(ipHash, "recovery");
}

// ── Lock ────────────────────────────────────────────────────────────────────

async function logout(): Promise<ActionResult> {
  const current = await getSession();
  if (current) {
    await revokeSession(current.session.id);
    await audit("auth.lock");
  }
  await clearSessionCookie();
  return ok();
}

/** Lets the UI ask "may I enrol credentials right now?" so it can prompt for re-auth first. */
async function reauthCheck(): Promise<ActionResult> {
  const gate = await enrolmentGate();
  return typeof gate === "string" ? ok() : gate;
}

const ACTIONS: Record<string, (input: unknown) => Promise<ActionResult>> = {
  "setup-start": setupStart,
  "setup-complete": setupComplete,
  "passkey-register-options": passkeyRegisterOptions,
  "passkey-register-verify": passkeyRegisterVerify,
  "passkey-options": passkeyOptions,
  "passkey-verify": passkeyVerify,
  "totp-start": totpStart,
  "totp-confirm": totpConfirm,
  totp: totpLogin,
  "recovery-generate": recoveryGenerate,
  recovery: recoveryLogin,
  "reauth-check": reauthCheck,
  logout,
};

export async function runAuthAction(action: string, input: unknown): Promise<ActionResult> {
  const handler = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined;
  if (!handler) return HIDDEN;
  return handler(input);
}

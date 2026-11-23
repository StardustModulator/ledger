import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/** Random URL-safe token with `bytes` bytes of entropy (default 256 bits). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Constant-time string comparison (hashes first so length differences don't leak). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

function sessionSecret(): Buffer {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET is not set");
  return Buffer.from(secret, "base64");
}

/** HMAC-SHA256 keyed by SESSION_SECRET; `purpose` separates uses so signatures can't be swapped. */
export function hmac(purpose: string, value: string): string {
  return createHmac("sha256", sessionSecret()).update(`${purpose}\n${value}`).digest("base64url");
}

/** `value.signature` — verified with {@link unsign}. */
export function sign(purpose: string, value: string): string {
  return `${value}.${hmac(purpose, value)}`;
}

/** Returns the original value if the signature is valid, otherwise null. */
export function unsign(purpose: string, signed: string | undefined | null): string | null {
  if (!signed) return null;
  const dot = signed.lastIndexOf(".");
  if (dot <= 0) return null;
  const value = signed.slice(0, dot);
  const signature = signed.slice(dot + 1);
  return safeEqual(signature, hmac(purpose, value)) ? value : null;
}

/** Signed value that expires. Returns the payload only if the signature is valid and it is still fresh. */
export function signExpiring(purpose: string, payload: string, ttlMs: number, now = Date.now()) {
  return sign(purpose, `${now + ttlMs}|${payload}`);
}

export function unsignExpiring(
  purpose: string,
  signed: string | undefined | null,
  now = Date.now(),
): string | null {
  const value = unsign(purpose, signed);
  if (value === null) return null;
  const bar = value.indexOf("|");
  if (bar <= 0) return null;
  const expires = Number(value.slice(0, bar));
  if (!Number.isFinite(expires) || expires <= now) return null;
  return value.slice(bar + 1);
}

// ── Field-level encryption (AES-256-GCM) ────────────────────────────────────
// Stored format: `v<keyVersion>:<iv>:<ciphertext>:<tag>` (base64 parts).
// Rotation: set APP_ENCRYPTION_KEY to the new key, APP_ENCRYPTION_KEY_VERSION to n+1 and keep
// the old key in APP_ENCRYPTION_KEY_V<n> until everything has been re-encrypted (see RUNBOOK).

function currentKeyVersion(): number {
  return Number(process.env.APP_ENCRYPTION_KEY_VERSION ?? "1");
}

function keyFor(version: number): Buffer {
  const raw =
    version === currentKeyVersion()
      ? process.env.APP_ENCRYPTION_KEY
      : process.env[`APP_ENCRYPTION_KEY_V${version}`];
  if (!raw) throw new Error(`Encryption key version ${version} is not configured`);
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("Encryption key must be 32 bytes");
  return key;
}

export function encryptField(plaintext: string): string {
  const version = currentKeyVersion();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(version), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v${version}:${iv.toString("base64")}:${ciphertext.toString("base64")}:${tag.toString("base64")}`;
}

export function decryptField(stored: string): string {
  const [v, iv, ciphertext, tag] = stored.split(":");
  if (!v?.startsWith("v") || !iv || ciphertext === undefined || !tag) {
    throw new Error("Malformed encrypted field");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    keyFor(Number(v.slice(1))),
    Buffer.from(iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export const encryptNullable = (v: string | null | undefined) =>
  v == null || v === "" ? null : encryptField(v);
export const decryptNullable = (v: string | null | undefined) =>
  v == null ? null : decryptField(v);

/** Binary variant for files (receipts): returns iv(12) | tag(16) | ciphertext, plus key version. */
export function encryptBytes(data: Buffer): { payload: Buffer; keyVersion: number } {
  const keyVersion = currentKeyVersion();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(keyVersion), iv);
  const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
  return { payload: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]), keyVersion };
}

export function decryptBytes(payload: Buffer, keyVersion: number): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", keyFor(keyVersion), payload.subarray(0, 12));
  decipher.setAuthTag(payload.subarray(12, 28));
  return Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]);
}

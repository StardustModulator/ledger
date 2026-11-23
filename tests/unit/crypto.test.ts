import { describe, expect, test } from "vitest";
import {
  decryptBytes,
  decryptField,
  encryptBytes,
  encryptField,
  randomToken,
  safeEqual,
  sha256,
  sign,
  signExpiring,
  unsign,
  unsignExpiring,
} from "@/server/crypto";

describe("tokens and signatures", () => {
  test("random tokens are 256-bit and unique", () => {
    const a = randomToken();
    expect(Buffer.from(a, "base64url")).toHaveLength(32);
    expect(a).not.toBe(randomToken());
  });

  test("token hashes are deterministic SHA-256 and never the token itself", () => {
    const token = randomToken();
    expect(sha256(token)).toBe(sha256(token));
    expect(sha256(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256(token)).not.toContain(token);
  });

  test("safeEqual compares strings of any length", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });

  test("sign/unsign round-trips and rejects tampering", () => {
    const signed = sign("session", "token-value");
    expect(unsign("session", signed)).toBe("token-value");
    expect(unsign("session", signed.replace("token", "tokem"))).toBeNull();
    expect(unsign("session", `${signed}x`)).toBeNull();
    expect(unsign("session", "no-signature")).toBeNull();
    expect(unsign("session", undefined)).toBeNull();
  });

  test("a signature for one purpose is useless for another", () => {
    expect(unsign("session", sign("preauth", "x"))).toBeNull();
  });

  test("expiring signatures stop working after their TTL", () => {
    const signed = signExpiring("preauth", "1", 60_000, 1_000_000);
    expect(unsignExpiring("preauth", signed, 1_000_000 + 59_999)).toBe("1");
    expect(unsignExpiring("preauth", signed, 1_000_000 + 60_000)).toBeNull();
  });

  test("payloads containing separators survive", () => {
    const signed = signExpiring("wa-challenge", "auth:abc|def.ghi", 1000, 0);
    expect(unsignExpiring("wa-challenge", signed, 1)).toBe("auth:abc|def.ghi");
  });
});

describe("field encryption (AES-256-GCM)", () => {
  test("round-trips text including unicode and uses a fresh IV each time", () => {
    const plain = "HDFC salary a/c ₹ – नमस्ते";
    const a = encryptField(plain);
    const b = encryptField(plain);
    expect(a).toMatch(/^v1:[^:]+:[^:]*:[^:]+$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain("HDFC");
    expect(decryptField(a)).toBe(plain);
    expect(decryptField(b)).toBe(plain);
  });

  test("tampered ciphertext is rejected", () => {
    const [v, iv, ct, tag] = encryptField("1234").split(":");
    const flipped = Buffer.from(ct, "base64");
    flipped[0] ^= 1;
    expect(() => decryptField([v, iv, flipped.toString("base64"), tag].join(":"))).toThrow();
    expect(() => decryptField("garbage")).toThrow();
  });

  test("old key versions stay readable after rotation", () => {
    const old = encryptField("secret note");
    const previousKey = process.env.APP_ENCRYPTION_KEY!;
    try {
      process.env.APP_ENCRYPTION_KEY_V1 = previousKey;
      process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
      process.env.APP_ENCRYPTION_KEY_VERSION = "2";
      expect(decryptField(old)).toBe("secret note");
      const fresh = encryptField("secret note");
      expect(fresh.startsWith("v2:")).toBe(true);
      expect(decryptField(fresh)).toBe("secret note");
    } finally {
      process.env.APP_ENCRYPTION_KEY = previousKey;
      delete process.env.APP_ENCRYPTION_KEY_V1;
      delete process.env.APP_ENCRYPTION_KEY_VERSION;
    }
  });

  test("binary payloads round-trip and detect tampering", () => {
    const data = Buffer.from([0, 1, 2, 3, 255, 254]);
    const { payload, keyVersion } = encryptBytes(data);
    expect(decryptBytes(payload, keyVersion).equals(data)).toBe(true);
    payload[payload.length - 1] ^= 1;
    expect(() => decryptBytes(payload, keyVersion)).toThrow();
  });
});

import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { authPost, type AuthResponse } from "./auth-client";

type Options = Record<string, unknown>;

function cancelled(e: unknown) {
  return e instanceof Error && (e.name === "NotAllowedError" || e.name === "AbortError");
}

/** Full passkey sign-in (or re-auth when a session is already open). */
export async function passkeySignIn(): Promise<AuthResponse> {
  const options = await authPost<Options>("passkey-options");
  if (!options.ok) return options;
  try {
    const response = await startAuthentication({ optionsJSON: options as never });
    return await authPost("passkey-verify", { response });
  } catch (e) {
    return { ok: false, error: cancelled(e) ? "cancelled" : "not_verified" };
  }
}

export async function passkeyRegister(deviceName: string): Promise<AuthResponse> {
  const options = await authPost<Options>("passkey-register-options");
  if (!options.ok) return options;
  try {
    const response = await startRegistration({ optionsJSON: options as never });
    return await authPost("passkey-register-verify", { response, deviceName });
  } catch (e) {
    if (e instanceof Error && e.name === "InvalidStateError") {
      return { ok: false, error: "already_registered" };
    }
    return { ok: false, error: cancelled(e) ? "cancelled" : "not_verified" };
  }
}

export function guessDeviceName(): string {
  if (typeof navigator === "undefined") return "Passkey";
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android phone";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows PC";
  return "Passkey";
}

export type AuthResponse<T = Record<string, unknown>> =
  ({ ok: true } & T) | { ok: false; error: string; retryAt?: number };

/** POST to an auth endpoint. Same-origin only; cookies carry the pre-auth / session state. */
export async function authPost<T = Record<string, unknown>>(
  action: string,
  body: unknown = {},
): Promise<AuthResponse<T>> {
  try {
    const res = await fetch(`/api/auth/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body),
    });
    if (res.status === 404) return { ok: false, error: "expired" };
    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        error: typeof data.error === "string" ? data.error : "failed",
        retryAt: typeof data.retryAt === "number" ? data.retryAt : undefined,
      };
    }
    return { ...(data as T), ok: true };
  } catch {
    return { ok: false, error: "network" };
  }
}

export function authErrorMessage(r: { error: string; retryAt?: number }): string {
  switch (r.error) {
    case "invalid":
      return "That didn't match. Please try again.";
    case "too_many_attempts": {
      const mins = r.retryAt ? Math.max(1, Math.ceil((r.retryAt - Date.now()) / 60_000)) : 15;
      return `Too many attempts. Try again in about ${mins} minute${mins === 1 ? "" : "s"}.`;
    }
    case "expired":
      return "This page has expired. Reload it and try again.";
    case "network":
      return "Can't reach the server. Check your connection.";
    case "reauth_required":
      return "Please confirm it's you first.";
    case "not_verified":
      return "The passkey couldn't be verified. Please try again.";
    case "no_sign_in_method":
      return "Add a passkey or an authenticator app before finishing.";
    default:
      return "Something went wrong. Please try again.";
  }
}

import "server-only";
import { AuthError } from "./auth/session";

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** A problem the user can fix; its message is shown as-is. */
export class UserError extends Error {}

/** Wraps a Server Action body so auth and validation problems come back as data, not crashes. */
export async function guard<T extends object>(
  fn: () => Promise<T | void>,
): Promise<ActionResult<T>> {
  try {
    const value = await fn();
    return { ok: true, ...(value as T) };
  } catch (e) {
    if (e instanceof AuthError) return { ok: false, error: e.code };
    if (e instanceof UserError) return { ok: false, error: e.message };
    throw e;
  }
}

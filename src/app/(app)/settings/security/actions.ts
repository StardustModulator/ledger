"use server";

import { and, count, eq, isNotNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { guard, UserError } from "@/server/action";
import { audit } from "@/server/auth/audit";
import {
  requireFreshAuth,
  requireSessionForAction,
  revokeOtherSessions,
  revokeSession,
} from "@/server/auth/session";
import { isSecureOrigin } from "@/server/env";

const PATH = "/settings/security";

export async function renamePasskey(id: string, name: string) {
  return guard(async () => {
    await requireSessionForAction();
    const deviceName = z.string().trim().min(1).max(60).parse(name);
    const db = await getDb();
    await db.update(schema.passkey).set({ deviceName }).where(eq(schema.passkey.id, id));
    await audit("passkey.renamed", { entity: "passkey", entityId: id });
    revalidatePath(PATH);
  });
}

export async function removePasskey(id: string) {
  return guard(async () => {
    await requireFreshAuth();
    const db = await getDb();
    const [[passkeys], [totp]] = await Promise.all([
      db.select({ n: count() }).from(schema.passkey),
      db
        .select({ n: count() })
        .from(schema.totpSecret)
        .where(isNotNull(schema.totpSecret.confirmedAt)),
    ]);
    if (passkeys.n <= 1 && totp.n === 0) {
      throw new UserError("This is your only way to sign in. Add another one first.");
    }
    await db.delete(schema.passkey).where(eq(schema.passkey.id, id));
    await audit("passkey.removed", { entity: "passkey", entityId: id });
    revalidatePath(PATH);
  });
}

export async function removeTotp() {
  return guard(async () => {
    await requireFreshAuth();
    const db = await getDb();
    const [passkeys] = await db.select({ n: count() }).from(schema.passkey);
    if (passkeys.n === 0) {
      throw new UserError("This is your only way to sign in. Add a passkey first.");
    }
    await db.delete(schema.totpSecret);
    await audit("totp.removed");
    revalidatePath(PATH);
  });
}

export async function revokeSessionAction(id: string) {
  return guard(async () => {
    await requireSessionForAction();
    await revokeSession(id);
    await audit("session.revoked", { entity: "session", entityId: id });
    revalidatePath(PATH);
  });
}

export async function revokeOtherSessionsAction() {
  return guard(async () => {
    const { session } = await requireSessionForAction();
    await revokeOtherSessions(session.id);
    await audit("session.revoked_others");
    revalidatePath(PATH);
  });
}

export async function setIdleTimeout(minutes: number) {
  return guard(async () => {
    const { user } = await requireSessionForAction();
    const idleTimeoutMinutes = z.number().int().min(5).max(120).parse(minutes);
    const db = await getDb();
    await db
      .update(schema.user)
      .set({ idleTimeoutMinutes })
      .where(and(eq(schema.user.id, user.id)));
    await audit("settings.changed", {
      meta: { setting: "idle_timeout", minutes: idleTimeoutMinutes },
    });
    revalidatePath("/", "layout");
  });
}

/** UI preferences live in cookies so the server can render them without a flash. */
export async function setPreference(name: "theme" | "privacy", value: string) {
  return guard(async () => {
    await requireSessionForAction();
    const parsed = z
      .discriminatedUnion("name", [
        z.object({ name: z.literal("theme"), value: z.enum(["dark", "light"]) }),
        z.object({ name: z.literal("privacy"), value: z.enum(["on", "off"]) }),
      ])
      .parse({ name, value });
    (await cookies()).set(parsed.name, parsed.value, {
      path: "/",
      sameSite: "strict",
      secure: isSecureOrigin(),
      maxAge: 60 * 60 * 24 * 365,
    });
    revalidatePath("/", "layout");
  });
}

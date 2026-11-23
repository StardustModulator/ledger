import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { CURRENCIES } from "@/lib/money";
import { UserError } from "../action";
import { audit } from "../auth/audit";

function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const profile = z.object({
  displayName: z.string().trim().max(60),
  baseCurrency: z.string().refine((c) => c in CURRENCIES, "Unknown currency"),
  timezone: z.string().refine(validTimeZone, "Unknown time zone"),
});
export type ProfileInput = z.input<typeof profile>;

/**
 * Display preferences only. Changing the base currency never rewrites stored amounts:
 * every amount stays in its account's currency and is converted when shown.
 */
export async function updateProfile(userId: string, input: ProfileInput) {
  const parsed = profile.safeParse(input);
  if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
  const db = await getDb();
  await db
    .update(schema.user)
    .set({ ...parsed.data, locale: parsed.data.baseCurrency === "INR" ? "en-IN" : "en-US" })
    .where(eq(schema.user.id, userId));
  await audit("settings.changed", {
    meta: { setting: "profile", baseCurrency: parsed.data.baseCurrency },
  });
}

import "server-only";
import { desc, lte } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { ISODate } from "@/lib/dates";
import { currentStreak, nextStreak } from "@/lib/streak";
import { audit } from "../auth/audit";

async function lastCheckin(today: ISODate) {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(schema.checkin)
    .where(lte(schema.checkin.date, today))
    .orderBy(desc(schema.checkin.date))
    .limit(1);
  return row ?? null;
}

export async function checkinState(today: ISODate) {
  const last = await lastCheckin(today);
  return { doneToday: last?.date === today, streak: currentStreak(last, today) };
}

/** "Nothing else today": closes the day and extends the streak. Safe to call twice. */
export async function completeCheckin(today: ISODate) {
  const db = await getDb();
  const streak = nextStreak(await lastCheckin(today), today);
  await db.insert(schema.checkin).values({ date: today, streak }).onConflictDoNothing();
  await audit("checkin.completed", { meta: { streak } });
  return { streak };
}

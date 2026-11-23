import "server-only";
import { eq } from "drizzle-orm";
import { sendNotification, setVapidDetails } from "web-push";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { todayIn } from "@/lib/dates";
import { UserError } from "../action";
import { env } from "../env";
import { checkinState } from "./checkin";

export const vapidPublicKey = () => process.env.VAPID_PUBLIC_KEY || null;
const vapidConfigured = () =>
  Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

const subscriptionInput = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(10).max(100) }),
});

export async function saveSubscription(input: unknown, deviceName: string) {
  const parsed = subscriptionInput.safeParse(input);
  if (!parsed.success || !parsed.data.endpoint.startsWith("https://")) {
    throw new UserError("This browser didn't return a valid push subscription.");
  }
  const db = await getDb();
  await db
    .insert(schema.pushSubscription)
    .values({ ...parsed.data, deviceName: deviceName.slice(0, 60) })
    .onConflictDoUpdate({
      target: schema.pushSubscription.endpoint,
      set: { keys: parsed.data.keys, deviceName: deviceName.slice(0, 60) },
    });
}

export async function removeSubscription(endpoint: string) {
  const db = await getDb();
  await db.delete(schema.pushSubscription).where(eq(schema.pushSubscription.endpoint, endpoint));
}

export async function listSubscriptions() {
  const db = await getDb();
  return db
    .select({
      id: schema.pushSubscription.id,
      endpoint: schema.pushSubscription.endpoint,
      deviceName: schema.pushSubscription.deviceName,
      createdAt: schema.pushSubscription.createdAt,
    })
    .from(schema.pushSubscription);
}

export async function setReminderTime(userId: string, time: string | null) {
  if (time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw new UserError("Pick a valid time.");
  const db = await getDb();
  await db.update(schema.user).set({ reminderTime: time }).where(eq(schema.user.id, userId));
}

/** Local "HH:MM" in a time zone. */
export function localTime(timeZone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
}

/** Pure rule: send when the chosen time has passed today, nothing was sent yet, and the day is still open. */
export function shouldRemind(opts: {
  reminderTime: string | null;
  nowLocal: string;
  doneToday: boolean;
  lastSentOn: string | null;
  today: string;
}): boolean {
  if (!opts.reminderTime || opts.doneToday) return false;
  if (opts.lastSentOn === opts.today) return false;
  return opts.nowLocal >= opts.reminderTime;
}

/** Scheduler job: one gentle nudge per device per day. The message contains no financial data. */
export async function sendDueReminders(now = new Date()): Promise<{ sent: number }> {
  if (!vapidConfigured()) return { sent: 0 };
  const db = await getDb();
  const [user] = await db.select().from(schema.user).limit(1);
  if (!user?.reminderTime) return { sent: 0 };
  const today = todayIn(user.timezone, now);
  const { doneToday, streak } = await checkinState(today);
  const subscriptions = await db.select().from(schema.pushSubscription);
  setVapidDetails(
    env().WEBAUTHN_ORIGIN,
    process.env.VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );
  let sent = 0;
  for (const sub of subscriptions) {
    const due = shouldRemind({
      reminderTime: user.reminderTime,
      nowLocal: localTime(user.timezone, now),
      doneToday,
      lastSentOn: sub.lastSentOn,
      today,
    });
    if (!due) continue;
    try {
      await sendNotification(
        { endpoint: sub.endpoint, keys: sub.keys },
        JSON.stringify({
          title: "Daily check-in",
          body:
            streak > 0
              ? `Keep your ${streak}-day streak going — a minute is enough.`
              : "A minute is enough to log today.",
          url: `/${env().UNLOCK_PATH}`,
        }),
        { TTL: 3 * 3600 },
      );
      await db
        .update(schema.pushSubscription)
        .set({ lastSentOn: today })
        .where(eq(schema.pushSubscription.id, sub.id));
      sent++;
    } catch (e) {
      // 404/410 = the browser dropped this subscription: forget it.
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await db.delete(schema.pushSubscription).where(eq(schema.pushSubscription.id, sub.id));
      }
    }
  }
  return { sent };
}

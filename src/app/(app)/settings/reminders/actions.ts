"use server";

import { revalidatePath } from "next/cache";
import { guard } from "@/server/action";
import { audit } from "@/server/auth/audit";
import { requireSessionForAction } from "@/server/auth/session";
import { removeSubscription, saveSubscription, setReminderTime } from "@/server/data/reminders";

export async function subscribeAction(subscription: unknown, deviceName: string) {
  return guard(async () => {
    await requireSessionForAction();
    await saveSubscription(subscription, deviceName);
    await audit("settings.changed", { meta: { setting: "push_subscription" } });
    revalidatePath("/settings/reminders");
  });
}

export async function unsubscribeAction(endpoint: string) {
  return guard(async () => {
    await requireSessionForAction();
    await removeSubscription(endpoint);
    revalidatePath("/settings/reminders");
  });
}

export async function setReminderTimeAction(time: string | null) {
  return guard(async () => {
    const { user } = await requireSessionForAction();
    await setReminderTime(user.id, time);
    await audit("settings.changed", { meta: { setting: "reminder_time" } });
    revalidatePath("/settings/reminders");
  });
}

"use server";

import { revalidatePath } from "next/cache";
import { guard } from "@/server/action";
import { requireSessionForAction } from "@/server/auth/session";
import { saveRecurring, setRecurringActive, type RecurringForm } from "@/server/data/recurring";

export async function saveRecurringAction(id: string | null, form: RecurringForm) {
  return guard(async () => {
    await requireSessionForAction();
    const saved = await saveRecurring(id, form);
    revalidatePath("/", "layout");
    return { id: saved };
  });
}

export async function stopRecurringAction(id: string, active: boolean) {
  return guard(async () => {
    await requireSessionForAction();
    await setRecurringActive(id, active);
    revalidatePath("/", "layout");
  });
}

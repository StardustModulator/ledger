"use server";

import { revalidatePath } from "next/cache";
import { guard, UserError } from "@/server/action";
import { requireSessionForAction } from "@/server/auth/session";
import { setManualRate, syncRates } from "@/server/data/fx";
import { updateProfile, type ProfileInput } from "@/server/data/profile";

export async function updateProfileAction(input: ProfileInput) {
  return guard(async () => {
    const { user } = await requireSessionForAction();
    await updateProfile(user.id, input);
    revalidatePath("/", "layout");
  });
}

export async function syncRatesAction() {
  return guard(async () => {
    await requireSessionForAction();
    let result: { added: number };
    try {
      result = await syncRates();
    } catch {
      throw new UserError("The exchange-rate service can't be reached right now.");
    }
    revalidatePath("/", "layout");
    return result;
  });
}

export async function setManualRateAction(date: string, base: string, quote: string, rate: string) {
  return guard(async () => {
    await requireSessionForAction();
    await setManualRate(date, base, quote, rate);
    revalidatePath("/", "layout");
  });
}

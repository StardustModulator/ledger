"use server";

import { revalidatePath } from "next/cache";
import { guard } from "@/server/action";
import { requireSessionForAction } from "@/server/auth/session";
import {
  createAccount,
  setAccountArchived,
  updateAccount,
  type AccountInput,
} from "@/server/data/accounts";

export async function saveAccount(id: string | null, input: AccountInput) {
  return guard(async () => {
    await requireSessionForAction();
    const accountId = id ?? (await createAccount(input));
    if (id) await updateAccount(id, input);
    revalidatePath("/", "layout");
    return { id: accountId };
  });
}

export async function archiveAccount(id: string, archived: boolean) {
  return guard(async () => {
    await requireSessionForAction();
    await setAccountArchived(id, archived);
    revalidatePath("/", "layout");
  });
}

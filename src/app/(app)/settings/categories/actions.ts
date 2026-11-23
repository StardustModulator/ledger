"use server";

import { revalidatePath } from "next/cache";
import { guard } from "@/server/action";
import { requireSessionForAction } from "@/server/auth/session";
import { createCategory, createGroup, renameGroup, updateCategory } from "@/server/data/categories";

const done = () => revalidatePath("/", "layout");

export async function addGroup(name: string, isIncome: boolean) {
  return guard(async () => {
    await requireSessionForAction();
    await createGroup({ name, isIncome });
    done();
  });
}

export async function renameGroupAction(id: string, name: string) {
  return guard(async () => {
    await requireSessionForAction();
    await renameGroup(id, name);
    done();
  });
}

export async function addCategory(groupId: string, name: string) {
  return guard(async () => {
    await requireSessionForAction();
    await createCategory({ groupId, name });
    done();
  });
}

export async function editCategory(
  id: string,
  patch: { name?: string; groupId?: string; isArchived?: boolean },
) {
  return guard(async () => {
    await requireSessionForAction();
    await updateCategory(id, patch);
    done();
  });
}

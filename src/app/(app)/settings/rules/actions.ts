"use server";

import { revalidatePath } from "next/cache";
import { guard } from "@/server/action";
import { requireSessionForAction } from "@/server/auth/session";
import {
  applyRulesToUncategorized,
  deleteRule,
  saveRule,
  type RuleInput,
} from "@/server/data/rules";

export async function saveRuleAction(id: string | null, input: RuleInput) {
  return guard(async () => {
    await requireSessionForAction();
    await saveRule(id, input);
    revalidatePath("/settings/rules");
  });
}

export async function deleteRuleAction(id: string) {
  return guard(async () => {
    await requireSessionForAction();
    await deleteRule(id);
    revalidatePath("/settings/rules");
  });
}

export async function applyRulesAction() {
  return guard(async () => {
    await requireSessionForAction();
    const count = await applyRulesToUncategorized();
    revalidatePath("/", "layout");
    return { count };
  });
}

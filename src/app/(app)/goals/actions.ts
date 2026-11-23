"use server";

import { revalidatePath } from "next/cache";
import { guard } from "@/server/action";
import { requireSessionForAction } from "@/server/auth/session";
import { deleteGoal, saveGoal, setGoalAchieved, type GoalForm } from "@/server/data/goals";

const done = () => revalidatePath("/goals");

export async function saveGoalAction(id: string | null, form: GoalForm) {
  return guard(async () => {
    await requireSessionForAction();
    await saveGoal(id, form);
    done();
  });
}

export async function achieveGoalAction(id: string, achieved: boolean) {
  return guard(async () => {
    await requireSessionForAction();
    await setGoalAchieved(id, achieved);
    done();
  });
}

export async function deleteGoalAction(id: string) {
  return guard(async () => {
    await requireSessionForAction();
    await deleteGoal(id);
    done();
  });
}

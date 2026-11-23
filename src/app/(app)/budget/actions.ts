"use server";

import { revalidatePath } from "next/cache";
import { parseAmount } from "@/lib/money";
import { guard, UserError } from "@/server/action";
import { requireSessionForAction } from "@/server/auth/session";
import {
  copyPreviousMonth,
  moveMoney,
  setAssigned,
  setBudgetMode,
  setCategoryRollover,
} from "@/server/data/budget";

const done = () => revalidatePath("/", "layout");

function amountOf(text: string, currency: string): bigint {
  const minor = parseAmount(text.trim() === "" ? "0" : text, currency);
  if (minor === null) throw new UserError("That amount doesn't look right.");
  return minor;
}

export async function assignAction(month: string, categoryId: string, amount: string) {
  return guard(async () => {
    const { user } = await requireSessionForAction();
    const undoId = await setAssigned(
      month,
      categoryId,
      amountOf(amount, user.baseCurrency),
      user.baseCurrency,
    );
    done();
    return { undoId };
  });
}

export async function moveAction(month: string, fromId: string, toId: string, amount: string) {
  return guard(async () => {
    const { user } = await requireSessionForAction();
    const undoId = await moveMoney(
      month,
      fromId,
      toId,
      amountOf(amount, user.baseCurrency),
      user.baseCurrency,
    );
    done();
    return { undoId };
  });
}

export async function copyLastMonthAction(month: string) {
  return guard(async () => {
    await requireSessionForAction();
    const result = await copyPreviousMonth(month);
    done();
    return result;
  });
}

export async function rolloverAction(categoryId: string, rollover: boolean) {
  return guard(async () => {
    await requireSessionForAction();
    await setCategoryRollover(categoryId, rollover);
    done();
  });
}

export async function budgetModeAction(mode: "zero_based" | "limits") {
  return guard(async () => {
    const { user } = await requireSessionForAction();
    if (mode !== "zero_based" && mode !== "limits") throw new UserError("Unknown budget mode.");
    await setBudgetMode(user.id, mode);
    done();
  });
}

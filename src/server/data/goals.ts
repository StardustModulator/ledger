import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { isISODate, startOfMonth, type ISODate } from "@/lib/dates";
import { goalProgress, type GoalProgress } from "@/lib/goals";
import { CURRENCIES, parseAmount } from "@/lib/money";
import { UserError } from "../action";
import { audit } from "../auth/audit";
import { listAccounts } from "./accounts";
import { loadBudget } from "./budget";
import { loadRateBook } from "./fx";

const g = schema.goal;

export type GoalView = {
  id: string;
  name: string;
  targetAmount: bigint;
  currency: string;
  targetDate: ISODate | null;
  linkedAccountId: string | null;
  categoryId: string | null;
  savedAmount: bigint;
  /** Where the progress number comes from. */
  source: "account" | "category" | "manual";
  sourceName: string | null;
  current: bigint;
  achieved: boolean;
  progress: GoalProgress;
};

export async function listGoals(today: ISODate, baseCurrency: string): Promise<GoalView[]> {
  const db = await getDb();
  const rows = await db.select().from(g).orderBy(g.createdAt);
  if (rows.length === 0) return [];
  const [accounts, book] = await Promise.all([
    listAccounts({ includeArchived: true }),
    loadRateBook(),
  ]);
  const needsBudget = rows.some((r) => r.categoryId && !r.linkedAccountId);
  const budget = needsBudget ? await loadBudget(startOfMonth(today), baseCurrency) : null;
  const categories = new Map(
    budget?.groups.flatMap((grp) => grp.categories.map((c) => [c.id, c.name] as const)) ?? [],
  );

  return rows.map((row) => {
    let current = row.savedAmount;
    let source: GoalView["source"] = "manual";
    let sourceName: string | null = null;
    const account = row.linkedAccountId
      ? accounts.find((a) => a.id === row.linkedAccountId)
      : undefined;
    if (account) {
      source = "account";
      sourceName = account.name;
      current = book.convert(account.balance, account.currency, row.currency, today) ?? 0n;
    } else if (row.categoryId && budget) {
      source = "category";
      sourceName = categories.get(row.categoryId) ?? null;
      const available = budget.budget.rows.get(row.categoryId)?.available ?? 0n;
      current = book.convert(available, budget.currency, row.currency, today) ?? 0n;
    }
    return {
      id: row.id,
      name: row.name,
      targetAmount: row.targetAmount,
      currency: row.currency,
      targetDate: row.targetDate,
      linkedAccountId: row.linkedAccountId,
      categoryId: row.categoryId,
      savedAmount: row.savedAmount,
      source,
      sourceName,
      current,
      achieved: row.achievedAt !== null,
      progress: goalProgress({
        target: row.targetAmount,
        current,
        targetDate: row.targetDate,
        today,
      }),
    };
  });
}

const form = z.object({
  name: z.string().trim().min(1, "Give the goal a name").max(60),
  currency: z.string().refine((c) => c in CURRENCIES, "Unknown currency"),
  targetAmount: z.string(),
  targetDate: z.string().refine((v) => v === "" || isISODate(v), "Pick a valid date"),
  linkedAccountId: z.string().default(""),
  categoryId: z.string().default(""),
  savedAmount: z.string().default(""),
});
export type GoalForm = z.input<typeof form>;

export async function saveGoal(id: string | null, input: GoalForm): Promise<string> {
  const parsed = form.safeParse(input);
  if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
  const f = parsed.data;
  const target = parseAmount(f.targetAmount, f.currency);
  if (target === null || target <= 0n) throw new UserError("Enter a target greater than zero.");
  const saved = f.savedAmount.trim() ? parseAmount(f.savedAmount, f.currency) : 0n;
  if (saved === null || saved < 0n)
    throw new UserError("The amount saved so far doesn't look right.");
  const values = {
    name: f.name,
    currency: f.currency,
    targetAmount: target,
    targetDate: f.targetDate || null,
    linkedAccountId: f.linkedAccountId || null,
    categoryId: f.linkedAccountId ? null : f.categoryId || null,
    savedAmount: saved,
  };
  const db = await getDb();
  if (id) {
    await db.update(g).set(values).where(eq(g.id, id));
    await audit("goal.updated", { entity: "goal", entityId: id });
    return id;
  }
  const [row] = await db.insert(g).values(values).returning({ id: g.id });
  await audit("goal.created", { entity: "goal", entityId: row.id });
  return row.id;
}

export async function setGoalAchieved(id: string, achieved: boolean) {
  const db = await getDb();
  await db
    .update(g)
    .set({ achievedAt: achieved ? new Date() : null })
    .where(eq(g.id, id));
  await audit(achieved ? "goal.achieved" : "goal.reopened", { entity: "goal", entityId: id });
}

export async function deleteGoal(id: string) {
  const db = await getDb();
  await db.delete(g).where(eq(g.id, id));
  await audit("goal.deleted", { entity: "goal", entityId: id });
}

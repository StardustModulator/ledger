import "server-only";
import { and, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type DbOrTx } from "@/db";
import { applyRules, type Rule, type RuleSubject } from "@/lib/rules";
import { UserError } from "../action";
import { audit } from "../auth/audit";
import { decryptNullable } from "../crypto";

const r = schema.rule;

export async function listRules(tx?: DbOrTx): Promise<(Rule & { hitCount: number })[]> {
  const db = tx ?? (await getDb());
  const rows = await db.select().from(r).orderBy(r.priority, r.createdAt);
  return rows.map((row) => ({
    id: row.id,
    priority: row.priority,
    match: row.match,
    actions: row.actions,
    enabled: row.enabled,
    hitCount: row.hitCount,
  }));
}

/** Applies the rules to a new transaction and counts the hits. */
export async function runRules(tx: DbOrTx, subject: RuleSubject) {
  const rules = await listRules(tx);
  if (rules.length === 0) return null;
  const result = applyRules(rules, subject);
  if (result.matched.length > 0) {
    await tx
      .update(r)
      .set({ hitCount: sql`${r.hitCount} + 1` })
      .where(inArray(r.id, result.matched));
  }
  return result;
}

const condition = z.object({
  field: z.enum(["payee", "notes", "amount", "account"]),
  op: z.enum(["contains", "equals", "starts_with", "gt", "lt"]),
  value: z.string().trim().min(1, "Each condition needs a value").max(100),
});
const ruleInput = z
  .object({
    priority: z.number().int().min(1).max(999).default(100),
    match: z.array(condition).min(1, "Add at least one condition").max(5),
    actions: z.object({
      categoryId: z
        .string()
        .optional()
        .transform((v) => v || undefined),
      payee: z
        .string()
        .trim()
        .max(80)
        .optional()
        .transform((v) => v || undefined),
      tag: z
        .string()
        .trim()
        .max(40)
        .optional()
        .transform((v) => v?.replace(/^#/, "").toLowerCase() || undefined),
    }),
    enabled: z.boolean().default(true),
  })
  .refine((v) => v.actions.categoryId || v.actions.payee || v.actions.tag, {
    message: "Choose what the rule should do",
  })
  .refine(
    (v) =>
      v.match.every(
        (c) => (c.field === "amount") === ["gt", "lt"].includes(c.op) || c.op === "equals",
      ),
    { message: "“More than / less than” only work with Amount" },
  );
export type RuleInput = z.input<typeof ruleInput>;

function parse(input: RuleInput) {
  const parsed = ruleInput.safeParse(input);
  if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
  return parsed.data;
}

export async function saveRule(id: string | null, input: RuleInput): Promise<string> {
  const values = parse(input);
  const db = await getDb();
  if (id) {
    await db.update(r).set(values).where(eq(r.id, id));
    await audit("rule.updated", { entity: "rule", entityId: id });
    return id;
  }
  const [row] = await db.insert(r).values(values).returning({ id: r.id });
  await audit("rule.created", { entity: "rule", entityId: row.id });
  return row.id;
}

export async function deleteRule(id: string) {
  const db = await getDb();
  await db.delete(r).where(eq(r.id, id));
  await audit("rule.deleted", { entity: "rule", entityId: id });
}

/** Runs the rules over every uncategorised transaction. Returns how many were categorised. */
export async function applyRulesToUncategorized(): Promise<number> {
  const db = await getDb();
  const t = schema.transaction;
  const sp = schema.transactionSplit;
  return db.transaction(async (tx) => {
    const rules = (await listRules(tx)).filter((rule) => rule.actions.categoryId);
    if (rules.length === 0) return 0;
    const rows = await tx
      .select({
        splitId: sp.id,
        amount: t.amount,
        notesEnc: t.notesEnc,
        payee: schema.payee.name,
        accountNameEnc: schema.account.nameEnc,
      })
      .from(sp)
      .innerJoin(t, eq(t.id, sp.transactionId))
      .innerJoin(schema.account, eq(schema.account.id, t.accountId))
      .leftJoin(schema.payee, eq(schema.payee.id, t.payeeId))
      .where(and(isNull(sp.categoryId), isNull(t.deletedAt), eq(t.isTransfer, false)));
    let count = 0;
    for (const row of rows) {
      const result = applyRules(rules, {
        payee: row.payee ?? "",
        notes: decryptNullable(row.notesEnc) ?? "",
        account: decryptNullable(row.accountNameEnc) ?? "",
        amount: row.amount < 0n ? -row.amount : row.amount,
      });
      if (!result.categoryId) continue;
      await tx.update(sp).set({ categoryId: result.categoryId }).where(eq(sp.id, row.splitId));
      await tx
        .update(r)
        .set({ hitCount: sql`${r.hitCount} + 1` })
        .where(inArray(r.id, result.matched));
      count++;
    }
    if (count > 0) await audit("rule.applied", { meta: { count } }, tx);
    return count;
  });
}

export type RuleSuggestion = { payee: string; categoryId: string; categoryName: string };

/** Payees re-categorised by hand at least twice that no rule covers yet. */
export async function ruleSuggestions(): Promise<RuleSuggestion[]> {
  const db = await getDb();
  const [payees, rules] = await Promise.all([
    db
      .select({
        name: schema.payee.name,
        categoryId: schema.payee.defaultCategoryId,
        categoryName: schema.category.name,
      })
      .from(schema.payee)
      .innerJoin(schema.category, eq(schema.category.id, schema.payee.defaultCategoryId))
      .where(gte(schema.payee.recategorizedCount, 2)),
    listRules(db),
  ]);
  const covered = (name: string) =>
    rules.some((rule) =>
      rule.match.some(
        (c) => c.field === "payee" && name.toLowerCase().includes(c.value.trim().toLowerCase()),
      ),
    );
  return payees
    .filter((p) => p.categoryId && !covered(p.name))
    .map((p) => ({ payee: p.name, categoryId: p.categoryId!, categoryName: p.categoryName }));
}

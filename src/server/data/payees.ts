import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { getDb, schema, type DbOrTx } from "@/db";

export type PayeeView = {
  id: string;
  name: string;
  defaultCategoryId: string | null;
  useCount: number;
};

export const cleanPayeeName = (name: string) => name.replace(/\s+/g, " ").trim().slice(0, 80);

/** Finds a payee by name (case-insensitive) or creates it, and records the use. */
export async function touchPayee(
  tx: DbOrTx,
  rawName: string,
): Promise<{ id: string; defaultCategoryId: string | null }> {
  const name = cleanPayeeName(rawName);
  const [existing] = await tx
    .select()
    .from(schema.payee)
    .where(sql`lower(${schema.payee.name}) = ${name.toLowerCase()}`)
    .limit(1);
  if (existing) {
    await tx
      .update(schema.payee)
      .set({ lastUsedAt: new Date(), useCount: existing.useCount + 1 })
      .where(eq(schema.payee.id, existing.id));
    return { id: existing.id, defaultCategoryId: existing.defaultCategoryId };
  }
  const [created] = await tx
    .insert(schema.payee)
    .values({ name, lastUsedAt: new Date(), useCount: 1 })
    .returning({ id: schema.payee.id });
  return { id: created.id, defaultCategoryId: null };
}

export async function listPayees(tx?: DbOrTx): Promise<PayeeView[]> {
  const db = tx ?? (await getDb());
  return db
    .select({
      id: schema.payee.id,
      name: schema.payee.name,
      defaultCategoryId: schema.payee.defaultCategoryId,
      useCount: schema.payee.useCount,
    })
    .from(schema.payee)
    .orderBy(desc(schema.payee.useCount), schema.payee.name);
}

export async function listTags(tx?: DbOrTx): Promise<string[]> {
  const db = tx ?? (await getDb());
  const rows = await db.select({ name: schema.tag.name }).from(schema.tag).orderBy(schema.tag.name);
  return rows.map((r) => r.name);
}

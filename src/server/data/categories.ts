import "server-only";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type DbOrTx } from "@/db";
import { UserError } from "../action";
import { audit } from "../auth/audit";

export type CategoryView = {
  id: string;
  name: string;
  groupId: string;
  groupName: string;
  isIncome: boolean;
  isArchived: boolean;
  isTransferLike: boolean;
  taxTag: string | null;
};
export type CategoryGroupView = {
  id: string;
  name: string;
  isIncome: boolean;
  categories: CategoryView[];
};

export async function listCategoryTree(
  opts: { includeArchived?: boolean } = {},
  tx?: DbOrTx,
): Promise<CategoryGroupView[]> {
  const db = tx ?? (await getDb());
  const [groups, categories] = await Promise.all([
    db
      .select()
      .from(schema.categoryGroup)
      .orderBy(schema.categoryGroup.sortOrder, schema.categoryGroup.name),
    db.select().from(schema.category).orderBy(schema.category.sortOrder, schema.category.name),
  ]);
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    isIncome: g.isIncome,
    categories: categories
      .filter((c) => c.groupId === g.id && (opts.includeArchived || !c.isArchived))
      .map((c) => ({
        id: c.id,
        name: c.name,
        groupId: g.id,
        groupName: g.name,
        isIncome: g.isIncome,
        isArchived: c.isArchived,
        isTransferLike: c.isTransferLike,
        taxTag: c.taxTag,
      })),
  }));
}

export async function listCategories(opts: { includeArchived?: boolean } = {}, tx?: DbOrTx) {
  return (await listCategoryTree(opts, tx)).flatMap((g) => g.categories);
}

const name = z.string().trim().min(1, "Name can't be empty").max(60);

function valid<T>(schemaToUse: z.ZodType<T>, value: unknown): T {
  const parsed = schemaToUse.safeParse(value);
  if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
  return parsed.data;
}

export async function createGroup(input: { name: string; isIncome: boolean }) {
  const db = await getDb();
  const [{ max }] = await db
    .select({ max: sql<number>`coalesce(max(${schema.categoryGroup.sortOrder}), -1)` })
    .from(schema.categoryGroup);
  const [row] = await db
    .insert(schema.categoryGroup)
    .values({ name: valid(name, input.name), isIncome: input.isIncome, sortOrder: Number(max) + 1 })
    .returning({ id: schema.categoryGroup.id });
  await audit("category_group.created", { entity: "category_group", entityId: row.id });
  return row.id;
}

export async function renameGroup(id: string, newName: string) {
  const db = await getDb();
  await db
    .update(schema.categoryGroup)
    .set({ name: valid(name, newName) })
    .where(eq(schema.categoryGroup.id, id));
  await audit("category_group.renamed", { entity: "category_group", entityId: id });
}

export async function createCategory(input: { groupId: string; name: string }) {
  const db = await getDb();
  const [{ max }] = await db
    .select({ max: sql<number>`coalesce(max(${schema.category.sortOrder}), -1)` })
    .from(schema.category)
    .where(eq(schema.category.groupId, input.groupId));
  const [row] = await db
    .insert(schema.category)
    .values({ groupId: input.groupId, name: valid(name, input.name), sortOrder: Number(max) + 1 })
    .returning({ id: schema.category.id });
  await audit("category.created", { entity: "category", entityId: row.id });
  return row.id;
}

export async function updateCategory(
  id: string,
  patch: { name?: string; groupId?: string; isArchived?: boolean; isTransferLike?: boolean },
) {
  const db = await getDb();
  const values = {
    ...(patch.name !== undefined ? { name: valid(name, patch.name) } : {}),
    ...(patch.groupId !== undefined ? { groupId: patch.groupId } : {}),
    ...(patch.isArchived !== undefined ? { isArchived: patch.isArchived } : {}),
    ...(patch.isTransferLike !== undefined ? { isTransferLike: patch.isTransferLike } : {}),
  };
  if (Object.keys(values).length === 0) return;
  await db.update(schema.category).set(values).where(eq(schema.category.id, id));
  await audit("category.updated", {
    entity: "category",
    entityId: id,
    meta: { fields: Object.keys(values).join(",") },
  });
}

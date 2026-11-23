import { getDb, resetDbForTests, schema } from "@/db";
import { createAccount, type AccountInput } from "@/server/data/accounts";
import { listCategories } from "@/server/data/categories";
import { seedDefaults } from "@/server/data/seed";

/** Fresh in-memory database with default categories and a completed-setup user. */
export async function freshLedger(user: Partial<typeof schema.user.$inferInsert> = {}) {
  await resetDbForTests();
  const db = await getDb();
  await db.insert(schema.user).values({
    displayName: "Test",
    baseCurrency: "USD",
    timezone: "America/New_York",
    setupCompletedAt: new Date(),
    ...user,
  });
  await seedDefaults();
  return db;
}

export const account = (over: Partial<AccountInput> = {}) =>
  createAccount({
    name: "Checking",
    type: "checking",
    currency: "USD",
    openingBalance: "0",
    openingDate: "2026-01-01",
    onBudget: true,
    ...over,
  });

export async function categoryId(name: string): Promise<string> {
  const found = (await listCategories()).find((c) => c.name === name);
  if (!found) throw new Error(`No category named ${name}`);
  return found.id;
}

import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type DbOrTx } from "@/db";
import { isISODate } from "@/lib/dates";
import { CURRENCIES, parseAmount } from "@/lib/money";
import { UserError } from "../action";
import { audit } from "../auth/audit";
import { decryptField, decryptNullable, encryptField, encryptNullable } from "../crypto";

export const ACCOUNT_TYPES = schema.accountType.enumValues;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

/** Types whose balance is money owed (shown as liabilities in net worth). */
export const LIABILITY_TYPES: ReadonlySet<AccountType> = new Set([
  "credit_card",
  "loan",
  "liability",
]);

export type AccountView = {
  id: string;
  name: string;
  type: AccountType;
  currency: string;
  institutionId: string | null;
  institutionName: string | null;
  country: string;
  last4: string | null;
  openingBalance: bigint;
  openingDate: string;
  creditLimit: bigint | null;
  statementDay: number | null;
  dueDay: number | null;
  interestRateBps: number | null;
  onBudget: boolean;
  isArchived: boolean;
  color: string | null;
  aliases: string[];
  /** Opening balance + every non-deleted transaction. */
  balance: bigint;
  /** Same, excluding pending transactions. */
  clearedBalance: bigint;
};

const countryFor = (institutionCountry: string | null, currency: string) =>
  institutionCountry ?? (currency === "INR" ? "IN" : currency === "USD" ? "US" : "··");

export async function listAccounts(
  opts: { includeArchived?: boolean } = {},
  tx?: DbOrTx,
): Promise<AccountView[]> {
  const db = tx ?? (await getDb());
  const a = schema.account;
  const t = schema.transaction;
  const [rows, sums] = await Promise.all([
    db
      .select({
        account: a,
        institutionName: schema.institution.name,
        country: schema.institution.country,
      })
      .from(a)
      .leftJoin(schema.institution, eq(a.institutionId, schema.institution.id))
      .where(opts.includeArchived ? undefined : eq(a.isArchived, false))
      .orderBy(a.sortOrder, a.createdAt),
    db
      .select({
        accountId: t.accountId,
        total: sql<string>`coalesce(sum(${t.amount}), 0)`,
        cleared: sql<string>`coalesce(sum(${t.amount}) filter (where ${t.status} <> 'pending'), 0)`,
      })
      .from(t)
      .where(isNull(t.deletedAt))
      .groupBy(t.accountId),
  ]);
  const byAccount = new Map(sums.map((s) => [s.accountId, s]));
  return rows.map(({ account, institutionName, country }) => {
    const s = byAccount.get(account.id);
    return {
      id: account.id,
      name: decryptField(account.nameEnc),
      type: account.type,
      currency: account.currency,
      institutionId: account.institutionId,
      institutionName,
      country: countryFor(country, account.currency),
      last4: decryptNullable(account.last4Enc),
      openingBalance: account.openingBalance,
      openingDate: account.openingDate,
      creditLimit: account.creditLimit,
      statementDay: account.statementDay,
      dueDay: account.dueDay,
      interestRateBps: account.interestRateBps,
      onBudget: account.onBudget,
      isArchived: account.isArchived,
      color: account.color,
      aliases: account.aliases,
      balance: account.openingBalance + BigInt(s?.total ?? 0),
      clearedBalance: account.openingBalance + BigInt(s?.cleared ?? 0),
    };
  });
}

export async function getAccount(id: string): Promise<AccountView | null> {
  return (await listAccounts({ includeArchived: true })).find((a) => a.id === id) ?? null;
}

export async function accountHasTransactions(id: string): Promise<boolean> {
  const db = await getDb();
  const [row] = await db
    .select({ id: schema.transaction.id })
    .from(schema.transaction)
    .where(and(eq(schema.transaction.accountId, id), isNull(schema.transaction.deletedAt)))
    .limit(1);
  return Boolean(row);
}

export async function listInstitutions() {
  const db = await getDb();
  return db
    .select()
    .from(schema.institution)
    .orderBy(schema.institution.country, schema.institution.name);
}

const optionalDay = z
  .union([z.literal(""), z.coerce.number().int().min(1).max(31)])
  .optional()
  .transform((v) => (v === "" || v === undefined ? null : v));

/** Form input: amounts arrive as typed text and are parsed against the account currency. */
export const accountInput = z
  .object({
    name: z.string().trim().min(1, "Give the account a name").max(60),
    type: z.enum(ACCOUNT_TYPES),
    currency: z.string().refine((c) => c in CURRENCIES, "Unknown currency"),
    institutionId: z
      .string()
      .optional()
      .transform((v) => v || null),
    last4: z
      .string()
      .trim()
      .optional()
      .refine((v) => !v || /^\d{4}$/.test(v), "Last 4 digits only — never the full number")
      .transform((v) => v || null),
    openingBalance: z.string().default("0"),
    openingDate: z.string().refine(isISODate, "Pick a valid date"),
    creditLimit: z.string().optional(),
    statementDay: optionalDay,
    dueDay: optionalDay,
    interestRate: z.string().optional(),
    onBudget: z.boolean().default(true),
    aliases: z.string().optional(),
  })
  .transform((v, ctx) => {
    const opening = parseAmount(v.openingBalance || "0", v.currency);
    if (opening === null) {
      ctx.addIssue({ code: "custom", message: "Opening balance isn't a valid amount" });
      return z.NEVER;
    }
    let creditLimit: bigint | null = null;
    if (v.creditLimit?.trim()) {
      creditLimit = parseAmount(v.creditLimit, v.currency);
      if (creditLimit === null || creditLimit < 0n) {
        ctx.addIssue({ code: "custom", message: "Credit limit isn't a valid amount" });
        return z.NEVER;
      }
    }
    let interestRateBps: number | null = null;
    if (v.interestRate?.trim()) {
      const pct = Number(v.interestRate);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        ctx.addIssue({ code: "custom", message: "Interest rate should be a percentage like 7.25" });
        return z.NEVER;
      }
      interestRateBps = Math.round(pct * 100);
    }
    const aliases = [
      ...new Set(
        (v.aliases ?? "")
          .toLowerCase()
          .split(/[\s,]+/)
          .filter((a) => /^[a-z0-9]{2,20}$/.test(a)),
      ),
    ];
    return {
      nameEnc: encryptField(v.name),
      type: v.type,
      currency: v.currency,
      institutionId: v.institutionId,
      last4Enc: encryptNullable(v.last4),
      // Debts are entered as positive numbers ("I owe 500") and stored negative.
      openingBalance: LIABILITY_TYPES.has(v.type) && opening > 0n ? -opening : opening,
      openingDate: v.openingDate,
      creditLimit,
      statementDay: v.statementDay,
      dueDay: v.dueDay,
      interestRateBps,
      onBudget: v.onBudget,
      aliases,
    };
  });

export type AccountInput = z.input<typeof accountInput>;

function parse(input: AccountInput) {
  const parsed = accountInput.safeParse(input);
  if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
  return parsed.data;
}

export async function createAccount(input: AccountInput): Promise<string> {
  const values = parse(input);
  const db = await getDb();
  const [row] = await db.insert(schema.account).values(values).returning({ id: schema.account.id });
  await audit("account.created", { entity: "account", entityId: row.id });
  return row.id;
}

export async function updateAccount(id: string, input: AccountInput) {
  const values = parse(input);
  const db = await getDb();
  const [existing] = await db.select().from(schema.account).where(eq(schema.account.id, id));
  if (!existing) throw new UserError("That account no longer exists.");
  if (existing.currency !== values.currency) {
    const [used] = await db
      .select({ id: schema.transaction.id })
      .from(schema.transaction)
      .where(and(eq(schema.transaction.accountId, id), isNull(schema.transaction.deletedAt)))
      .limit(1);
    if (used) throw new UserError("The currency can't change once the account has transactions.");
  }
  await db.update(schema.account).set(values).where(eq(schema.account.id, id));
  await audit("account.updated", { entity: "account", entityId: id });
}

export async function setAccountArchived(id: string, isArchived: boolean) {
  const db = await getDb();
  await db.update(schema.account).set({ isArchived }).where(eq(schema.account.id, id));
  await audit(isArchived ? "account.archived" : "account.restored", {
    entity: "account",
    entityId: id,
  });
}

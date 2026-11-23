import "server-only";
import { and, eq, gte, isNotNull, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { addDays, isISODate, todayIn, type ISODate } from "@/lib/dates";
import { parseAmount } from "@/lib/money";
import { detectRecurring, type RecurringSuggestion } from "@/lib/recurring-detect";
import { nextOccurrence, occurrencesBetween, parseRRule } from "@/lib/rrule";
import { UserError } from "../action";
import { audit } from "../auth/audit";
import { listAccounts } from "./accounts";
import { touchPayee } from "./payees";
import { createTransaction } from "./transactions";

const rc = schema.recurring;

export type RecurringView = {
  id: string;
  name: string;
  accountId: string;
  accountName: string;
  currency: string;
  categoryId: string | null;
  categoryName: string | null;
  payee: string | null;
  amount: bigint;
  isEstimate: boolean;
  scheduleRrule: string;
  nextDate: ISODate;
  remindDaysBefore: number;
  active: boolean;
};

export async function listRecurring(
  opts: { includeInactive?: boolean } = {},
): Promise<RecurringView[]> {
  const db = await getDb();
  const [rows, accounts] = await Promise.all([
    db
      .select({ r: rc, payee: schema.payee.name, categoryName: schema.category.name })
      .from(rc)
      .leftJoin(schema.payee, eq(schema.payee.id, rc.payeeId))
      .leftJoin(schema.category, eq(schema.category.id, rc.categoryId))
      .where(opts.includeInactive ? undefined : eq(rc.active, true))
      .orderBy(rc.nextDate),
    listAccounts({ includeArchived: true }),
  ]);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  return rows.map(({ r, payee, categoryName }) => ({
    id: r.id,
    name: r.name,
    accountId: r.accountId,
    accountName: byId.get(r.accountId)?.name ?? "Account",
    currency: byId.get(r.accountId)?.currency ?? "USD",
    categoryId: r.categoryId,
    categoryName,
    payee,
    amount: r.amount,
    isEstimate: r.isEstimate,
    scheduleRrule: r.scheduleRrule,
    nextDate: r.nextDate,
    remindDaysBefore: r.remindDaysBefore,
    active: r.active,
  }));
}

const form = z.object({
  name: z.string().trim().min(1, "Give it a name").max(60),
  kind: z.enum(["expense", "income"]),
  accountId: z.string().min(1, "Choose an account"),
  categoryId: z.string().default(""),
  amount: z.string(),
  isEstimate: z.boolean().default(false),
  scheduleRrule: z.string().refine((v) => parseRRule(v) !== null, "That schedule isn't supported"),
  nextDate: z.string().refine(isISODate, "Pick a valid date"),
  remindDaysBefore: z.number().int().min(0).max(30).default(3),
});
export type RecurringForm = z.input<typeof form>;

export async function saveRecurring(id: string | null, input: RecurringForm): Promise<string> {
  const parsed = form.safeParse(input);
  if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
  const f = parsed.data;
  const db = await getDb();
  const [account] = await db
    .select()
    .from(schema.account)
    .where(eq(schema.account.id, f.accountId));
  if (!account) throw new UserError("That account no longer exists.");
  const magnitude = parseAmount(f.amount, account.currency);
  if (magnitude === null || magnitude <= 0n)
    throw new UserError("Enter an amount greater than zero.");
  return db.transaction(async (tx) => {
    const payee = await touchPayee(tx, f.name);
    const values = {
      name: f.name,
      accountId: f.accountId,
      payeeId: payee.id,
      categoryId: f.categoryId || null,
      amount: f.kind === "expense" ? -magnitude : magnitude,
      isEstimate: f.isEstimate,
      scheduleRrule: f.scheduleRrule,
      nextDate: f.nextDate,
      remindDaysBefore: f.remindDaysBefore,
      active: true,
    };
    if (id) {
      await tx.update(rc).set(values).where(eq(rc.id, id));
      await audit("recurring.updated", { entity: "recurring", entityId: id }, tx);
      return id;
    }
    const [row] = await tx.insert(rc).values(values).returning({ id: rc.id });
    await audit("recurring.created", { entity: "recurring", entityId: row.id }, tx);
    return row.id;
  });
}

export async function setRecurringActive(id: string, active: boolean) {
  const db = await getDb();
  await db.update(rc).set({ active }).where(eq(rc.id, id));
  await audit(active ? "recurring.resumed" : "recurring.stopped", {
    entity: "recurring",
    entityId: id,
  });
}

/**
 * Daily job: every recurring item that is due becomes a PENDING transaction on its due date
 * (so it shows up as "upcoming" to confirm), and the schedule moves on. Idempotent: an item is
 * only posted for a date once because `next_date` advances in the same DB transaction.
 */
export async function postDueRecurring(today?: ISODate): Promise<{ posted: number }> {
  const db = await getDb();
  const [user] = await db.select({ tz: schema.user.timezone }).from(schema.user).limit(1);
  const now = today ?? todayIn(user?.tz ?? "UTC");
  const due = await db
    .select()
    .from(rc)
    .where(and(eq(rc.active, true), lte(rc.nextDate, now)));
  let posted = 0;
  for (const item of due) {
    await db.transaction(async (tx) => {
      let date: ISODate | null = item.nextDate;
      // Catch up on anything missed (bounded, in case the app was unused for a long time).
      for (let i = 0; date && date <= now && i < 24; i++) {
        const [payee] = item.payeeId
          ? await tx
              .select({ name: schema.payee.name })
              .from(schema.payee)
              .where(eq(schema.payee.id, item.payeeId))
          : [];
        await createTransaction(
          {
            accountId: item.accountId,
            date,
            amount: item.amount,
            payee: payee?.name ?? item.name,
            categoryId: item.categoryId,
            status: "pending",
            recurringId: item.id,
            notes: item.isEstimate ? "Estimated — update when the real amount is known" : null,
          },
          tx,
        );
        posted++;
        date = nextOccurrence(item.scheduleRrule, item.nextDate, date);
      }
      if (date) await tx.update(rc).set({ nextDate: date }).where(eq(rc.id, item.id));
      else await tx.update(rc).set({ active: false }).where(eq(rc.id, item.id));
    });
  }
  return { posted };
}

export type Upcoming = { recurring: RecurringView; date: ISODate };

/** Scheduled occurrences in [from, to], soonest first. */
export function upcoming(items: RecurringView[], from: ISODate, to: ISODate): Upcoming[] {
  return items
    .filter((r) => r.active)
    .flatMap((r) =>
      occurrencesBetween(r.scheduleRrule, r.nextDate, r.nextDate, from, to).map((date) => ({
        recurring: r,
        date,
      })),
    )
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Bills whose reminder window has opened (due within `remindDaysBefore` days). */
export function dueSoon(items: RecurringView[], today: ISODate): RecurringView[] {
  return items.filter(
    (r) =>
      r.active &&
      r.amount < 0n &&
      r.nextDate >= today &&
      r.nextDate <= addDays(today, r.remindDaysBefore),
  );
}

/** Looks through the last 14 months for payments that repeat but aren't set up yet. */
export async function recurringSuggestions(today: ISODate): Promise<RecurringSuggestion[]> {
  const db = await getDb();
  const t = schema.transaction;
  const [rows, existing] = await Promise.all([
    db
      .select({
        payee: schema.payee.name,
        date: t.date,
        amount: t.amount,
        accountId: t.accountId,
        id: t.id,
      })
      .from(t)
      .innerJoin(schema.payee, eq(schema.payee.id, t.payeeId))
      .where(
        and(
          isNull(t.deletedAt),
          eq(t.isTransfer, false),
          isNotNull(t.payeeId),
          isNull(t.recurringId),
          gte(t.date, addDays(today, -430)),
        ),
      ),
    db.select({ name: rc.name }).from(rc),
  ]);
  if (rows.length === 0) return [];
  const splits = await db
    .select({
      transactionId: schema.transactionSplit.transactionId,
      categoryId: schema.transactionSplit.categoryId,
    })
    .from(schema.transactionSplit);
  const categoryOf = new Map(splits.map((s) => [s.transactionId, s.categoryId]));
  const taken = new Set(existing.map((e) => e.name.toLowerCase()));
  return detectRecurring(
    rows.map((r) => ({ ...r, categoryId: categoryOf.get(r.id) ?? null })),
    today,
  ).filter((s) => !taken.has(s.payee.toLowerCase()));
}

import "server-only";
import { eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { toCsv } from "@/lib/csv";
import { toDecimalString } from "@/lib/money";
import { decryptNullable } from "../crypto";
import { listAccounts } from "./accounts";
import { listCategories } from "./categories";

/** bigint → string and Date → ISO, so the result is plain JSON. */
function plain<T>(value: T): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? v.toString() : v), 0),
  );
}

/**
 * Everything in the ledger as one readable JSON document (notes and account names decrypted —
 * this is your own data leaving in a file you control). Sign-in secrets, sessions and the
 * encrypted receipt files are NOT included.
 */
export async function exportEverything() {
  const db = await getDb();
  const [user] = await db.select().from(schema.user).limit(1);
  const [
    accounts,
    institutions,
    groups,
    categories,
    payees,
    tags,
    transactions,
    splits,
    transactionTags,
    budgets,
    recurring,
    rules,
    goals,
    fxRates,
    checkins,
    reconciliations,
    importBatches,
    attachments,
  ] = await Promise.all([
    listAccounts({ includeArchived: true }),
    db.select().from(schema.institution),
    db.select().from(schema.categoryGroup),
    db.select().from(schema.category),
    db.select().from(schema.payee),
    db.select().from(schema.tag),
    db.select().from(schema.transaction).where(isNull(schema.transaction.deletedAt)),
    db.select().from(schema.transactionSplit),
    db.select().from(schema.transactionTag),
    db.select().from(schema.budgetMonth),
    db.select().from(schema.recurring),
    db.select().from(schema.rule),
    db.select().from(schema.goal),
    db.select().from(schema.fxRate).where(eq(schema.fxRate.source, "manual")),
    db.select().from(schema.checkin),
    db.select().from(schema.reconciliation),
    db.select().from(schema.importBatch),
    db
      .select({
        id: schema.attachment.id,
        transactionId: schema.attachment.transactionId,
        mime: schema.attachment.mime,
        size: schema.attachment.size,
        sha256: schema.attachment.sha256,
        createdAt: schema.attachment.createdAt,
      })
      .from(schema.attachment),
  ]);
  const [
    rulesConfig,
    remittances,
    tuitionBills,
    i20Funding,
    workShifts,
    academicTerms,
    workAuthorizations,
    paystubs,
    travelDays,
    immigrationDocs,
    creditScores,
    f1Profile,
    taxChecklists,
  ] = await Promise.all([
    db.select().from(schema.rulesConfig),
    db.select().from(schema.remittance),
    db.select().from(schema.tuitionBill),
    db.select().from(schema.i20Funding),
    db.select().from(schema.workShift),
    db.select().from(schema.academicTerm),
    db.select().from(schema.workAuthorization),
    db.select().from(schema.paystub),
    db.select().from(schema.travelDay),
    db.select().from(schema.immigrationDoc),
    db.select().from(schema.creditScore),
    db.select().from(schema.f1Profile),
    db.select().from(schema.taxChecklist),
  ]);
  const live = new Set(transactions.map((t) => t.id));
  return plain({
    format: "ledger-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    note: "Amounts are integer minor units (paise/cents) of the account's currency.",
    profile: user
      ? {
          displayName: user.displayName,
          baseCurrency: user.baseCurrency,
          timezone: user.timezone,
          budgetMode: user.budgetMode,
        }
      : null,
    accounts,
    institutions,
    categoryGroups: groups,
    categories,
    payees,
    tags,
    transactions: transactions.map(({ notesEnc, ...t }) => ({
      ...t,
      notes: decryptNullable(notesEnc),
    })),
    transactionSplits: splits.filter((s) => live.has(s.transactionId)),
    transactionTags: transactionTags.filter((t) => live.has(t.transactionId)),
    budgets,
    recurring,
    rules,
    goals,
    manualExchangeRates: fxRates,
    checkins,
    reconciliations,
    importBatches,
    attachments,
    f1: {
      rulesConfig,
      remittances: remittances.map(({ remitterPanLast4Enc, ...r }) => ({
        ...r,
        remitterPanLast4: decryptNullable(remitterPanLast4Enc),
      })),
      tuitionBills,
      i20Funding,
      workShifts,
      academicTerms,
      workAuthorizations,
      paystubs,
      travelDays,
      immigrationDocs: immigrationDocs.map(({ numberLast4Enc, ...d }) => ({
        ...d,
        numberLast4: decryptNullable(numberLast4Enc),
      })),
      creditScores,
      profile: f1Profile,
      taxChecklists,
    },
  });
}

export const CSV_TABLES = [
  "transactions",
  "accounts",
  "categories",
  "budgets",
  "recurring",
  "goals",
] as const;
export type CsvTable = (typeof CSV_TABLES)[number];

export async function exportCsv(table: CsvTable): Promise<string> {
  const db = await getDb();
  const [accounts, categories] = await Promise.all([
    listAccounts({ includeArchived: true }),
    listCategories({ includeArchived: true }),
  ]);
  const account = new Map(accounts.map((a) => [a.id, a]));
  const category = new Map(categories.map((c) => [c.id, c]));
  const money = (minor: bigint | null, currency: string) =>
    minor === null ? "" : toDecimalString(minor, currency);

  if (table === "transactions") {
    const t = schema.transaction;
    const [rows, splits, tags] = await Promise.all([
      db
        .select({ t, payee: schema.payee.name })
        .from(t)
        .leftJoin(schema.payee, eq(schema.payee.id, t.payeeId))
        .where(isNull(t.deletedAt))
        .orderBy(t.date, t.createdAt),
      db.select().from(schema.transactionSplit),
      db
        .select({ transactionId: schema.transactionTag.transactionId, name: schema.tag.name })
        .from(schema.transactionTag)
        .innerJoin(schema.tag, eq(schema.tag.id, schema.transactionTag.tagId)),
    ]);
    const out: unknown[][] = [];
    for (const { t: tx, payee } of rows) {
      const acc = account.get(tx.accountId);
      const currency = acc?.currency ?? "USD";
      const tagList = tags
        .filter((g) => g.transactionId === tx.id)
        .map((g) => g.name)
        .join(" ");
      const lines = tx.isTransfer ? [null] : splits.filter((s) => s.transactionId === tx.id);
      // One CSV row per split, so category totals can be summed directly in a spreadsheet.
      for (const split of lines.length ? lines : [null]) {
        const c = split?.categoryId ? category.get(split.categoryId) : undefined;
        out.push([
          tx.date,
          acc?.name ?? "",
          currency,
          money(split ? split.amount : tx.amount, currency),
          payee ?? "",
          tx.isTransfer ? "Transfer" : (c?.groupName ?? ""),
          tx.isTransfer ? "" : (c?.name ?? "Uncategorised"),
          decryptNullable(tx.notesEnc) ?? "",
          split?.memo ?? "",
          tagList,
          tx.status,
          tx.id,
        ]);
      }
    }
    return toCsv(
      [
        "Date",
        "Account",
        "Currency",
        "Amount",
        "Payee",
        "Group",
        "Category",
        "Note",
        "Split memo",
        "Tags",
        "Status",
        "Id",
      ],
      out,
    );
  }
  if (table === "accounts") {
    return toCsv(
      [
        "Name",
        "Type",
        "Currency",
        "Institution",
        "Country",
        "Last 4",
        "Opening balance",
        "Opening date",
        "Balance",
        "On budget",
        "Archived",
      ],
      accounts.map((a) => [
        a.name,
        a.type,
        a.currency,
        a.institutionName ?? "",
        a.country,
        a.last4 ?? "",
        money(a.openingBalance, a.currency),
        a.openingDate,
        money(a.balance, a.currency),
        a.onBudget ? "yes" : "no",
        a.isArchived ? "yes" : "no",
      ]),
    );
  }
  if (table === "categories") {
    return toCsv(
      ["Group", "Category", "Income", "Archived", "Tax tag"],
      categories.map((c) => [
        c.groupName,
        c.name,
        c.isIncome ? "yes" : "no",
        c.isArchived ? "yes" : "no",
        c.taxTag ?? "",
      ]),
    );
  }
  if (table === "budgets") {
    const rows = await db.select().from(schema.budgetMonth).orderBy(schema.budgetMonth.month);
    return toCsv(
      ["Month", "Group", "Category", "Assigned", "Currency"],
      rows.map((b) => [
        b.month.slice(0, 7),
        category.get(b.categoryId)?.groupName ?? "",
        category.get(b.categoryId)?.name ?? "",
        money(b.assigned, b.currency),
        b.currency,
      ]),
    );
  }
  if (table === "recurring") {
    const rows = await db.select().from(schema.recurring).orderBy(schema.recurring.nextDate);
    return toCsv(
      ["Name", "Account", "Currency", "Amount", "Estimate", "Schedule", "Next date", "Active"],
      rows.map((r) => {
        const acc = account.get(r.accountId);
        return [
          r.name,
          acc?.name ?? "",
          acc?.currency ?? "",
          money(r.amount, acc?.currency ?? "USD"),
          r.isEstimate ? "yes" : "no",
          r.scheduleRrule,
          r.nextDate,
          r.active ? "yes" : "no",
        ];
      }),
    );
  }
  const rows = await db.select().from(schema.goal).orderBy(schema.goal.createdAt);
  return toCsv(
    ["Name", "Target", "Currency", "Target date", "Saved (manual)", "Reached"],
    rows.map((g) => [
      g.name,
      money(g.targetAmount, g.currency),
      g.currency,
      g.targetDate ?? "",
      money(g.savedAmount, g.currency),
      g.achievedAt ? "yes" : "no",
    ]),
  );
}

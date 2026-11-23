import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { ISODate } from "@/lib/dates";
import { fundingDocumentStale } from "@/lib/f1/timeline";
import { audit } from "../../auth/audit";
import { listAccounts, type AccountType } from "../accounts";
import { loadRateBook } from "../fx";
import { getRules } from "./rules";
import { amount, optionalDate, parseForm, requiredDate, shortText } from "./shared";

const f = schema.i20Funding;

export const SOURCE_KINDS = ["personal", "family", "loan", "scholarship"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** Accounts whose money can be spent right away. */
const LIQUID: ReadonlySet<AccountType> = new Set(["checking", "savings", "cash", "forex_card"]);

export type FundingView = {
  id: string;
  i20IssueDate: ISODate;
  estTotal: bigint;
  sourceKind: SourceKind;
  sourceAmount: bigint;
  documentDate: ISODate | null;
  note: string;
  /** The supporting document is old enough to need refreshing. */
  documentStale: boolean;
};

export type I20Page = {
  /** Issue date of the newest I-20, or null when nothing is entered yet. */
  currentIssueDate: ISODate | null;
  /** Estimated total expenses on the newest I-20 (US cents). */
  required: bigint;
  /** Sum of the sources listed on the newest I-20. */
  listed: bigint;
  current: FundingView[];
  older: FundingView[];
  /** Live balance of liquid accounts, converted to USD at today's rate. */
  liquidUsd: bigint;
  liquidAccounts: {
    id: string;
    name: string;
    currency: string;
    balance: bigint;
    usd: bigint | null;
  }[];
  staleMonths: number;
};

export async function loadI20Page(today: ISODate): Promise<I20Page> {
  const db = await getDb();
  const [rows, accounts, book, rules] = await Promise.all([
    db.select().from(f).orderBy(desc(f.i20IssueDate), asc(f.createdAt)),
    listAccounts(),
    loadRateBook(),
    getRules(),
  ]);
  const views = rows.map((row): FundingView => ({
    id: row.id,
    i20IssueDate: row.i20IssueDate,
    estTotal: row.estTotal,
    sourceKind: row.sourceKind,
    sourceAmount: row.sourceAmount,
    documentDate: row.documentDate,
    note: row.note,
    documentStale: row.documentDate
      ? fundingDocumentStale(row.documentDate, rules.timing, today)
      : false,
  }));
  const currentIssueDate = views[0]?.i20IssueDate ?? null;
  const current = views.filter((v) => v.i20IssueDate === currentIssueDate);
  const liquidAccounts = accounts
    .filter((a) => LIQUID.has(a.type))
    .map((a) => ({
      id: a.id,
      name: a.name,
      currency: a.currency,
      balance: a.balance,
      usd: book.convert(a.balance, a.currency, "USD", today),
    }));
  return {
    currentIssueDate,
    required: current[0]?.estTotal ?? 0n,
    listed: current.reduce((total, v) => total + v.sourceAmount, 0n),
    current,
    older: views.filter((v) => v.i20IssueDate !== currentIssueDate),
    liquidUsd: liquidAccounts.reduce((total, a) => total + (a.usd ?? 0n), 0n),
    liquidAccounts,
    staleMonths: rules.timing.fundingDocumentMonths,
  };
}

const form = z.object({
  i20IssueDate: requiredDate("Pick the I-20 issue date"),
  estTotal: z.string(),
  sourceKind: z.enum(SOURCE_KINDS),
  sourceAmount: z.string(),
  documentDate: optionalDate("Pick a valid document date"),
  note: shortText(200),
});
export type FundingForm = z.input<typeof form>;

export async function saveFunding(id: string | null, input: FundingForm): Promise<string> {
  const v = parseForm(form, input);
  const values = {
    i20IssueDate: v.i20IssueDate,
    estTotal: amount(v.estTotal, "USD", "The I-20's estimated expenses", { required: true }),
    sourceKind: v.sourceKind,
    sourceAmount: amount(v.sourceAmount, "USD", "The source amount", { required: true }),
    documentDate: v.documentDate || null,
    note: v.note,
  };
  const db = await getDb();
  return db.transaction(async (tx) => {
    let rowId = id;
    if (rowId) await tx.update(f).set(values).where(eq(f.id, rowId));
    else rowId = (await tx.insert(f).values(values).returning({ id: f.id }))[0].id;
    // One I-20 has one estimated total: keep every row of that I-20 in step.
    await tx
      .update(f)
      .set({ estTotal: values.estTotal })
      .where(eq(f.i20IssueDate, values.i20IssueDate));
    await audit(
      id ? "f1.i20.updated" : "f1.i20.created",
      { entity: "i20_funding", entityId: rowId },
      tx,
    );
    return rowId;
  });
}

export async function deleteFunding(id: string) {
  const db = await getDb();
  await db.delete(f).where(eq(f.id, id));
  await audit("f1.i20.deleted", { entity: "i20_funding", entityId: id });
}

import "server-only";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { ISODate } from "@/lib/dates";
import {
  nextDayOfMonth,
  utilisationBand,
  utilisationBps,
  type UtilisationBand,
} from "@/lib/f1/credit";
import { UserError } from "../../action";
import { audit } from "../../auth/audit";
import { listAccounts } from "../accounts";
import { parseForm, requiredDate, shortText } from "./shared";

const cs = schema.creditScore;

export type CreditScoreView = typeof cs.$inferSelect;
export type CardView = {
  id: string;
  name: string;
  currency: string;
  /** What is owed right now (positive). */
  owed: bigint;
  creditLimit: bigint | null;
  utilisationBps: number | null;
  band: UtilisationBand | null;
  nextStatement: ISODate | null;
  nextDue: ISODate | null;
};

/** Oldest first, so the list reads as a history. */
export async function listCreditScores(): Promise<CreditScoreView[]> {
  const db = await getDb();
  return db.select().from(cs).orderBy(asc(cs.date));
}

export async function listCards(today: ISODate): Promise<CardView[]> {
  const accounts = await listAccounts();
  return accounts
    .filter((a) => a.type === "credit_card")
    .map((a) => {
      // A card's balance is negative while money is owed on it.
      const owed = a.balance < 0n ? -a.balance : 0n;
      const bps = utilisationBps(owed, a.creditLimit);
      return {
        id: a.id,
        name: a.name,
        currency: a.currency,
        owed,
        creditLimit: a.creditLimit,
        utilisationBps: bps,
        band: bps === null ? null : utilisationBand(bps),
        nextStatement: a.statementDay ? nextDayOfMonth(today, a.statementDay) : null,
        nextDue: a.dueDay ? nextDayOfMonth(today, a.dueDay) : null,
      };
    });
}

const form = z.object({
  date: requiredDate(),
  score: z.string(),
  source: shortText(40),
});
export type CreditScoreForm = z.input<typeof form>;

export async function saveCreditScore(id: string | null, input: CreditScoreForm): Promise<string> {
  const f = parseForm(form, input);
  const score = /^\d{3}$/.test(f.score.trim()) ? Number(f.score.trim()) : NaN;
  if (!(score >= 300 && score <= 850)) throw new UserError("Enter a score between 300 and 850.");
  const values = { date: f.date, score, source: f.source };
  const db = await getDb();
  if (id) {
    await db.update(cs).set(values).where(eq(cs.id, id));
    await audit("f1.credit_score.updated", { entity: "credit_score", entityId: id });
    return id;
  }
  const [row] = await db.insert(cs).values(values).returning({ id: cs.id });
  await audit("f1.credit_score.created", { entity: "credit_score", entityId: row.id });
  return row.id;
}

export async function deleteCreditScore(id: string) {
  const db = await getDb();
  await db.delete(cs).where(eq(cs.id, id));
  await audit("f1.credit_score.deleted", { entity: "credit_score", entityId: id });
}

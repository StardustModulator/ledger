import "server-only";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { defaultTermLines, PAYMENT_METHODS } from "@/lib/f1/tuition";
import { UserError } from "../../action";
import { audit } from "../../auth/audit";
import { getRules } from "./rules";
import { amount, optionalDate, parseForm, shortText } from "./shared";

const b = schema.tuitionBill;

export type TuitionBillView = typeof b.$inferSelect;

export async function listTuitionBills(): Promise<TuitionBillView[]> {
  const db = await getDb();
  return db.select().from(b).orderBy(asc(b.dueDate), asc(b.createdAt));
}

const form = z.object({
  term: shortText(40).min(1, "Which term is this for? e.g. Fall 2026"),
  item: shortText(60).min(1, "What is the charge for?"),
  amount: z.string(),
  dueDate: optionalDate("Pick a valid due date"),
  paidAmount: z.string().default(""),
  paidDate: optionalDate("Pick a valid payment date"),
  method: z.enum(["", ...PAYMENT_METHODS]),
});
export type TuitionBillForm = z.input<typeof form>;

export async function saveTuitionBill(id: string | null, input: TuitionBillForm): Promise<string> {
  const f = parseForm(form, input);
  const paidAmount = amount(f.paidAmount, "USD", "The amount paid");
  const values = {
    term: f.term,
    item: f.item,
    amount: amount(f.amount, "USD", "The amount", { required: true }),
    dueDate: f.dueDate || null,
    paidAmount,
    paidDate: paidAmount > 0n ? f.paidDate || null : null,
    method: paidAmount > 0n && f.method !== "" ? f.method : null,
  };
  const db = await getDb();
  if (id) {
    await db.update(b).set(values).where(eq(b.id, id));
    await audit("f1.tuition.updated", { entity: "tuition_bill", entityId: id });
    return id;
  }
  const [row] = await db.insert(b).values(values).returning({ id: b.id });
  await audit("f1.tuition.created", { entity: "tuition_bill", entityId: row.id });
  return row.id;
}

export async function deleteTuitionBill(id: string) {
  const db = await getDb();
  await db.delete(b).where(eq(b.id, id));
  await audit("f1.tuition.deleted", { entity: "tuition_bill", entityId: id });
}

const termForm = z.object({
  term: shortText(40).min(1, "Name the term, e.g. Fall 2026"),
  dueDate: optionalDate("Pick a valid due date"),
  matriculation: z.boolean(),
  healthInsurance: z.boolean(),
});
export type TermDefaultsForm = z.input<typeof termForm>;

/** Creates a term's bill lines from the configurable defaults. Returns how many were added. */
export async function addTermFromDefaults(input: TermDefaultsForm): Promise<number> {
  const f = parseForm(termForm, input);
  const rules = await getRules();
  const lines = defaultTermLines(rules.tuition, f);
  if (lines.length === 0)
    throw new UserError("The tuition defaults are all zero. Set them in Rules first.");
  const db = await getDb();
  await db.insert(b).values(
    lines.map((l) => ({
      term: f.term,
      item: l.item,
      amount: l.amount,
      dueDate: f.dueDate || null,
    })),
  );
  await audit("f1.tuition.term_added", { entity: "tuition_bill", meta: { lines: lines.length } });
  return lines.length;
}

import "server-only";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { ISODate } from "@/lib/dates";
import { audit } from "../../auth/audit";
import { amount, parseForm, requiredDate, shortText } from "./shared";

const p = schema.paystub;

export type PaystubView = typeof p.$inferSelect;

export async function listPaystubs(range?: { from: ISODate; to: ISODate }): Promise<PaystubView[]> {
  const db = await getDb();
  return db
    .select()
    .from(p)
    .where(range ? and(gte(p.payDate, range.from), lte(p.payDate, range.to)) : undefined)
    .orderBy(desc(p.payDate));
}

const form = z.object({
  payDate: requiredDate("Pick the pay date"),
  employer: shortText(60).min(1, "Who paid you?"),
  gross: z.string(),
  federalWh: z.string().default(""),
  stateWh: z.string().default(""),
  localWh: z.string().default(""),
  ficaSs: z.string().default(""),
  ficaMedicare: z.string().default(""),
  net: z.string(),
});
export type PaystubForm = z.input<typeof form>;

export async function savePaystub(id: string | null, input: PaystubForm): Promise<string> {
  const f = parseForm(form, input);
  const values = {
    payDate: f.payDate,
    employer: f.employer,
    gross: amount(f.gross, "USD", "Gross pay", { required: true }),
    federalWh: amount(f.federalWh, "USD", "Federal tax"),
    stateWh: amount(f.stateWh, "USD", "State tax"),
    localWh: amount(f.localWh, "USD", "Local tax"),
    ficaSs: amount(f.ficaSs, "USD", "Social Security"),
    ficaMedicare: amount(f.ficaMedicare, "USD", "Medicare"),
    net: amount(f.net, "USD", "Net pay", { required: true }),
  };
  const db = await getDb();
  if (id) {
    await db.update(p).set(values).where(eq(p.id, id));
    await audit("f1.paystub.updated", { entity: "paystub", entityId: id });
    return id;
  }
  const [row] = await db.insert(p).values(values).returning({ id: p.id });
  await audit("f1.paystub.created", { entity: "paystub", entityId: row.id });
  return row.id;
}

export async function deletePaystub(id: string) {
  const db = await getDb();
  await db.delete(p).where(eq(p.id, id));
  await audit("f1.paystub.deleted", { entity: "paystub", entityId: id });
}

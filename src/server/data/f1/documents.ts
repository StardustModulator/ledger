import "server-only";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import type { ISODate } from "@/lib/dates";
import { UserError } from "../../action";
import { audit } from "../../auth/audit";
import { decryptNullable, encryptNullable } from "../../crypto";
import { last4, optionalDate, parseForm } from "./shared";

const d = schema.immigrationDoc;
const pr = schema.f1Profile;

export const DOC_KINDS = [
  "passport",
  "visa",
  "i20",
  "travel_signature",
  "ead",
  "ssn_card",
  "other",
] as const;
export type DocKind = (typeof DOC_KINDS)[number];

export type DocView = {
  id: string;
  kind: DocKind;
  numberLast4: string | null;
  issueDate: ISODate | null;
  expiryDate: ISODate | null;
  remindDaysBefore: number;
};

/** Sorted by expiry, soonest first; documents that never expire come last. */
export async function listDocs(): Promise<DocView[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(d)
    .orderBy(sql`${d.expiryDate} asc nulls last`, d.kind);
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    numberLast4: decryptNullable(row.numberLast4Enc),
    issueDate: row.issueDate,
    expiryDate: row.expiryDate,
    remindDaysBefore: row.remindDaysBefore,
  }));
}

const form = z
  .object({
    kind: z.enum(DOC_KINDS),
    numberLast4: last4,
    issueDate: optionalDate("Pick a valid issue date"),
    expiryDate: optionalDate("Pick a valid expiry date"),
    remindDaysBefore: z.string().default("90"),
  })
  .refine(
    (v) => !v.issueDate || !v.expiryDate || v.issueDate <= v.expiryDate,
    "The expiry date must not be before the issue date",
  );
export type DocForm = z.input<typeof form>;

export async function saveDoc(id: string | null, input: DocForm): Promise<string> {
  const f = parseForm(form, input);
  const remind = f.remindDaysBefore.trim() === "" ? "90" : f.remindDaysBefore.trim();
  if (!/^\d{1,3}$/.test(remind)) throw new UserError("Remind me between 0 and 999 days before.");
  if (!f.issueDate && !f.expiryDate) throw new UserError("Enter an issue date or an expiry date.");
  const values = {
    kind: f.kind,
    numberLast4Enc: encryptNullable(f.numberLast4 ? f.numberLast4.toUpperCase() : null),
    issueDate: f.issueDate || null,
    expiryDate: f.expiryDate || null,
    remindDaysBefore: Number(remind),
  };
  const db = await getDb();
  if (id) {
    await db.update(d).set(values).where(eq(d.id, id));
    await audit("f1.document.updated", { entity: "immigration_doc", entityId: id });
    return id;
  }
  const [row] = await db.insert(d).values(values).returning({ id: d.id });
  await audit("f1.document.created", { entity: "immigration_doc", entityId: row.id });
  return row.id;
}

export async function deleteDoc(id: string) {
  const db = await getDb();
  await db.delete(d).where(eq(d.id, id));
  await audit("f1.document.deleted", { entity: "immigration_doc", entityId: id });
}

export type F1Profile = {
  programStart: ISODate | null;
  programEnd: ISODate | null;
  firstUsEntry: ISODate | null;
};

export async function getF1Profile(): Promise<F1Profile> {
  const db = await getDb();
  const [row] = await db.select().from(pr).where(eq(pr.id, "me")).limit(1);
  return {
    programStart: row?.programStart ?? null,
    programEnd: row?.programEnd ?? null,
    firstUsEntry: row?.firstUsEntry ?? null,
  };
}

const profileForm = z
  .object({
    programStart: optionalDate("Pick a valid programme start date"),
    programEnd: optionalDate("Pick a valid programme end date"),
    firstUsEntry: optionalDate("Pick a valid entry date"),
  })
  .refine(
    (v) => !v.programStart || !v.programEnd || v.programStart <= v.programEnd,
    "The programme end must not be before its start",
  );
export type F1ProfileForm = z.input<typeof profileForm>;

export async function saveF1Profile(input: F1ProfileForm) {
  const f = parseForm(profileForm, input);
  const values = {
    programStart: f.programStart || null,
    programEnd: f.programEnd || null,
    firstUsEntry: f.firstUsEntry || null,
  };
  const db = await getDb();
  await db
    .insert(pr)
    .values({ id: "me", ...values })
    .onConflictDoUpdate({ target: pr.id, set: values });
  await audit("f1.profile.updated", { entity: "f1_profile", entityId: "me" });
}

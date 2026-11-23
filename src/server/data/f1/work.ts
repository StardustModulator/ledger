import "server-only";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { formatDate, startOfWeek, type ISODate } from "@/lib/dates";
import type { Rules } from "@/lib/f1/rules";
import {
  hoursToNumeric,
  offCampusAuthorized,
  parseHours,
  summariseWeek,
  summariseWeeks,
  type WeekSummary,
} from "@/lib/f1/work";
import { UserError } from "../../action";
import { audit } from "../../auth/audit";
import { getRules } from "./rules";
import { optionalDate, parseForm, requiredDate, shortText } from "./shared";

const ws = schema.workShift;
const at = schema.academicTerm;
const wa = schema.workAuthorization;

export type ShiftView = {
  id: string;
  date: ISODate;
  employer: string;
  /** Hundredths of an hour. */
  hours: number;
  isOnCampus: boolean;
};
export type TermView = typeof at.$inferSelect;
export type AuthorizationView = typeof wa.$inferSelect;

/** numeric(4,2) comes back as "7.50". */
const hundredths = (numeric: string) => Math.round(Number(numeric) * 100);

export async function listShifts(): Promise<ShiftView[]> {
  const db = await getDb();
  const rows = await db.select().from(ws).orderBy(desc(ws.date), desc(ws.createdAt));
  return rows.map((s) => ({
    id: s.id,
    date: s.date,
    employer: s.employer,
    hours: hundredths(s.hours),
    isOnCampus: s.isOnCampus,
  }));
}

export async function listTerms(): Promise<TermView[]> {
  const db = await getDb();
  return db.select().from(at).orderBy(asc(at.start));
}

export async function listAuthorizations(): Promise<AuthorizationView[]> {
  const db = await getDb();
  return db.select().from(wa).orderBy(desc(wa.start));
}

export type WorkPage = {
  shifts: ShiftView[];
  terms: TermView[];
  authorizations: AuthorizationView[];
  thisWeek: WeekSummary;
  weeks: WeekSummary[];
  limits: Rules["workHours"];
  employers: string[];
};

export async function loadWorkPage(today: ISODate): Promise<WorkPage> {
  const [shifts, terms, authorizations, rules] = await Promise.all([
    listShifts(),
    listTerms(),
    listAuthorizations(),
    getRules(),
  ]);
  return {
    shifts,
    terms,
    authorizations,
    thisWeek: summariseWeek(startOfWeek(today), shifts, terms, rules.workHours),
    weeks: summariseWeeks(shifts, terms, rules.workHours),
    limits: rules.workHours,
    employers: [...new Set(shifts.map((s) => s.employer))],
  };
}

const shiftForm = z.object({
  date: requiredDate(),
  employer: shortText(60).min(1, "Who was the shift for?"),
  hours: z.string(),
  isOnCampus: z.boolean(),
});
export type ShiftForm = z.input<typeof shiftForm>;

export async function saveShift(id: string | null, input: ShiftForm): Promise<string> {
  const f = parseForm(shiftForm, input);
  const hours = parseHours(f.hours);
  if (hours === null) throw new UserError("Enter the hours worked, e.g. 4 or 3.5 (up to 24).");
  if (!f.isOnCampus && !offCampusAuthorized(f.date, await listAuthorizations())) {
    throw new UserError(
      `Off-campus work needs a CPT or OPT authorisation that covers ${formatDate(f.date)}. Add the authorisation first.`,
    );
  }
  const values = {
    date: f.date,
    employer: f.employer,
    hours: hoursToNumeric(hours),
    isOnCampus: f.isOnCampus,
  };
  const db = await getDb();
  if (id) {
    await db.update(ws).set(values).where(eq(ws.id, id));
    await audit("f1.shift.updated", { entity: "work_shift", entityId: id });
    return id;
  }
  const [row] = await db.insert(ws).values(values).returning({ id: ws.id });
  await audit("f1.shift.created", { entity: "work_shift", entityId: row.id });
  return row.id;
}

export async function deleteShift(id: string) {
  const db = await getDb();
  await db.delete(ws).where(eq(ws.id, id));
  await audit("f1.shift.deleted", { entity: "work_shift", entityId: id });
}

const termForm = z
  .object({
    name: shortText(60).min(1, "Give the period a name, e.g. Fall 2026"),
    start: requiredDate("Pick a start date"),
    end: requiredDate("Pick an end date"),
    kind: z.enum(["in_session", "break"]),
  })
  .refine((v) => v.start <= v.end, "The end date must not be before the start date");
export type TermForm = z.input<typeof termForm>;

export async function saveTerm(id: string | null, input: TermForm): Promise<string> {
  const values = parseForm(termForm, input);
  const db = await getDb();
  if (id) {
    await db.update(at).set(values).where(eq(at.id, id));
    await audit("f1.term.updated", { entity: "academic_term", entityId: id });
    return id;
  }
  const [row] = await db.insert(at).values(values).returning({ id: at.id });
  await audit("f1.term.created", { entity: "academic_term", entityId: row.id });
  return row.id;
}

export async function deleteTerm(id: string) {
  const db = await getDb();
  await db.delete(at).where(eq(at.id, id));
  await audit("f1.term.deleted", { entity: "academic_term", entityId: id });
}

const authorizationForm = z
  .object({
    type: z.enum(["on_campus", "CPT", "OPT", "STEM_OPT"]),
    employer: shortText(60),
    start: requiredDate("Pick a start date"),
    end: optionalDate("Pick a valid end date"),
    notes: shortText(300),
  })
  .refine(
    (v) => v.end === "" || v.start <= v.end,
    "The end date must not be before the start date",
  );
export type AuthorizationForm = z.input<typeof authorizationForm>;

export async function saveAuthorization(
  id: string | null,
  input: AuthorizationForm,
): Promise<string> {
  const f = parseForm(authorizationForm, input);
  const values = { ...f, end: f.end || null };
  const db = await getDb();
  if (id) {
    await db.update(wa).set(values).where(eq(wa.id, id));
    await audit("f1.authorization.updated", { entity: "work_authorization", entityId: id });
    return id;
  }
  const [row] = await db.insert(wa).values(values).returning({ id: wa.id });
  await audit("f1.authorization.created", { entity: "work_authorization", entityId: row.id });
  return row.id;
}

export async function deleteAuthorization(id: string) {
  const db = await getDb();
  await db.delete(wa).where(eq(wa.id, id));
  await audit("f1.authorization.deleted", { entity: "work_authorization", entityId: id });
}

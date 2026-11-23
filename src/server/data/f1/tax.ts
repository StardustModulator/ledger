import "server-only";
import { desc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { indianFY, type ISODate } from "@/lib/dates";
import { sumStubs } from "@/lib/f1/paystub";
import { daysInUs, exemptCounter, type Stay } from "@/lib/f1/presence";
import {
  filingDeadline,
  INCOME_TAGS,
  isChecklistId,
  isIncomeTag,
  TAX_CHECKLIST,
  TAX_CSV_HEADERS,
  taxCsvRows,
  type ChecklistId,
  type IncomeTag,
  type TaxPack,
} from "@/lib/f1/tax";
import { toCsv } from "@/lib/csv";
import { UserError } from "../../action";
import { audit } from "../../auth/audit";
import { factIn, loadFacts } from "../facts";
import { loadRateBook } from "../fx";
import { getF1Profile } from "./documents";
import { listPaystubs } from "./paystubs";
import { getRules } from "./rules";
import { optionalDate, parseForm, requiredDate } from "./shared";

const td = schema.travelDay;
const tc = schema.taxChecklist;

export type StayView = { id: string; dateIn: ISODate; dateOut: ISODate | null };

export async function listStays(): Promise<StayView[]> {
  const db = await getDb();
  return db.select().from(td).orderBy(desc(td.dateIn));
}

const stayForm = z
  .object({
    dateIn: requiredDate("Pick the day you arrived"),
    dateOut: optionalDate("Pick a valid departure date"),
  })
  .refine((v) => v.dateOut === "" || v.dateIn <= v.dateOut, "You can't leave before you arrive");
export type StayForm = z.input<typeof stayForm>;

export async function saveStay(id: string | null, input: StayForm): Promise<string> {
  const f = parseForm(stayForm, input);
  const values = { dateIn: f.dateIn, dateOut: f.dateOut || null };
  const db = await getDb();
  if (id) {
    await db.update(td).set(values).where(eq(td.id, id));
    await audit("f1.stay.updated", { entity: "travel_day", entityId: id });
    return id;
  }
  const [row] = await db.insert(td).values(values).returning({ id: td.id });
  await audit("f1.stay.created", { entity: "travel_day", entityId: row.id });
  return row.id;
}

export async function deleteStay(id: string) {
  const db = await getDb();
  await db.delete(td).where(eq(td.id, id));
  await audit("f1.stay.deleted", { entity: "travel_day", entityId: id });
}

export async function getChecked(year: number): Promise<ChecklistId[]> {
  const db = await getDb();
  const [row] = await db.select().from(tc).where(eq(tc.year, year)).limit(1);
  return (row?.checked ?? []).filter(isChecklistId);
}

export const isTaxYear = (year: number) => Number.isInteger(year) && year >= 2000 && year <= 2100;

export async function setChecklistItem(year: number, item: string, done: boolean) {
  if (!isTaxYear(year)) throw new UserError("Pick a valid tax year.");
  if (!isChecklistId(item)) throw new UserError("Unknown checklist item.");
  const current = new Set(await getChecked(year));
  if (done) current.add(item);
  else current.delete(item);
  const checked = TAX_CHECKLIST.map((i) => i.id).filter((i) => current.has(i));
  const db = await getDb();
  await db
    .insert(tc)
    .values({ year, checked })
    .onConflictDoUpdate({ target: tc.year, set: { checked } });
  await audit("f1.tax_checklist.updated", { entity: "tax_checklist", entityId: String(year) });
}

/**
 * The stays used for presence counting: the travel log, or — while the log is still empty — one
 * open-ended stay from the first US entry date on the F-1 profile.
 */
export async function presenceStays(): Promise<Stay[]> {
  const [stays, profile] = await Promise.all([listStays(), getF1Profile()]);
  if (stays.length > 0) return stays;
  return profile.firstUsEntry ? [{ dateIn: profile.firstUsEntry, dateOut: null }] : [];
}

/** Everything the tax-season page, its print view and the CSV export show for one calendar year. */
export async function loadTaxPack(year: number, today: ISODate): Promise<TaxPack> {
  if (!isTaxYear(year)) throw new UserError("Pick a valid tax year.");
  const db = await getDb();
  // One window covers the calendar year and both Indian financial years that overlap it.
  const [facts, tagged, book, stubs, stays, checked, rules] = await Promise.all([
    loadFacts(`${year - 1}-04-01`, `${year + 1}-03-31`),
    db
      .select({ id: schema.category.id, taxTag: schema.category.taxTag })
      .from(schema.category)
      .where(isNotNull(schema.category.taxTag)),
    loadRateBook(),
    listPaystubs({ from: `${year}-01-01`, to: `${year}-12-31` }),
    presenceStays(),
    getChecked(year),
    getRules(),
  ]);
  const tagOf = new Map(tagged.map((c) => [c.id, c.taxTag]));
  const usdByTag = new Map<IncomeTag, bigint>();
  const inrInterestByFy = new Map<string, bigint>([
    [indianFY(`${year}-01-01`), 0n],
    [indianFY(`${year}-12-31`), 0n],
  ]);
  let missingRates = 0;
  for (const fact of facts) {
    const tag = fact.categoryId ? (tagOf.get(fact.categoryId) ?? null) : null;
    if (!isIncomeTag(tag)) continue;
    if (tag === "in_interest") {
      const inr = factIn(fact, "INR", book);
      const fy = indianFY(fact.date);
      if (inr !== null && inrInterestByFy.has(fy)) {
        inrInterestByFy.set(fy, inrInterestByFy.get(fy)! + inr);
      }
    }
    if (Number(fact.date.slice(0, 4)) !== year) continue;
    const usd = factIn(fact, "USD", book);
    if (usd === null) missingRates++;
    else usdByTag.set(tag, (usdByTag.get(tag) ?? 0n) + usd);
  }
  const withholding = sumStubs(stubs);
  const hadWages = (usdByTag.get("us_wages") ?? 0n) > 0n || withholding.gross > 0n;
  return {
    year,
    income: INCOME_TAGS.map((tag) => ({ tag, usd: usdByTag.get(tag) ?? 0n })),
    missingRates,
    withholding,
    hadWages,
    deadline: filingDeadline(year, hadWages),
    daysInUs: daysInUs(stays, year, today),
    checked,
    standardDeduction: rules.standardDeduction,
    exempt: exemptCounter(stays, today, rules.timing.exemptCalendarYears),
    indianInterest: [...inrInterestByFy].map(([indianFy, inr]) => ({ indianFy, inr })),
  };
}

export async function taxPackCsv(year: number, today: ISODate): Promise<string> {
  return toCsv(TAX_CSV_HEADERS, taxCsvRows(await loadTaxPack(year, today)));
}

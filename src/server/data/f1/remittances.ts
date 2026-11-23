import "server-only";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { indianFY, type ISODate } from "@/lib/dates";
import type { Rules } from "@/lib/f1/rules";
import {
  estimateTcs,
  FUND_SOURCES,
  PURPOSES,
  remittanceCost,
  remitterKey,
  summariseRemitters,
  type FundSource,
  type Purpose,
  type RemittanceCost,
  type RemitterSummary,
} from "@/lib/f1/tcs";
import { effectiveRate, parseRate, rateToString } from "@/lib/money";
import { UserError } from "../../action";
import { audit } from "../../auth/audit";
import { decryptNullable, encryptNullable } from "../../crypto";
import { loadRateBook } from "../fx";
import { getRules } from "./rules";
import { amount, last4, parseForm, requiredDate, shortText } from "./shared";

const r = schema.remittance;

export type RemittanceView = {
  id: string;
  date: ISODate;
  remitterName: string;
  panLast4: string | null;
  purpose: Purpose;
  sourceOfFunds: FundSource;
  inrAmount: bigint;
  usdAmount: bigint;
  provider: string;
  feesInr: bigint;
  gstInr: bigint;
  tcsInr: bigint;
  /** INR per 1 USD. */
  midMarketRate: string | null;
  /** USD per 1 INR, all-in. */
  effectiveRate: string;
  indianFy: string;
  cost: RemittanceCost | null;
  /** What the rules predict for this transfer, given everything the remitter sent before it. */
  estimatedTcsInr: bigint;
};

export async function listRemittances(rules?: Rules): Promise<RemittanceView[]> {
  const db = await getDb();
  const [rows, activeRules] = await Promise.all([
    db.select().from(r).orderBy(asc(r.date), asc(r.createdAt)),
    rules ?? getRules(),
  ]);
  const running = new Map<string, bigint>();
  const views = rows.map((row): RemittanceView => {
    const key = `${row.indianFy}|${remitterKey(row.remitterName)}`;
    const prior = running.get(key) ?? 0n;
    running.set(key, prior + row.inrAmount);
    return {
      id: row.id,
      date: row.date,
      remitterName: row.remitterName,
      panLast4: decryptNullable(row.remitterPanLast4Enc),
      purpose: row.purpose,
      sourceOfFunds: row.sourceOfFunds,
      inrAmount: row.inrAmount,
      usdAmount: row.usdAmount,
      provider: row.provider,
      feesInr: row.feesInr,
      gstInr: row.gstInr,
      tcsInr: row.tcsInr,
      midMarketRate: row.midMarketRate,
      effectiveRate: row.effectiveRate,
      indianFy: row.indianFy,
      cost: remittanceCost(row),
      estimatedTcsInr: estimateTcs({
        purpose: row.purpose,
        source: row.sourceOfFunds,
        amountInr: row.inrAmount,
        priorInrThisFy: prior,
        rules: activeRules,
      }),
    };
  });
  return views.reverse();
}

export type RemittancePage = {
  remittances: RemittanceView[];
  summaries: RemitterSummary[];
  currentFy: string;
  rules: Pick<Rules, "tcsThreshold" | "tcsRates" | "lrsCeiling">;
  /** Today's mid-market INR per USD, when a rate is stored. */
  midMarketToday: string | null;
};

export async function loadRemittancePage(today: ISODate): Promise<RemittancePage> {
  const rules = await getRules();
  const [remittances, book] = await Promise.all([listRemittances(rules), loadRateBook()]);
  return {
    remittances,
    summaries: summariseRemitters(remittances, rules),
    currentFy: indianFY(today),
    rules: {
      tcsThreshold: rules.tcsThreshold,
      tcsRates: rules.tcsRates,
      lrsCeiling: rules.lrsCeiling,
    },
    midMarketToday: book.rate("USD", "INR", today),
  };
}

const form = z.object({
  date: requiredDate(),
  remitterName: shortText(60).min(1, "Who sent the money?"),
  panLast4: last4,
  purpose: z.enum(PURPOSES),
  sourceOfFunds: z.enum(FUND_SOURCES),
  inrAmount: z.string(),
  usdAmount: z.string(),
  provider: shortText(60),
  feesInr: z.string().default(""),
  gstInr: z.string().default(""),
  tcsInr: z.string().default(""),
  /** INR per 1 USD. Blank = use the stored daily rate for the date, if there is one. */
  midMarketRate: z.string().default(""),
});
export type RemittanceForm = z.input<typeof form>;

export async function saveRemittance(id: string | null, input: RemittanceForm): Promise<string> {
  const f = parseForm(form, input);
  const inrAmount = amount(f.inrAmount, "INR", "The INR amount", { required: true });
  const usdAmount = amount(f.usdAmount, "USD", "The USD amount", { required: true });
  let midMarketRate: string | null;
  if (f.midMarketRate.trim()) {
    try {
      const scaled = parseRate(f.midMarketRate.trim());
      if (scaled <= 0n) throw new RangeError();
      midMarketRate = rateToString(scaled);
    } catch {
      throw new UserError(
        "The mid-market rate doesn't look right. Enter rupees per dollar, e.g. 85.40.",
      );
    }
  } else {
    midMarketRate = (await loadRateBook()).rate("USD", "INR", f.date);
  }
  const values = {
    date: f.date,
    remitterName: f.remitterName.replace(/\s+/g, " "),
    remitterPanLast4Enc: encryptNullable(f.panLast4 ? f.panLast4.toUpperCase() : null),
    purpose: f.purpose,
    sourceOfFunds: f.sourceOfFunds,
    inrAmount,
    usdAmount,
    provider: f.provider,
    feesInr: amount(f.feesInr, "INR", "Fees"),
    gstInr: amount(f.gstInr, "INR", "GST"),
    tcsInr: amount(f.tcsInr, "INR", "TCS"),
    midMarketRate,
    effectiveRate: effectiveRate(inrAmount, "INR", usdAmount, "USD"),
    indianFy: indianFY(f.date),
  };
  const db = await getDb();
  if (id) {
    await db.update(r).set(values).where(eq(r.id, id));
    await audit("f1.remittance.updated", { entity: "remittance", entityId: id });
    return id;
  }
  const [row] = await db.insert(r).values(values).returning({ id: r.id });
  await audit("f1.remittance.created", { entity: "remittance", entityId: row.id });
  return row.id;
}

export async function deleteRemittance(id: string) {
  const db = await getDb();
  await db.delete(r).where(eq(r.id, id));
  await audit("f1.remittance.deleted", { entity: "remittance", entityId: id });
}

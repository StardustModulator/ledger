import "server-only";
import { desc, eq, min, sql } from "drizzle-orm";
import { cache } from "react";
import { getDb, schema } from "@/db";
import { addDays, isISODate, todayIn, type ISODate } from "@/lib/dates";
import { RateBook } from "@/lib/fx";
import { parseRate, rateToString } from "@/lib/money";
import { UserError } from "../action";

const PIVOT = "USD";
/** Free, key-less ECB reference rates. Only currency codes and dates are ever sent. */
const FRANKFURTER = "https://api.frankfurter.dev/v1";

/** Every stored rate, as a lookup book. Cached per request. */
export const loadRateBook = cache(async (): Promise<RateBook> => {
  const db = await getDb();
  const rows = await db
    .select({
      date: schema.fxRate.date,
      base: schema.fxRate.base,
      quote: schema.fxRate.quote,
      rate: schema.fxRate.rate,
    })
    .from(schema.fxRate);
  return new RateBook(rows);
});

async function currenciesInUse(): Promise<string[]> {
  const db = await getDb();
  const [accounts, users] = await Promise.all([
    db.selectDistinct({ c: schema.account.currency }).from(schema.account),
    db.select({ c: schema.user.baseCurrency }).from(schema.user),
  ]);
  // INR and USD are always tracked: they are the two currencies this ledger is about.
  return [...new Set(["INR", ...accounts.map((r) => r.c), ...users.map((r) => r.c)])].filter(
    (c) => c !== PIVOT,
  );
}

export type FrankfurterRange = { rates?: Record<string, Record<string, number>> };

/** Turns a Frankfurter range response into rows (pure; unit-tested). */
export function rowsFromFrankfurter(body: FrankfurterRange) {
  const rows: (typeof schema.fxRate.$inferInsert)[] = [];
  for (const [date, quotes] of Object.entries(body.rates ?? {})) {
    if (!isISODate(date)) continue;
    for (const [quote, value] of Object.entries(quotes)) {
      if (!/^[A-Z]{3}$/.test(quote) || typeof value !== "number" || !(value > 0)) continue;
      rows.push({
        date,
        base: PIVOT,
        quote,
        rate: rateToString(parseRate(value)),
        source: "frankfurter",
      });
    }
  }
  return rows;
}

/**
 * Fetches any missing daily rates up to today (idempotent). Starts from the earliest
 * transaction (at most 3 years back) the first time, then only fills the gap.
 */
export async function syncRates(fetcher: typeof fetch = fetch): Promise<{ added: number }> {
  // Browser tests run without network access to third parties.
  if (process.env.FX_SYNC === "off") return { added: 0 };
  const db = await getDb();
  const quotes = await currenciesInUse();
  const today = todayIn("UTC");
  const stored = await db
    .select({ quote: schema.fxRate.quote, latest: sql<string>`max(${schema.fxRate.date})` })
    .from(schema.fxRate)
    .where(eq(schema.fxRate.source, "frankfurter"))
    .groupBy(schema.fxRate.quote);
  const latestByQuote = new Map(stored.map((r) => [r.quote, r.latest]));
  const [{ earliest }] = await db
    .select({ earliest: min(schema.transaction.date) })
    .from(schema.transaction);
  const floor = addDays(today, -3 * 366);
  const firstNeeded = addDays(
    earliest && earliest > floor ? earliest : earliest ? floor : today,
    -7,
  );

  // Group currencies that need the same start date into one request.
  const byStart = new Map<ISODate, string[]>();
  for (const quote of quotes) {
    const latest = latestByQuote.get(quote);
    if (latest && latest >= today) continue;
    const start = latest ? addDays(latest, 1) : firstNeeded;
    byStart.set(start, [...(byStart.get(start) ?? []), quote]);
  }

  let added = 0;
  for (const [start, symbols] of byStart) {
    const url = `${FRANKFURTER}/${start}..${today}?base=${PIVOT}&symbols=${symbols.join(",")}`;
    const res = await fetcher(url, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
    if (res.status === 404) continue; // No business day in the range yet (e.g. a weekend).
    if (!res.ok) throw new Error(`Exchange-rate service answered ${res.status}`);
    const rows = rowsFromFrankfurter((await res.json()) as FrankfurterRange);
    if (rows.length === 0) continue;
    const inserted = await db
      .insert(schema.fxRate)
      .values(rows)
      .onConflictDoNothing()
      .returning({ date: schema.fxRate.date });
    added += inserted.length;
  }
  return { added };
}

/** Enter (or correct) a rate by hand: 1 `base` = `rate` `quote` on a date. */
export async function setManualRate(date: string, base: string, quote: string, rate: string) {
  if (!isISODate(date)) throw new UserError("Pick a valid date.");
  if (!/^[A-Z]{3}$/.test(base) || !/^[A-Z]{3}$/.test(quote) || base === quote) {
    throw new UserError("Choose two different currencies.");
  }
  let scaled: bigint;
  try {
    scaled = parseRate(rate.trim());
  } catch {
    throw new UserError("That rate doesn't look right.");
  }
  if (scaled <= 0n) throw new UserError("The rate must be greater than zero.");
  const db = await getDb();
  await db
    .insert(schema.fxRate)
    .values({ date, base, quote, rate: rateToString(scaled), source: "manual" })
    .onConflictDoUpdate({
      target: [schema.fxRate.date, schema.fxRate.base, schema.fxRate.quote],
      set: { rate: rateToString(scaled), source: "manual" },
    });
}

export async function latestRates(limit = 30) {
  const db = await getDb();
  return db
    .select()
    .from(schema.fxRate)
    .orderBy(desc(schema.fxRate.date), schema.fxRate.quote)
    .limit(limit);
}

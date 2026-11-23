import type { ISODate } from "../dates";
import { convert, divRoundHalfEven } from "../money";
import type { Rules } from "./rules";

export const PURPOSES = ["education", "maintenance", "medical", "other"] as const;
export type Purpose = (typeof PURPOSES)[number];
export const FUND_SOURCES = ["loan", "self"] as const;
export type FundSource = (typeof FUND_SOURCES)[number];

export const PURPOSE_LABELS: Record<Purpose, string> = {
  education: "Education",
  maintenance: "Maintenance / living costs",
  medical: "Medical treatment",
  other: "Other",
};
export const SOURCE_LABELS: Record<FundSource, string> = {
  loan: "Education loan (specified financial institution)",
  self: "Own or family funds",
};

type TcsRules = Pick<Rules, "tcsThreshold" | "tcsRates">;
const max0 = (n: bigint) => (n > 0n ? n : 0n);
const min = (a: bigint, b: bigint) => (a < b ? a : b);

/** TCS rate, in basis points, on the part of a remittance above the threshold. */
export function tcsRateBps(purpose: Purpose, source: FundSource, rules: TcsRules): number {
  if (purpose === "education") {
    return source === "loan" ? rules.tcsRates.educationLoanBps : rules.tcsRates.educationSelfBps;
  }
  if (purpose === "medical") return rules.tcsRates.medicalBps;
  // "Maintenance of a relative abroad" is not education or medical, so it takes the general rate.
  return rules.tcsRates.otherBps;
}

/** The part of a remittance (paise) that lies above the cumulative threshold. */
export function amountAboveThreshold(
  amountInr: bigint,
  priorInrThisFy: bigint,
  thresholdInr: bigint,
): bigint {
  return max0(priorInrThisFy + amountInr - thresholdInr) - max0(priorInrThisFy - thresholdInr);
}

/**
 * Estimated TCS (paise) a bank would collect on one remittance.
 *
 * The threshold is CUMULATIVE for the remitter's PAN in the Indian financial year, across every
 * purpose and every bank: `priorInrThisFy` is everything that remitter already sent this year.
 * Only the part of this remittance above what is left of the threshold is taxed.
 *
 * Assumption (verify with the bank / a CA): a loan-funded education remittance collects no TCS
 * itself, but it still counts towards the cumulative threshold for the remitter's later,
 * differently-funded remittances.
 */
export function estimateTcs(input: {
  purpose: Purpose;
  source: FundSource;
  amountInr: bigint;
  priorInrThisFy: bigint;
  rules: TcsRules;
}): bigint {
  const taxable = amountAboveThreshold(
    max0(input.amountInr),
    max0(input.priorInrThisFy),
    BigInt(input.rules.tcsThreshold.inrPaise),
  );
  const bps = tcsRateBps(input.purpose, input.source, input.rules);
  return divRoundHalfEven(taxable * BigInt(bps), 10_000n);
}

export type RemittanceLike = {
  date: ISODate;
  remitterName: string;
  purpose: Purpose;
  sourceOfFunds: FundSource;
  inrAmount: bigint;
  usdAmount: bigint;
  feesInr: bigint;
  gstInr: bigint;
  tcsInr: bigint;
  indianFy: string;
};

/** Remittances are grouped by the remitter's name, ignoring case and extra spaces. */
export const remitterKey = (name: string): string => name.trim().replace(/\s+/g, " ").toLowerCase();

export type RemitterSummary = {
  remitterName: string;
  indianFy: string;
  count: number;
  totalInr: bigint;
  /** USD actually received — this is what is measured against the LRS ceiling. */
  totalUsd: bigint;
  lrsCeilingUsd: bigint;
  lrsRemainingUsd: bigint;
  lrsOver: boolean;
  thresholdInr: bigint;
  thresholdUsedInr: bigint;
  thresholdRemainingInr: bigint;
  /** What the banks actually collected. */
  tcsCollectedInr: bigint;
  /** What the rules predict, walking the year's remittances in date order. */
  tcsEstimatedInr: bigint;
  /** TCS is a tax credit: the remitter claims all of it back when filing their ITR. */
  tcsToClaimInr: bigint;
};

/** One summary per remitter per Indian financial year, newest year first. */
export function summariseRemitters(
  remittances: RemittanceLike[],
  rules: Pick<Rules, "tcsThreshold" | "tcsRates" | "lrsCeiling">,
): RemitterSummary[] {
  const threshold = BigInt(rules.tcsThreshold.inrPaise);
  const ceiling = BigInt(rules.lrsCeiling.usdCents);
  const groups = new Map<string, RemittanceLike[]>();
  for (const r of remittances) {
    const key = `${r.indianFy}|${remitterKey(r.remitterName)}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const out: RemitterSummary[] = [];
  for (const list of groups.values()) {
    const ordered = [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    let totalInr = 0n;
    let totalUsd = 0n;
    let collected = 0n;
    let estimated = 0n;
    for (const r of ordered) {
      estimated += estimateTcs({
        purpose: r.purpose,
        source: r.sourceOfFunds,
        amountInr: r.inrAmount,
        priorInrThisFy: totalInr,
        rules,
      });
      totalInr += r.inrAmount;
      totalUsd += r.usdAmount;
      collected += r.tcsInr;
    }
    out.push({
      remitterName: ordered[ordered.length - 1].remitterName.trim(),
      indianFy: ordered[0].indianFy,
      count: ordered.length,
      totalInr,
      totalUsd,
      lrsCeilingUsd: ceiling,
      lrsRemainingUsd: max0(ceiling - totalUsd),
      lrsOver: totalUsd > ceiling,
      thresholdInr: threshold,
      thresholdUsedInr: min(totalInr, threshold),
      thresholdRemainingInr: max0(threshold - totalInr),
      tcsCollectedInr: collected,
      tcsEstimatedInr: estimated,
      tcsToClaimInr: collected,
    });
  }
  return out.sort((a, b) =>
    a.indianFy !== b.indianFy
      ? a.indianFy < b.indianFy
        ? 1
        : -1
      : a.remitterName.localeCompare(b.remitterName),
  );
}

/** INR already sent by one remitter in one financial year (optionally leaving one row out). */
export function priorInr(
  remittances: (Pick<RemittanceLike, "remitterName" | "indianFy" | "inrAmount"> & {
    id?: string;
  })[],
  remitterName: string,
  indianFy: string,
  excludeId?: string,
): bigint {
  const key = remitterKey(remitterName);
  let total = 0n;
  for (const r of remittances) {
    if (r.indianFy !== indianFy || remitterKey(r.remitterName) !== key) continue;
    if (excludeId && r.id === excludeId) continue;
    total += r.inrAmount;
  }
  return total;
}

export type RemittanceCost = {
  /** What the USD received was worth at the mid-market rate, in paise. */
  midMarketInr: bigint;
  /** Everything paid beyond that: rate margin + fees + GST. TCS is excluded — it is recoverable. */
  costInr: bigint;
  /** Cost as basis points of the mid-market value (153 = 1.53%). */
  costBps: bigint;
};

/**
 * Total cost of a remittance against the mid-market rate:
 *   (INR debited + fees + GST − USD received × mid-market) ÷ (USD received × mid-market)
 * `midMarketRate` is INR per 1 USD. Returns null when the rate or the USD amount is missing.
 */
export function remittanceCost(input: {
  inrAmount: bigint;
  usdAmount: bigint;
  feesInr: bigint;
  gstInr: bigint;
  midMarketRate: string | null;
}): RemittanceCost | null {
  if (!input.midMarketRate || input.usdAmount <= 0n) return null;
  const midMarketInr = convert(input.usdAmount, "USD", "INR", input.midMarketRate);
  if (midMarketInr <= 0n) return null;
  const costInr = input.inrAmount + input.feesInr + input.gstInr - midMarketInr;
  return { midMarketInr, costInr, costBps: divRoundHalfEven(costInr * 10_000n, midMarketInr) };
}

import { z } from "zod";
import { addMonths, type ISODate } from "../dates";

/**
 * Every visa/tax limit and rate the F-1 Hub uses. Nothing here is advice: the numbers are
 * defaults the user can edit on /f1/rules, each with a source note and a "last verified" date.
 *
 * Values are whole numbers only: money in minor units (cents/paise), percentages in basis
 * points (200 = 2%), everything else as plain counts.
 */
export type RuleFieldKind = "usd" | "inr" | "percent" | "count";
export type RuleField = { name: string; label: string; kind: RuleFieldKind };

const int = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

export const RULE_SCHEMAS = {
  lrsCeiling: z.object({ usdCents: int }),
  tcsThreshold: z.object({ inrPaise: int }),
  tcsRates: z.object({
    educationLoanBps: int.max(10_000),
    educationSelfBps: int.max(10_000),
    medicalBps: int.max(10_000),
    otherBps: int.max(10_000),
  }),
  workHours: z
    .object({ weeklyCap: int.min(1).max(168), warnAt: int.max(168) })
    .refine((v) => v.warnAt <= v.weeklyCap, "The warning must not be above the cap"),
  standardDeduction: z.object({ taxYear: int.min(2000).max(2100), usdCents: int }),
  salesTax: z.object({ bps: int.max(10_000) }),
  tuition: z
    .object({
      tuitionCents: int,
      nonResidentFeeCents: int,
      matriculationCents: int,
      healthInsuranceMinCents: int,
      healthInsuranceMaxCents: int,
    })
    .refine(
      (v) => v.healthInsuranceMinCents <= v.healthInsuranceMaxCents,
      "The lower insurance figure must not be above the higher one",
    ),
  timing: z.object({
    cptWaitMonths: int.max(60),
    optOpensDaysBefore: int.max(365),
    optClosesDaysAfter: int.max(365),
    travelSignatureMonths: int.min(1).max(60),
    fundingDocumentMonths: int.min(1).max(60),
    exemptCalendarYears: int.min(1).max(20),
  }),
} as const;

export type RuleKey = keyof typeof RULE_SCHEMAS;
export type Rules = { [K in RuleKey]: z.infer<(typeof RULE_SCHEMAS)[K]> };
export const RULE_KEYS = Object.keys(RULE_SCHEMAS) as RuleKey[];
export const isRuleKey = (key: string): key is RuleKey => key in RULE_SCHEMAS;

/** The date the shipped defaults were last checked against their sources. */
export const DEFAULTS_VERIFIED: ISODate = "2026-11-23";

export const DEFAULT_RULES: Rules = {
  lrsCeiling: { usdCents: 250_000_00 },
  tcsThreshold: { inrPaise: 10_00_000_00 },
  tcsRates: { educationLoanBps: 0, educationSelfBps: 200, medicalBps: 200, otherBps: 2000 },
  workHours: { weeklyCap: 20, warnAt: 18 },
  standardDeduction: { taxYear: 2026, usdCents: 16_100_00 },
  salesTax: { bps: 600 },
  tuition: {
    tuitionCents: 34_335_00,
    nonResidentFeeCents: 3_434_00,
    matriculationCents: 500_00,
    healthInsuranceMinCents: 3_292_00,
    healthInsuranceMaxCents: 3_624_00,
  },
  timing: {
    cptWaitMonths: 9,
    optOpensDaysBefore: 90,
    optClosesDaysAfter: 60,
    travelSignatureMonths: 12,
    fundingDocumentMonths: 6,
    exemptCalendarYears: 5,
  },
};

export const RULE_INFO: {
  [K in RuleKey]: { title: string; sourceNote: string; fields: RuleField[] };
} = {
  lrsCeiling: {
    title: "LRS ceiling",
    sourceNote:
      "RBI Liberalised Remittance Scheme: USD 250,000 per remitter (PAN) per Indian financial year.",
    fields: [{ name: "usdCents", label: "Ceiling per remitter per year", kind: "usd" }],
  },
  tcsThreshold: {
    title: "TCS-free threshold",
    sourceNote:
      "Income-tax Act s.206C(1G): ₹10,00,000 per PAN per financial year, cumulative across all purposes and banks.",
    fields: [{ name: "inrPaise", label: "Threshold per PAN per year", kind: "inr" }],
  },
  tcsRates: {
    title: "TCS rates above the threshold",
    sourceNote:
      "Rules from 1 Apr 2026 (Finance Act 2026): education funded by a loan from a specified financial institution nil; self-funded education or medical 2%; other purposes 20%.",
    fields: [
      { name: "educationLoanBps", label: "Education, loan-funded", kind: "percent" },
      { name: "educationSelfBps", label: "Education, self-funded", kind: "percent" },
      { name: "medicalBps", label: "Medical treatment", kind: "percent" },
      { name: "otherBps", label: "Other purposes (incl. maintenance)", kind: "percent" },
    ],
  },
  workHours: {
    title: "On-campus work hours",
    sourceNote:
      "8 CFR 214.2(f)(9): on-campus work is limited to 20 hours a week while school is in session.",
    fields: [
      { name: "weeklyCap", label: "Weekly cap (hours)", kind: "count" },
      { name: "warnAt", label: "Warn me at (hours)", kind: "count" },
    ],
  },
  standardDeduction: {
    title: "US standard deduction",
    sourceNote:
      "India–US tax treaty Art. 21(2) lets Indian students claim the standard deduction; 2026 single-filer amount.",
    fields: [
      { name: "taxYear", label: "Tax year", kind: "count" },
      { name: "usdCents", label: "Standard deduction", kind: "usd" },
    ],
  },
  salesTax: {
    title: "Maryland sales tax",
    sourceNote: "Maryland general sales and use tax rate.",
    fields: [{ name: "bps", label: "Rate", kind: "percent" }],
  },
  tuition: {
    title: "JHU WSE tuition & fees",
    sourceNote:
      "JHU Whiting School of Engineering 2026-27 published rates. Verify against your SIS bill.",
    fields: [
      { name: "tuitionCents", label: "Tuition per semester", kind: "usd" },
      { name: "nonResidentFeeCents", label: "Non-resident fee per semester", kind: "usd" },
      { name: "matriculationCents", label: "Matriculation fee (one-time)", kind: "usd" },
      { name: "healthInsuranceMinCents", label: "Health insurance per year, from", kind: "usd" },
      { name: "healthInsuranceMaxCents", label: "Health insurance per year, to", kind: "usd" },
    ],
  },
  timing: {
    title: "F-1 dates and windows",
    sourceNote:
      "8 CFR 214.2(f)(10)–(11) and SEVP guidance: CPT after one full academic year; OPT filing window; travel signature and funding-document freshness; exempt-individual years.",
    fields: [
      { name: "cptWaitMonths", label: "CPT wait after programme start (months)", kind: "count" },
      { name: "optOpensDaysBefore", label: "OPT window opens (days before end)", kind: "count" },
      { name: "optClosesDaysAfter", label: "OPT window closes (days after end)", kind: "count" },
      {
        name: "travelSignatureMonths",
        label: "Travel signature valid for (months)",
        kind: "count",
      },
      {
        name: "fundingDocumentMonths",
        label: "Refresh funding documents after (months)",
        kind: "count",
      },
      { name: "exemptCalendarYears", label: "Exempt-individual calendar years", kind: "count" },
    ],
  },
};

export type StoredRule = { key: string; value: unknown; sourceNote: string; lastVerified: ISODate };
export type RuleEntry<K extends RuleKey = RuleKey> = {
  key: K;
  value: Rules[K];
  sourceNote: string;
  lastVerified: ISODate;
  /** True when no valid stored value exists and the shipped default is in use. */
  isDefault: boolean;
};

/** A rule is stale once more than `months` months have passed since it was last verified. */
export function isRuleStale(lastVerified: ISODate, today: ISODate, months = 12): boolean {
  return addMonths(lastVerified, months) < today;
}

/**
 * Merges stored rows over the defaults. A missing, unknown or malformed row never breaks the
 * app: that rule simply falls back to its default.
 */
export function resolveRules(rows: StoredRule[]): { rules: Rules; entries: RuleEntry[] } {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const rules = structuredClone(DEFAULT_RULES);
  const entries = RULE_KEYS.map((key): RuleEntry => {
    const row = byKey.get(key);
    const parsed = row ? RULE_SCHEMAS[key].safeParse(row.value) : null;
    if (row && parsed?.success) {
      (rules[key] as Rules[RuleKey]) = parsed.data;
      return {
        key,
        value: parsed.data,
        sourceNote: row.sourceNote,
        lastVerified: row.lastVerified,
        isDefault: false,
      };
    }
    return {
      key,
      value: DEFAULT_RULES[key],
      sourceNote: RULE_INFO[key].sourceNote,
      lastVerified: DEFAULTS_VERIFIED,
      isDefault: true,
    };
  });
  return { rules, entries };
}

export const staleRules = (entries: RuleEntry[], today: ISODate): RuleEntry[] =>
  entries.filter((e) => isRuleStale(e.lastVerified, today));

/** "2%" · "0.5%" · "20%" · "−1.25%" from basis points. */
export function formatBps(bps: number | bigint): string {
  const signed = BigInt(bps);
  const n = signed < 0n ? -signed : signed;
  const whole = `${signed < 0n ? "−" : ""}${n / 100n}`;
  const fraction = (n % 100n).toString().padStart(2, "0").replace(/0+$/, "");
  return `${whole}${fraction ? `.${fraction}` : ""}%`;
}

/** "2", "0.5", "12.25" → basis points, or null when it isn't a percentage with ≤ 2 decimals. */
export function parsePercentToBps(input: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(input.trim().replace(/%$/, "").trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

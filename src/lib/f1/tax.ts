import { formatDate } from "../dates";
import { formatMoney, toDecimalString } from "../money";
import type { StubTotals } from "./paystub";
import type { ExemptCounter } from "./presence";
import type { Rules } from "./rules";

/** Category tax tags that count as income lines in the tax pack. */
export const INCOME_TAGS = [
  "us_wages",
  "us_interest",
  "in_interest",
  "scholarship",
  "family_support",
  "freelance",
  "prize",
  "refund",
] as const;
export type IncomeTag = (typeof INCOME_TAGS)[number];

export const INCOME_TAG_LABELS: Record<IncomeTag, string> = {
  us_wages: "US wages",
  us_interest: "US bank interest",
  in_interest: "Indian interest",
  scholarship: "Scholarship / fellowship",
  family_support: "Family support from India",
  freelance: "Freelance",
  prize: "Prize money",
  refund: "Refunds",
};

export const isIncomeTag = (tag: string | null): tag is IncomeTag =>
  tag !== null && (INCOME_TAGS as readonly string[]).includes(tag);

export const TAX_CHECKLIST = [
  {
    id: "form_8843",
    label: "File Form 8843",
    detail:
      "Every nonresident F-1 student files this, even with no income. Due June 15 if you had no wages; otherwise it goes in with Form 1040-NR.",
  },
  {
    id: "form_1040nr",
    label: "File Form 1040-NR (only if you had US income)",
    detail: "Due April 15 if you had wages.",
  },
  {
    id: "w2",
    label: "W-2 received",
    detail: "From each US employer, usually by the end of January.",
  },
  {
    id: "form_1042s",
    label: "1042-S received",
    detail:
      "Covers scholarship or treaty-exempt income, usually by mid-March. Not everyone gets one.",
  },
  {
    id: "maryland",
    label: "Maryland state return",
    detail: "Check whether your Maryland income means you need to file a state return too.",
  },
  {
    id: "treaty",
    label: "India–US treaty Article 21 reviewed",
    detail:
      "Money from India for maintenance or education is not US-taxable, and Indian students may claim the standard deduction.",
  },
  {
    id: "software",
    label: "Use the tax software JHU provides",
    detail: "For example Sprintax, if JHU offers an access code that year.",
  },
] as const;
export type ChecklistId = (typeof TAX_CHECKLIST)[number]["id"];
export const isChecklistId = (id: string): id is ChecklistId =>
  TAX_CHECKLIST.some((item) => item.id === id);

export const TREATY_NOTES = [
  "Article 21(1): payments received from India for your maintenance, education or training are not taxed in the US.",
  "Article 21(2): an Indian student may claim the same standard deduction as a US resident.",
];

/** Federal filing deadline for a tax year: April 15 with wages, June 15 without. */
export function filingDeadline(year: number, hadWages: boolean): string {
  return hadWages ? `${year + 1}-04-15` : `${year + 1}-06-15`;
}

export type TaxPack = {
  year: number;
  /** Income per tax tag, converted to USD on each transaction's date. */
  income: { tag: IncomeTag; usd: bigint }[];
  /** Transactions left out because no exchange rate was known. */
  missingRates: number;
  withholding: StubTotals;
  hadWages: boolean;
  deadline: string;
  daysInUs: number;
  checked: ChecklistId[];
  standardDeduction: Rules["standardDeduction"];
  exempt: ExemptCounter | null;
  /** Indian interest income per Indian financial year overlapping this calendar year (paise). */
  indianInterest: { indianFy: string; inr: bigint }[];
};

/** Rows of the tax-pack CSV export: Section, Item, Amount, Currency, Note. */
export const TAX_CSV_HEADERS = ["Section", "Item", "Amount", "Currency", "Note"];

export function taxCsvRows(pack: TaxPack): string[][] {
  const usd = (minor: bigint) => toDecimalString(minor, "USD");
  const w = pack.withholding;
  const rows: string[][] = [
    [
      "Summary",
      "Tax year",
      String(pack.year),
      "",
      "Informational only — verify with JHU OIS / a tax professional",
    ],
    [
      "Summary",
      "Days in the US",
      String(pack.daysInUs),
      "",
      "Arrival and departure days both count",
    ],
    ["Summary", "Had US wages", pack.hadWages ? "yes" : "no", "", ""],
    ["Summary", "Federal filing deadline", pack.deadline, "", formatDate(pack.deadline, "long")],
    [
      "Summary",
      `Standard deduction (${pack.standardDeduction.taxYear})`,
      usd(BigInt(pack.standardDeduction.usdCents)),
      "USD",
      "India–US treaty Art. 21(2)",
    ],
  ];
  for (const line of pack.income) {
    rows.push(["Income by type", INCOME_TAG_LABELS[line.tag], usd(line.usd), "USD", line.tag]);
  }
  if (pack.missingRates > 0) {
    rows.push([
      "Income by type",
      "Transactions without an exchange rate",
      String(pack.missingRates),
      "",
      "Not included in the totals above",
    ]);
  }
  rows.push(
    ["Paystubs", "Paystubs logged", String(w.count), "", ""],
    ["Paystubs", "Gross pay", usd(w.gross), "USD", ""],
    ["Paystubs", "Federal tax withheld", usd(w.federalWh), "USD", ""],
    ["Paystubs", "State tax withheld", usd(w.stateWh), "USD", ""],
    ["Paystubs", "Local tax withheld", usd(w.localWh), "USD", ""],
    [
      "Paystubs",
      "Social Security withheld",
      usd(w.ficaSs),
      "USD",
      w.ficaSs > 0n ? "Ask payroll: F-1 nonresidents are generally exempt" : "",
    ],
    [
      "Paystubs",
      "Medicare withheld",
      usd(w.ficaMedicare),
      "USD",
      w.ficaMedicare > 0n ? "Ask payroll: F-1 nonresidents are generally exempt" : "",
    ],
    ["Paystubs", "Net pay", usd(w.net), "USD", ""],
  );
  for (const line of pack.indianInterest) {
    rows.push([
      "India",
      `Interest income FY ${line.indianFy}`,
      toDecimalString(line.inr, "INR"),
      "INR",
      formatMoney(line.inr, "INR"),
    ]);
  }
  for (const item of TAX_CHECKLIST) {
    rows.push([
      "Checklist",
      item.label,
      pack.checked.includes(item.id) ? "done" : "to do",
      "",
      item.detail,
    ]);
  }
  for (const note of TREATY_NOTES) rows.push(["Treaty notes", note, "", "", ""]);
  if (pack.exempt) {
    rows.push([
      "Exempt individual",
      "Last exempt calendar year",
      String(pack.exempt.lastExemptYear),
      "",
      pack.exempt.projected ? "Projected, assuming you stay in the US each year" : "",
    ]);
  }
  return rows;
}

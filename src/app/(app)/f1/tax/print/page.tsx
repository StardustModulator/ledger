import Link from "next/link";
import { formatDate, todayIn } from "@/lib/dates";
import { TAX_CHECKLIST } from "@/lib/f1/tax";
import { formatMoney } from "@/lib/money";
import { requireSession } from "@/server/auth/session";
import { isTaxYear, loadTaxPack } from "@/server/data/f1/tax";
import { Disclaimer } from "../../disclaimer";
import {
  exemptSentence,
  IncomeTable,
  KeyFacts,
  TreatyNotes,
  WithholdingTable,
} from "../tax-sections";
import { PrintControls } from "./print-controls";

/** A plain, paper-friendly version of the tax pack. "Save as PDF" comes from the browser's print dialog. */
export default async function TaxPrintPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { user } = await requireSession();
  const today = todayIn(user.timezone);
  const requested = Number((await searchParams).year);
  const year = isTaxYear(requested) ? requested : Number(today.slice(0, 4));
  const pack = await loadTaxPack(year, today);
  const heading = "mt-8 mb-3 text-sm font-semibold tracking-wide uppercase";

  return (
    <article className="print:text-black">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/f1/tax?year=${year}`} className="text-muted hover:text-text text-sm">
          ← Back to tax season
        </Link>
        <PrintControls />
      </div>

      <h1 className="text-2xl font-semibold tracking-tight">Tax pack {year}</h1>
      <p className="text-muted mt-1 text-sm print:text-neutral-600">
        Prepared {formatDate(today, "long")} · F-1 nonresident student
      </p>

      <div className="mt-6">
        <KeyFacts pack={pack} />
      </div>

      <h2 className={heading}>Income by type</h2>
      <IncomeTable pack={pack} />

      <h2 className={heading}>Withholding from paystubs</h2>
      <WithholdingTable pack={pack} />
      {pack.withholding.fica > 0n ? (
        <p className="mt-2 text-sm">
          FICA of {formatMoney(pack.withholding.fica, "USD")} was withheld — nonresident F-1
          students are generally exempt; ask payroll about a refund.
        </p>
      ) : null}

      <h2 className={heading}>Checklist</h2>
      <ul className="space-y-1.5 text-sm">
        {TAX_CHECKLIST.map((item) => (
          <li key={item.id} className="break-inside-avoid">
            <span className="num mr-2" aria-hidden>
              {pack.checked.includes(item.id) ? "☑" : "☐"}
            </span>
            <span className="sr-only">{pack.checked.includes(item.id) ? "Done: " : "To do: "}</span>
            <span className="font-medium">{item.label}</span>
            <span className="text-muted print:text-neutral-600"> — {item.detail}</span>
          </li>
        ))}
      </ul>

      <h2 className={heading}>Treaty notes (India–US, Article 21)</h2>
      <TreatyNotes />

      <h2 className={heading}>Exempt-individual counter</h2>
      <p className="text-sm">{exemptSentence(pack)}</p>

      <h2 className={heading}>Indian interest income</h2>
      <ul className="text-sm">
        {pack.indianInterest.map((line) => (
          <li key={line.indianFy}>
            FY {line.indianFy}: <span className="num">{formatMoney(line.inr, "INR")}</span>
          </li>
        ))}
      </ul>

      <Disclaimer className="print:text-neutral-600" />
    </article>
  );
}

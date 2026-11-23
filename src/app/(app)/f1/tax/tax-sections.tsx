import { Money } from "@/components/money";
import { formatDate } from "@/lib/dates";
import { INCOME_TAG_LABELS, TREATY_NOTES, type TaxPack } from "@/lib/f1/tax";
import { cell, DataTable, numCell } from "../ui";

/** Tables shared by the tax-season page and its print view. */
export function IncomeTable({ pack }: { pack: TaxPack }) {
  const lines = pack.income.filter((l) => l.usd !== 0n);
  return (
    <>
      <DataTable
        caption={`Income by type, ${pack.year}`}
        columns={[{ label: "Type" }, { label: `${pack.year}, in USD`, numeric: true }]}
      >
        {lines.length === 0 ? (
          <tr>
            <td className={`${cell} text-muted`} colSpan={2}>
              No income recorded in {pack.year}.
            </td>
          </tr>
        ) : (
          lines.map((l) => (
            <tr key={l.tag}>
              <th scope="row" className={`${cell} text-left font-normal`}>
                {INCOME_TAG_LABELS[l.tag]}
              </th>
              <td className={numCell}>
                <Money minor={l.usd} currency="USD" />
              </td>
            </tr>
          ))
        )}
      </DataTable>
      <p className="text-muted mt-2 text-xs">
        From transactions in categories with a tax tag, converted to USD on each transaction&apos;s
        date.
        {pack.missingRates > 0
          ? ` ${pack.missingRates} transaction${pack.missingRates === 1 ? " was" : "s were"} left out because no exchange rate is stored.`
          : ""}
      </p>
    </>
  );
}

export function WithholdingTable({ pack }: { pack: TaxPack }) {
  const w = pack.withholding;
  const rows: [string, bigint][] = [
    ["Gross pay", w.gross],
    ["Federal tax withheld", w.federalWh],
    ["State tax withheld", w.stateWh],
    ["Local tax withheld", w.localWh],
    ["Social Security withheld", w.ficaSs],
    ["Medicare withheld", w.ficaMedicare],
    ["Net pay", w.net],
  ];
  return (
    <DataTable
      caption={`Paystub totals, ${pack.year}`}
      columns={[
        { label: `${w.count} ${w.count === 1 ? "paystub" : "paystubs"}` },
        { label: "Total", numeric: true },
      ]}
    >
      {rows.map(([label, value]) => (
        <tr key={label}>
          <th scope="row" className={`${cell} text-left font-normal`}>
            {label}
          </th>
          <td className={numCell}>
            <Money minor={value} currency="USD" />
          </td>
        </tr>
      ))}
    </DataTable>
  );
}

export function KeyFacts({ pack }: { pack: TaxPack }) {
  return (
    <dl className="grid gap-4 sm:grid-cols-3">
      <div>
        <dt className="text-muted text-xs">Days in the US in {pack.year}</dt>
        <dd className="num mt-0.5 text-2xl font-semibold">{pack.daysInUs}</dd>
      </div>
      <div>
        <dt className="text-muted text-xs">Federal deadline</dt>
        <dd className="mt-0.5 text-lg font-semibold">{formatDate(pack.deadline)}</dd>
        <dd className="text-muted text-xs">
          {pack.hadWages ? "You had US wages" : "No US wages recorded"}
        </dd>
      </div>
      <div>
        <dt className="text-muted text-xs">
          Standard deduction ({pack.standardDeduction.taxYear})
        </dt>
        <dd className="mt-0.5 text-lg font-semibold">
          <Money minor={BigInt(pack.standardDeduction.usdCents)} currency="USD" trimZeros />
        </dd>
        <dd className="text-muted text-xs">Treaty Art. 21(2)</dd>
      </div>
    </dl>
  );
}

export function TreatyNotes() {
  return (
    <ul className="text-muted list-disc space-y-1 pl-5 text-sm">
      {TREATY_NOTES.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
}

export function exemptSentence(pack: TaxPack): string {
  if (!pack.exempt) return "Log your first entry to the US to see this.";
  const { yearsCounted, lastExemptYear, projected } = pack.exempt;
  return `Calendar years counted so far: ${yearsCounted.join(", ")}. You are an “exempt individual” through ${lastExemptYear}${projected ? " (assuming you are in the US at some point every year until then)" : ""}. From ${lastExemptYear + 1} your days count towards the substantial presence test, and US-resident rules such as FBAR and FATCA reporting may start to matter.`;
}

import { ChevronLeft, ChevronRight, Download, Printer } from "lucide-react";
import Link from "next/link";
import { PageHeader, Section } from "@/components/app/page-header";
import { Money } from "@/components/money";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { todayIn } from "@/lib/dates";
import { requireSession } from "@/server/auth/session";
import { isTaxYear, listStays, loadTaxPack } from "@/server/data/f1/tax";
import { Disclaimer } from "../disclaimer";
import { Notice } from "../ui";
import { TaxBoard } from "./tax-board";
import {
  exemptSentence,
  IncomeTable,
  KeyFacts,
  TreatyNotes,
  WithholdingTable,
} from "./tax-sections";

export default async function TaxPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { user } = await requireSession();
  const today = todayIn(user.timezone);
  const thisYear = Number(today.slice(0, 4));
  const requested = Number((await searchParams).year);
  const year = isTaxYear(requested) && requested <= thisYear + 1 ? requested : thisYear;
  const [pack, stays] = await Promise.all([loadTaxPack(year, today), listStays()]);

  return (
    <>
      <PageHeader
        title="Tax season"
        description="Everything to have ready when you file, one calendar year at a time."
        back={{ href: "/f1", label: "F-1 Hub" }}
      />

      <nav aria-label="Tax year" className="mb-6 flex items-center justify-between gap-3">
        <Link
          href={`/f1/tax?year=${year - 1}`}
          className={buttonVariants({ variant: "secondary", size: "sm" })}
        >
          <ChevronLeft aria-hidden /> {year - 1}
        </Link>
        <p className="text-lg font-semibold" aria-current="page">
          Tax year {year}
        </p>
        {year < thisYear ? (
          <Link
            href={`/f1/tax?year=${year + 1}`}
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            {year + 1} <ChevronRight aria-hidden />
          </Link>
        ) : (
          <span className="w-16" />
        )}
      </nav>

      {pack.withholding.fica > 0n ? (
        <Notice tone="bad" title="FICA was withheld this year">
          <Money minor={pack.withholding.fica} currency="USD" className="text-text font-medium" />{" "}
          of Social Security and Medicare came out of your pay. Nonresident F-1 students are
          generally exempt — ask payroll about a refund before you file.
        </Notice>
      ) : null}

      <Card className="mb-8 p-5">
        <KeyFacts pack={pack} />
        <div className="mt-5 flex flex-wrap gap-2">
          <a
            href={`/api/f1/tax?year=${year}`}
            download
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            <Download aria-hidden /> Download CSV
          </a>
          <Link
            href={`/f1/tax/print?year=${year}`}
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            <Printer aria-hidden /> Print or save as PDF
          </Link>
        </div>
      </Card>

      <TaxBoard year={year} checked={pack.checked} stays={stays} />

      <Section title="Income by type">
        <IncomeTable pack={pack} />
      </Section>

      <Section title="Withholding from paystubs">
        <WithholdingTable pack={pack} />
      </Section>

      <Section title="Treaty notes (India–US, Article 21)">
        <TreatyNotes />
      </Section>

      <Section title="Exempt-individual counter">
        <Card className="p-4 text-sm">{exemptSentence(pack)}</Card>
      </Section>

      <Section title="India side">
        <Card className="p-4">
          <ul className="list-disc space-y-2 pl-5 text-sm">
            <li>
              Tell your Indian banks that you now live abroad. Resident savings accounts typically
              need converting to NRO accounts under FEMA —{" "}
              <strong className="font-medium">confirm with your bank</strong>.
            </li>
            <li>
              TCS collected on remittances is claimed back in the remitter&apos;s ITR — the total is
              on the{" "}
              <Link
                href="/f1/remittances"
                className="text-accent-text underline underline-offset-2"
              >
                Remittances
              </Link>{" "}
              page.
            </li>
            <li>
              Note your fixed-deposit maturity dates somewhere you will see them — this app
              doesn&apos;t track them.
            </li>
          </ul>
          <h3 className="mt-4 text-sm font-semibold">Indian interest income (for the ITR)</h3>
          <dl className="mt-2 flex flex-col gap-1.5 text-sm">
            {pack.indianInterest.map((line) => (
              <div key={line.indianFy} className="flex justify-between gap-3">
                <dt className="text-muted">FY {line.indianFy}</dt>
                <dd>
                  <Money minor={line.inr} currency="INR" />
                </dd>
              </div>
            ))}
          </dl>
        </Card>
      </Section>

      <Disclaimer />
    </>
  );
}

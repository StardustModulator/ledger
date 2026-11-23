import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { PageHeader, Section } from "@/components/app/page-header";
import { Money } from "@/components/money";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { addDays, endOfMonth, formatDate, isISODate, todayIn, weekdayMon0 } from "@/lib/dates";
import { formatMoney, toDecimalString } from "@/lib/money";
import {
  budgetVsActual,
  cashFlowByMonth,
  dailySpending,
  foldSmall,
  heatLevel,
  monthsIn,
  PERIOD_KINDS,
  PERIOD_LABELS,
  periodContaining,
  sankey,
  shiftPeriod,
  spendingByCategory,
  spendingByCurrency,
  topPayees,
  type PeriodKind,
} from "@/lib/reports";
import { requireSession } from "@/server/auth/session";
import { getF1Profile } from "@/server/data/f1/documents";
import {
  loadBudgetsFor,
  loadNetWorthTrend,
  loadReportRows,
  loadRunway,
  loadTransferCosts,
} from "@/server/data/reports";
import { Bars, Donut, HeatCalendar, SankeyChart, TrendLine } from "./charts";
import { DataTable } from "./data-table";

const TABS = [
  ["spending", "Spending"],
  ["cashflow", "Cash flow"],
  ["flow", "Sankey"],
  ["networth", "Net worth"],
  ["runway", "Runway"],
  ["currency", "Currencies"],
] as const;
type Tab = (typeof TABS)[number][0];

const major = (minor: bigint) => Number(minor) / 100;
const shortMonth = (date: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; p?: string; d?: string; in?: string }>;
}) {
  const { user } = await requireSession();
  const params = await searchParams;
  const today = todayIn(user.timezone);
  const tab: Tab = TABS.some(([id]) => id === params.tab) ? (params.tab as Tab) : "spending";
  const kind: PeriodKind = (PERIOD_KINDS as readonly string[]).includes(params.p ?? "")
    ? (params.p as PeriodKind)
    : "month";
  const anchor = params.d && isISODate(params.d) ? params.d : today;
  const period = periodContaining(kind, anchor);
  const currency = params.in === "INR" || params.in === "USD" ? params.in : user.baseCurrency;
  const money = (minor: bigint) => formatMoney(minor, currency);
  const plain = (minor: bigint) => toDecimalString(minor, currency);
  const href = (over: Record<string, string>) =>
    `/reports?${new URLSearchParams({ tab, p: kind, d: period.from, in: currency, ...over })}`;
  const to = period.to > today ? today : period.to;
  const slug = `${tab}-${period.from}`;

  const { rows, missingRates } = await loadReportRows(period.from, period.to, currency);

  return (
    <>
      <PageHeader title="Reports" back={{ href: "/more", label: "More" }} />

      <nav
        aria-label="Report"
        className="-mx-4 mb-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-1"
        data-no-print
      >
        {TABS.map(([id, label]) => (
          <Link
            key={id}
            href={href({ tab: id })}
            aria-current={id === tab ? "page" : undefined}
            className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium ${
              id === tab
                ? "border-accent bg-accent/15 text-accent-text"
                : "border-border text-muted hover:text-text"
            }`}
          >
            {label}
          </Link>
        ))}
      </nav>

      <div className="mb-6 flex flex-wrap items-center gap-2" data-no-print>
        <nav
          aria-label="Period type"
          className="bg-elevated flex flex-wrap gap-1 rounded-xl p-1 text-xs font-medium"
        >
          {PERIOD_KINDS.map((k) => (
            <Link
              key={k}
              href={href({ p: k, d: anchor })}
              aria-current={k === kind ? "true" : undefined}
              className={`rounded-lg px-2.5 py-1.5 ${k === kind ? "bg-surface text-text shadow-sm" : "text-muted"}`}
            >
              {PERIOD_LABELS[k]}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <Link
            href={href({ d: shiftPeriod(period, -1).from })}
            aria-label="Previous period"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            <ChevronLeft />
          </Link>
          <span className="num min-w-36 text-center text-sm font-medium">{period.label}</span>
          <Link
            href={href({ d: shiftPeriod(period, 1).from })}
            aria-label="Next period"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            <ChevronRight />
          </Link>
          <nav
            aria-label="Currency"
            className="bg-elevated ml-2 flex gap-1 rounded-lg p-1 text-xs font-medium"
          >
            {[...new Set([user.baseCurrency, "USD", "INR"])].map((c) => (
              <Link
                key={c}
                href={href({ in: c })}
                aria-current={c === currency ? "true" : undefined}
                className={`rounded-md px-2 py-1 ${c === currency ? "bg-surface text-text shadow-sm" : "text-muted"}`}
              >
                {c}
              </Link>
            ))}
          </nav>
        </div>
      </div>

      <h2 className="mb-4 hidden text-lg font-semibold print:block">
        {TABS.find(([id]) => id === tab)?.[1]} — {period.label} ({currency})
      </h2>

      {missingRates > 0 && (
        <p className="rounded-card border-warning/40 bg-warning/10 text-warning mb-4 border px-4 py-3 text-sm">
          {missingRates} amount{missingRates === 1 ? " is" : "s are"} left out because no exchange
          rate is known yet.{" "}
          <Link href="/settings/currency" className="underline underline-offset-2">
            Fetch rates
          </Link>
        </p>
      )}

      {tab === "spending" && <Spending />}
      {tab === "cashflow" && <CashFlow />}
      {tab === "flow" && <Flow />}
      {tab === "networth" && <NetWorthTab />}
      {tab === "runway" && <RunwayTab />}
      {tab === "currency" && <Currencies />}
    </>
  );

  async function Spending() {
    const categories = spendingByCategory(rows);
    const total = categories.reduce((a, c) => a + c.amount, 0n);
    const slices = foldSmall(categories, 7);
    const payees = topPayees(rows);
    const days = dailySpending(rows);
    const max = [...days.values()].reduce((a, v) => (v > a ? v : a), 0n);
    const budgets = budgetVsActual(rows, await loadBudgetsFor(period, currency));
    const calendar = monthsIn(period.from, to)
      .slice(-12)
      .map((month) => ({
        label: formatDate(month, "month"),
        offset: weekdayMon0(month),
        days: Array.from({ length: Number(endOfMonth(month).slice(8)) }, (_, i) => {
          const date = addDays(month, i);
          const spent = days.get(date) ?? 0n;
          return {
            day: i + 1,
            level: heatLevel(spent, max),
            title: `${formatDate(date, "day")}: ${money(spent > 0n ? spent : 0n)}`,
          };
        }),
      }));

    return (
      <>
        <Section title="By category">
          <Card className="p-5">
            {categories.length === 0 ? (
              <p className="text-muted py-6 text-center text-sm">No spending in this period.</p>
            ) : (
              <Donut
                total={money(total)}
                data={slices.map((c) => ({
                  name: c.name,
                  value: major(c.amount),
                  label: money(c.amount),
                  share: c.share,
                }))}
              />
            )}
            <div className="border-border mt-5 border-t pt-4">
              <DataTable
                caption="Spending by category"
                filename={`ledger-spending-${slug}`}
                columns={[
                  { label: "Group" },
                  { label: "Category" },
                  { label: `Amount (${currency})`, numeric: true },
                  { label: "Share", numeric: true },
                ]}
                rows={categories.map((c) => [c.group, c.name, money(c.amount), `${c.share}%`])}
                csvRows={categories.map((c) => [c.group, c.name, plain(c.amount), String(c.share)])}
              />
            </div>
          </Card>
        </Section>

        <Section title="Budget vs actual">
          <Card className="p-5">
            <DataTable
              caption="Budget versus actual spending by category"
              filename={`ledger-budget-vs-actual-${period.from}`}
              columns={[
                { label: "Category" },
                { label: "Budget", numeric: true },
                { label: "Spent", numeric: true },
                { label: "Left", numeric: true },
              ]}
              rows={budgets.map((b) => [
                b.name,
                money(b.budget),
                money(b.actual),
                formatMoney(b.difference, currency, { sign: "always" }),
              ])}
              csvRows={budgets.map((b) => [
                b.name,
                plain(b.budget),
                plain(b.actual),
                plain(b.difference),
              ])}
            />
          </Card>
        </Section>

        <Section title="Top payees">
          <Card className="p-5">
            <DataTable
              caption="Top payees by spending"
              filename={`ledger-payees-${period.from}`}
              columns={[
                { label: "Payee" },
                { label: "Times", numeric: true },
                { label: `Amount (${currency})`, numeric: true },
              ]}
              rows={payees.map((p) => [p.payee, String(p.count), money(p.amount)])}
              csvRows={payees.map((p) => [p.payee, String(p.count), plain(p.amount)])}
            />
          </Card>
        </Section>

        <Section title="Daily spending">
          <Card className="p-5">
            <HeatCalendar months={calendar} />
          </Card>
        </Section>
      </>
    );
  }

  async function CashFlow() {
    // A single month is more useful in context: show the six months ending with it.
    const from =
      kind === "month" ? periodContaining("month", addDays(period.from, -150)).from : period.from;
    const scoped = kind === "month" ? (await loadReportRows(from, period.to, currency)).rows : rows;
    const flows = cashFlowByMonth(scoped, from, to);
    const income = flows.reduce((a, f) => a + f.income, 0n);
    const spending = flows.reduce((a, f) => a + f.spending, 0n);
    return (
      <Section
        title="Income vs spending"
        description={kind === "month" ? "The six months up to the selected one." : undefined}
      >
        <Card className="p-5">
          <dl className="mb-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
            {[
              ["Income", income],
              ["Spending", spending],
              ["Net", income - spending],
            ].map(([label, value]) => (
              <div key={label as string}>
                <dt className="text-muted">{label as string}</dt>
                <dd className="text-lg font-semibold">
                  <Money minor={value as bigint} currency={currency} />
                </dd>
              </div>
            ))}
          </dl>
          <Bars
            ariaLabel="Income and spending per month"
            series={[
              { key: "income", label: "Income", color: "var(--series-3)" },
              { key: "spending", label: "Spending", color: "var(--series-1)" },
            ]}
            data={flows.map((f) => ({
              name: shortMonth(f.month),
              income: major(f.income),
              spending: major(f.spending),
              incomeLabel: money(f.income),
              spendingLabel: money(f.spending),
            }))}
          />
          <div className="border-border mt-5 border-t pt-4">
            <DataTable
              caption="Income, spending and net per month"
              filename={`ledger-cashflow-${from}`}
              columns={[
                { label: "Month" },
                { label: "Income", numeric: true },
                { label: "Spending", numeric: true },
                { label: "Net", numeric: true },
              ]}
              rows={flows.map((f) => [
                formatDate(f.month, "month"),
                money(f.income),
                money(f.spending),
                formatMoney(f.net, currency, { sign: "always" }),
              ])}
              csvRows={flows.map((f) => [
                f.month.slice(0, 7),
                plain(f.income),
                plain(f.spending),
                plain(f.net),
              ])}
            />
          </div>
        </Card>
      </Section>
    );
  }

  function Flow() {
    const data = sankey(rows);
    return (
      <Section
        title="Where the money went"
        description="Income sources on the left, spending groups on the right."
      >
        <Card className="p-5">
          {data.links.length === 0 ? (
            <p className="text-muted py-6 text-center text-sm">Nothing to show for this period.</p>
          ) : (
            <SankeyChart
              nodes={data.nodes.map((n) => {
                const value = data.links
                  .filter((l) => (n.side === "source" ? l.source === n.id : l.target === n.id))
                  .reduce((a, l) => a + l.value, 0n);
                return { ...n, label: money(value) };
              })}
              links={data.links.map((l) => ({
                ...l,
                value: major(l.value),
                label: money(l.value),
              }))}
            />
          )}
          <div className="border-border mt-5 border-t pt-4">
            <DataTable
              caption="Money flows"
              filename={`ledger-flows-${period.from}`}
              columns={[
                { label: "From" },
                { label: "To" },
                { label: `Amount (${currency})`, numeric: true },
              ]}
              rows={data.links.map((l) => [nameOf(l.source), nameOf(l.target), money(l.value)])}
              csvRows={data.links.map((l) => [nameOf(l.source), nameOf(l.target), plain(l.value)])}
            />
          </div>
        </Card>
      </Section>
    );
    function nameOf(id: string) {
      return data.nodes.find((n) => n.id === id)?.name ?? id;
    }
  }

  async function NetWorthTab() {
    // A month shows the year leading up to it; longer periods show themselves.
    const from = kind === "month" ? addDays(period.from, -335) : period.from;
    const points = await loadNetWorthTrend(from, to, currency);
    const last = points[points.length - 1];
    const first = points[0];
    return (
      <Section title="Net worth" description="Month-end values at that day's exchange rate.">
        <Card className="p-5">
          {points.length === 0 ? (
            <p className="text-muted py-6 text-center text-sm">
              No accounts existed in this period.
            </p>
          ) : (
            <>
              <p className="text-muted text-sm">On {formatDate(last.date)}</p>
              <Money
                minor={last.net}
                currency={currency}
                className="block text-3xl font-semibold tracking-tight"
              />
              {points.length > 1 && (
                <p className="text-muted mt-1 text-sm">
                  <Money minor={last.net - first.net} currency={currency} sign="always" colored />{" "}
                  since {formatDate(first.date)}
                </p>
              )}
              <div className="mt-4">
                <TrendLine
                  ariaLabel="Net worth over time"
                  data={points.map((p) => ({
                    name: shortMonth(p.date),
                    value: major(p.net),
                    label: money(p.net),
                  }))}
                />
              </div>
            </>
          )}
          <div className="border-border mt-5 border-t pt-4">
            <DataTable
              caption="Net worth by month"
              filename={`ledger-networth-${from}`}
              columns={[
                { label: "Date" },
                { label: "Assets", numeric: true },
                { label: "Liabilities", numeric: true },
                { label: "Net worth", numeric: true },
              ]}
              rows={points.map((p) => [
                formatDate(p.date),
                money(p.assets),
                money(p.liabilities),
                money(p.net),
              ])}
              csvRows={points.map((p) => [
                p.date,
                plain(p.assets),
                plain(p.liabilities),
                plain(p.net),
              ])}
            />
          </div>
        </Card>
      </Section>
    );
  }

  async function RunwayTab() {
    const graduation = (await getF1Profile()).programEnd;
    const { funds, monthly, result } = await loadRunway(today, currency, graduation);
    return (
      <Section
        title="Burn rate & runway"
        description="Based on your last complete months of spending and the money in your budget accounts."
      >
        <Card className="p-5">
          {result.runsOut === null ? (
            <p className="text-muted py-6 text-center text-sm">
              A forecast needs at least one complete month of spending. Keep logging — it appears
              next month.
            </p>
          ) : (
            <>
              <p className="text-muted text-sm">At this pace, your funds last until</p>
              <p className="text-3xl font-semibold tracking-tight">
                {formatDate(result.runsOut, "month")}
              </p>
              <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
                <div>
                  <dt className="text-muted">
                    Average monthly spend ({result.monthsConsidered} mo)
                  </dt>
                  <dd className="font-medium">
                    <Money minor={result.monthlyBurn} currency={currency} />
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Available funds</dt>
                  <dd className="font-medium">
                    <Money minor={funds} currency={currency} />
                  </dd>
                </div>
                {graduation && result.monthsVsGraduation !== null && (
                  <div>
                    <dt className="text-muted">Graduation ({formatDate(graduation, "month")})</dt>
                    <dd
                      className={`font-medium ${result.monthsVsGraduation < 0 ? "text-warning" : "text-positive"}`}
                    >
                      {result.monthsVsGraduation < 0
                        ? `${-result.monthsVsGraduation} months short`
                        : `${result.monthsVsGraduation} months to spare`}
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-muted">Months left</dt>
                  <dd className="num font-medium">{result.monthsLeft}</dd>
                </div>
              </dl>
            </>
          )}
          <div className="border-border mt-5 border-t pt-4">
            <Bars
              ariaLabel="Spending per month, last six months"
              series={[{ key: "spending", label: "Spending", color: "var(--series-1)" }]}
              data={monthly.map((mo) => ({
                name: shortMonth(mo.month),
                spending: major(mo.spending),
                spendingLabel: money(mo.spending),
              }))}
            />
            <div className="mt-4">
              <DataTable
                caption="Spending per month"
                filename="ledger-burn-rate"
                columns={[{ label: "Month" }, { label: `Spending (${currency})`, numeric: true }]}
                rows={monthly.map((mo) => [formatDate(mo.month, "month"), money(mo.spending)])}
                csvRows={monthly.map((mo) => [mo.month.slice(0, 7), plain(mo.spending)])}
              />
            </div>
          </div>
        </Card>
      </Section>
    );
  }

  async function Currencies() {
    const split = spendingByCurrency(rows);
    const transfers = await loadTransferCosts(period.from, period.to);
    return (
      <>
        <Section title="Spending by currency">
          <Card className="p-5">
            <DataTable
              caption="Spending by the currency it happened in"
              filename={`ledger-by-currency-${period.from}`}
              columns={[
                { label: "Currency" },
                { label: "Spent (native)", numeric: true },
                { label: `In ${currency}`, numeric: true },
                { label: "Share", numeric: true },
              ]}
              rows={split.map((s) => [
                s.currency,
                formatMoney(s.native, s.currency),
                money(s.converted),
                `${s.share}%`,
              ])}
              csvRows={split.map((s) => [
                s.currency,
                toDecimalString(s.native, s.currency),
                plain(s.converted),
                String(s.share),
              ])}
            />
          </Card>
        </Section>
        <Section
          title="Cost of moving money"
          description="Each cross-currency transfer compared with the reference (mid-market) rate of that day: fees and exchange-rate spread together."
        >
          <Card className="p-5">
            <DataTable
              caption="Cross-currency transfers and their cost"
              filename={`ledger-transfer-cost-${period.from}`}
              columns={[
                { label: "Date" },
                { label: "Sent", numeric: true },
                { label: "Received", numeric: true },
                { label: "At mid-market", numeric: true },
                { label: "Cost", numeric: true },
                { label: "Cost %", numeric: true },
              ]}
              rows={transfers.map((x) => [
                formatDate(x.date),
                formatMoney(x.sent, x.fromCurrency),
                formatMoney(x.received, x.toCurrency),
                x.atMidMarket === null ? "no rate" : formatMoney(x.atMidMarket, x.toCurrency),
                x.cost === null ? "—" : formatMoney(x.cost, x.toCurrency),
                x.costPercent === null ? "—" : `${x.costPercent}%`,
              ])}
              csvRows={transfers.map((x) => [
                x.date,
                `${toDecimalString(x.sent, x.fromCurrency)} ${x.fromCurrency}`,
                `${toDecimalString(x.received, x.toCurrency)} ${x.toCurrency}`,
                x.atMidMarket === null ? "" : toDecimalString(x.atMidMarket, x.toCurrency),
                x.cost === null ? "" : toDecimalString(x.cost, x.toCurrency),
                x.costPercent === null ? "" : String(x.costPercent),
              ])}
            />
          </Card>
        </Section>
      </>
    );
  }
}

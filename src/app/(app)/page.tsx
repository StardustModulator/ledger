import {
  AlertCircle,
  CalendarClock,
  ChevronRight,
  Clock,
  Landmark,
  PiggyBank,
  Plus,
  Receipt,
  Tags,
} from "lucide-react";
import Link from "next/link";
import { after } from "next/server";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader, Section } from "@/components/app/page-header";
import { Money } from "@/components/money";
import { CloseDay, StreakPill } from "@/components/today/close-day";
import { RollingMoney } from "@/components/today/rolling-number";
import { TransactionList } from "@/components/tx/transaction-list";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { budgetStatus } from "@/lib/budget";
import { formatDate, relativeDay, startOfMonth, todayIn } from "@/lib/dates";
import { emptyFilter } from "@/lib/filter";
import { formatMoney } from "@/lib/money";
import { requireSession } from "@/server/auth/session";
import { listAccounts } from "@/server/data/accounts";
import { loadBudget } from "@/server/data/budget";
import { checkinState } from "@/server/data/checkin";
import { loadFacts, totalsIn } from "@/server/data/facts";
import { loadRateBook } from "@/server/data/fx";
import { dueSoon, listRecurring } from "@/server/data/recurring";
import { listTransactions } from "@/server/data/transactions";
import { ensureDailyJobs } from "@/server/jobs";

export default async function TodayPage() {
  const { user } = await requireSession();
  const today = todayIn(user.timezone);
  const base = user.baseCurrency;
  // Daily work (exchange rates, …) runs after the response if the scheduler hasn't done it yet.
  after(() => ensureDailyJobs().catch(() => {}));

  const accounts = await listAccounts();
  const title = user.displayName ? `Hi, ${user.displayName}` : "Today";

  if (accounts.length === 0) {
    return (
      <>
        <PageHeader title={title} description={formatDate(today, "long")} />
        <EmptyState
          icon={Landmark}
          title="Let's add your first account"
          description="Start with the account or cash you use most — an Indian bank account, a US one, or just your wallet."
          action={
            <Link href="/accounts/new" className={buttonVariants({ size: "lg" })}>
              <Plus /> Add account
            </Link>
          }
        />
      </>
    );
  }

  const [facts, book, todays, uncategorised, pending, checkin, budgetView, recurring] =
    await Promise.all([
      loadFacts(startOfMonth(today), today),
      loadRateBook(),
      listTransactions({ ...emptyFilter(), from: today, to: today }, { limit: 200 }),
      listTransactions({ ...emptyFilter(), is: ["uncategorized"] }, { limit: 100 }),
      listTransactions({ ...emptyFilter(), status: "pending" }, { limit: 100 }),
      checkinState(today),
      loadBudget(startOfMonth(today), base),
      listRecurring(),
    ]);
  const bills = dueSoon(recurring, today);
  const tight = [...budgetView.budget.rows.values()].filter((r) => {
    const status = budgetStatus(r);
    return r.categoryId !== "" && (status === "close" || status === "over");
  }).length;
  const month = totalsIn(facts, base, book);
  const day = totalsIn(
    facts.filter((f) => f.date === today),
    base,
    book,
  );
  const count = (n: number, more: boolean) => (more ? `${n}+` : String(n));

  const attention = [
    ...bills.map((bill) => ({
      href: "/recurring",
      icon: CalendarClock,
      text: `${bill.name} is due ${relativeDay(bill.nextDate, today).toLowerCase()} · ${formatMoney(-bill.amount, bill.currency)}`,
    })),
    tight > 0 && {
      href: "/budget",
      icon: PiggyBank,
      text: `${tight} budget ${tight === 1 ? "category is" : "categories are"} at 90% or more`,
    },
    uncategorised.items.length > 0 && {
      href: "/transactions?q=is:uncategorized",
      icon: Tags,
      text: `${count(uncategorised.items.length, uncategorised.hasMore)} to categorise`,
    },
    pending.items.length > 0 && {
      href: "/transactions?q=status:pending",
      icon: Clock,
      text: `${count(pending.items.length, pending.hasMore)} pending`,
    },
    month.missingRates > 0 && {
      href: "/settings",
      icon: AlertCircle,
      text: "Some amounts have no exchange rate yet — totals leave them out",
    },
  ].filter((a) => a !== false);

  return (
    <>
      <PageHeader
        title={title}
        description={formatDate(today, "long")}
        action={<StreakPill streak={checkin.streak} />}
      />

      <Card className="mb-4 p-5">
        <p className="text-muted text-sm">
          {budgetView.hasAnyBudget ? "Left to spend this month" : "Spent this month"}
        </p>
        <RollingMoney
          minor={budgetView.hasAnyBudget ? budgetView.budget.leftToSpend : month.spending}
          currency={base}
          className={`mt-1 block text-5xl font-semibold tracking-tight ${
            budgetView.hasAnyBudget && budgetView.budget.leftToSpend < 0n ? "text-negative" : ""
          }`}
        />
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3 text-sm">
          <div>
            <dt className="text-muted">Today</dt>
            <dd className="mt-0.5 font-medium">
              <Money minor={day.spending} currency={base} />
            </dd>
          </div>
          {budgetView.hasAnyBudget && (
            <div>
              <dt className="text-muted">Spent this month</dt>
              <dd className="mt-0.5 font-medium">
                <Money minor={month.spending} currency={base} />
              </dd>
            </div>
          )}
          <div>
            <dt className="text-muted">Income this month</dt>
            <dd className="mt-0.5 font-medium">
              <Money minor={month.income} currency={base} colored />
            </dd>
          </div>
        </dl>
      </Card>

      {attention.length > 0 && (
        <ul className="mb-6 flex flex-col gap-2" aria-label="Needs attention">
          {attention.map((a) => (
            <li key={a.href + a.text}>
              <Link
                href={a.href}
                className="rounded-card border-border bg-surface hover:bg-elevated flex items-center gap-3 border px-4 py-3 text-sm transition-colors"
              >
                <a.icon className="text-warning size-4 shrink-0" aria-hidden />
                <span className="flex-1">{a.text}</span>
                <ChevronRight className="text-muted size-4" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Section title="Entries">
        <TransactionList
          items={todays.items}
          empty={
            <EmptyState
              icon={Receipt}
              title="Nothing logged today"
              description="Tap + and type the amount. It takes a few seconds."
            />
          }
        />
      </Section>

      <CloseDay done={checkin.doneToday} streak={checkin.streak} />
    </>
  );
}

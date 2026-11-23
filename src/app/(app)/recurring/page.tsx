import { PageHeader, Section } from "@/components/app/page-header";
import { CurrencyTag, Money } from "@/components/money";
import { Card } from "@/components/ui/card";
import {
  addDays,
  addMonths,
  endOfMonth,
  formatDate,
  relativeDay,
  startOfMonth,
  todayIn,
  weekdayMon0,
} from "@/lib/dates";
import { requireSession } from "@/server/auth/session";
import { listAccounts } from "@/server/data/accounts";
import { listRecurring, recurringSuggestions, upcoming } from "@/server/data/recurring";
import { RecurringBoard } from "./recurring-board";

export default async function RecurringPage() {
  const { user } = await requireSession();
  const today = todayIn(user.timezone);
  const [items, suggestions, accounts] = await Promise.all([
    listRecurring(),
    recurringSuggestions(today),
    listAccounts({ includeArchived: true }),
  ]);
  const currencyOf = new Map(accounts.map((a) => [a.id, a.currency]));
  const next30 = upcoming(items, today, addDays(today, 30));
  const currencies = [...new Set(next30.map((u) => u.recurring.currency))];

  // Calendar: this month and next, with a dot on each day something is due.
  const months = [startOfMonth(today), addMonths(startOfMonth(today), 1)];
  const inCalendar = upcoming(items, months[0], endOfMonth(months[1]));
  const byDate = new Map<string, typeof inCalendar>();
  for (const u of inCalendar) byDate.set(u.date, [...(byDate.get(u.date) ?? []), u]);

  return (
    <>
      <PageHeader title="Recurring & bills" back={{ href: "/more", label: "More" }} />

      {next30.length > 0 && (
        <>
          <Card className="mb-6 p-5">
            <p className="text-muted text-sm">Next 30 days</p>
            <div className="mt-2 flex flex-col gap-2">
              {currencies.map((currency) => {
                const inCurrency = next30.filter((u) => u.recurring.currency === currency);
                const bills = inCurrency.reduce(
                  (a, u) => (u.recurring.amount < 0n ? a + u.recurring.amount : a),
                  0n,
                );
                const income = inCurrency.reduce(
                  (a, u) => (u.recurring.amount > 0n ? a + u.recurring.amount : a),
                  0n,
                );
                return (
                  <div key={currency} className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                    <CurrencyTag currency={currency} />
                    <span className="text-muted text-sm">
                      Bills{" "}
                      <Money
                        minor={-bills}
                        currency={currency}
                        className="text-text text-lg font-semibold"
                      />
                    </span>
                    {income > 0n && (
                      <span className="text-muted text-sm">
                        Income{" "}
                        <Money
                          minor={income}
                          currency={currency}
                          className="text-positive text-lg font-semibold"
                        />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          <Section title="Calendar">
            <div className="grid gap-4 sm:grid-cols-2">
              {months.map((month) => {
                const days = Number(endOfMonth(month).slice(8));
                return (
                  <Card key={month} className="p-4">
                    <h3 className="mb-3 text-sm font-semibold">{formatDate(month, "month")}</h3>
                    <div
                      className="grid grid-cols-7 gap-y-1 text-center text-xs"
                      role="grid"
                      aria-label={formatDate(month, "month")}
                    >
                      {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
                        <span key={i} className="text-muted pb-1" aria-hidden>
                          {d}
                        </span>
                      ))}
                      {Array.from({ length: weekdayMon0(month) }, (_, i) => (
                        <span key={`pad-${i}`} />
                      ))}
                      {Array.from({ length: days }, (_, i) => {
                        const date = addDays(month, i);
                        const due = byDate.get(date) ?? [];
                        const label = due.map((u) => u.recurring.name).join(", ");
                        return (
                          <span
                            key={date}
                            role="gridcell"
                            title={label || undefined}
                            aria-label={
                              due.length ? `${formatDate(date, "day")}: ${label}` : undefined
                            }
                            className={`num relative mx-auto grid size-8 place-items-center rounded-full ${
                              date === today
                                ? "bg-accent-solid font-semibold text-white"
                                : date < today
                                  ? "text-muted/60"
                                  : ""
                            }`}
                          >
                            {i + 1}
                            {due.length > 0 && (
                              <span
                                className={`absolute bottom-0.5 size-1.5 rounded-full ${
                                  due.some((u) => u.recurring.amount < 0n)
                                    ? "bg-negative"
                                    : "bg-positive"
                                }`}
                              />
                            )}
                          </span>
                        );
                      })}
                    </div>
                  </Card>
                );
              })}
            </div>
          </Section>

          <Section title="Coming up">
            <Card>
              <ul className="divide-border divide-y">
                {next30.map((u) => (
                  <li
                    key={`${u.recurring.id}-${u.date}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{u.recurring.name}</span>
                      <span className="text-muted text-xs">{relativeDay(u.date, today)}</span>
                    </span>
                    <Money
                      minor={u.recurring.amount}
                      currency={u.recurring.currency}
                      colored
                      sign={u.recurring.amount > 0n ? "always" : "auto"}
                      className="font-medium"
                    />
                  </li>
                ))}
              </ul>
            </Card>
          </Section>
        </>
      )}

      <RecurringBoard
        items={items}
        suggestions={suggestions.map((s) => ({
          ...s,
          currency: currencyOf.get(s.accountId) ?? "USD",
        }))}
      />
    </>
  );
}

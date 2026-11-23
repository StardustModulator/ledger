import { eq } from "drizzle-orm";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Money } from "@/components/money";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getDb, schema } from "@/db";
import { UNCATEGORIZED } from "@/lib/budget";
import { addMonths, formatDate, isISODate, startOfMonth, todayIn } from "@/lib/dates";
import { requireSession } from "@/server/auth/session";
import { loadBudget } from "@/server/data/budget";
import { BudgetBoard } from "./budget-board";

export default async function BudgetPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const { user } = await requireSession();
  const today = todayIn(user.timezone);
  const { m } = await searchParams;
  const month = m && isISODate(`${m}-01`) ? `${m}-01` : startOfMonth(today);
  const db = await getDb();
  const [view, rollovers, previous] = await Promise.all([
    loadBudget(month, user.baseCurrency),
    db.select({ id: schema.category.id, rollover: schema.category.rollover }).from(schema.category),
    db
      .select({ id: schema.budgetMonth.id })
      .from(schema.budgetMonth)
      .where(eq(schema.budgetMonth.month, addMonths(month, -1)))
      .limit(1),
  ]);
  const { budget, currency } = view;
  const rolloverOf = new Map(rollovers.map((r) => [r.id, r.rollover]));
  const groups = view.groups
    .map((g) => ({
      id: g.id,
      name: g.name,
      categories: g.categories
        // Archived categories stay visible only while they still hold or spent money.
        .filter((c) => {
          const row = budget.rows.get(c.id);
          return row && (!c.isArchived || row.available !== 0n || row.activity !== 0n);
        })
        .map((c) => ({
          id: c.id,
          name: c.name,
          rollover: rolloverOf.get(c.id) ?? true,
          row: budget.rows.get(c.id)!,
        })),
    }))
    .filter((g) => g.categories.length > 0);
  const zeroBased = user.budgetMode === "zero_based";
  const link = (delta: number) => `/budget?m=${addMonths(month, delta).slice(0, 7)}`;
  const nav = buttonVariants({ variant: "ghost", size: "icon" });

  return (
    <>
      <PageHeader
        title="Budget"
        action={
          <nav aria-label="Month" className="flex items-center gap-1">
            <Link href={link(-1)} aria-label="Previous month" className={nav}>
              <ChevronLeft />
            </Link>
            <span className="num min-w-32 text-center text-sm font-medium">
              {formatDate(month, "month")}
            </span>
            <Link href={link(1)} aria-label="Next month" className={nav}>
              <ChevronRight />
            </Link>
          </nav>
        }
      />

      <Card
        className={`mb-4 p-5 ${zeroBased && budget.readyToAssign < 0n ? "border-negative/50" : zeroBased && budget.readyToAssign > 0n ? "border-accent/50" : ""}`}
      >
        {zeroBased ? (
          <>
            <p className="text-muted text-sm">Ready to assign</p>
            <Money
              minor={budget.readyToAssign}
              currency={currency}
              className={`mt-1 block text-4xl font-semibold tracking-tight ${budget.readyToAssign < 0n ? "text-negative" : ""}`}
            />
            <p className="text-muted mt-2 text-sm">
              {budget.readyToAssign > 0n
                ? "Give every dollar a job: tap a category to assign money to it."
                : budget.readyToAssign < 0n
                  ? "You've assigned more than you have. Take some back from a category."
                  : "Every dollar has a job."}
            </p>
          </>
        ) : (
          <>
            <p className="text-muted text-sm">Left to spend this month</p>
            <Money
              minor={budget.leftToSpend}
              currency={currency}
              className={`mt-1 block text-4xl font-semibold tracking-tight ${budget.leftToSpend < 0n ? "text-negative" : ""}`}
            />
            <p className="text-muted mt-2 text-sm">
              Spent <Money minor={budget.totalSpent} currency={currency} /> · limits total{" "}
              <Money minor={budget.totalAssigned} currency={currency} />
            </p>
          </>
        )}
        {view.missingRates > 0 && (
          <p className="text-warning mt-2 text-xs">
            Some amounts are left out because no exchange rate is known yet.
          </p>
        )}
      </Card>

      <BudgetBoard
        month={month}
        mode={user.budgetMode}
        currency={currency}
        groups={groups}
        uncategorized={budget.rows.get(UNCATEGORIZED) ?? null}
        canCopy={previous.length > 0 && budget.totalAssigned === 0n}
      />
    </>
  );
}

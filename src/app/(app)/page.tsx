import { Landmark, Plus, Receipt } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader, Section } from "@/components/app/page-header";
import { CurrencyTag, Money } from "@/components/money";
import { AddButton } from "@/components/tx/add-button";
import { TransactionList } from "@/components/tx/transaction-list";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDate, todayIn } from "@/lib/dates";
import { emptyFilter } from "@/lib/filter";
import { sum } from "@/lib/money";
import { requireSession } from "@/server/auth/session";
import { listAccounts } from "@/server/data/accounts";
import { listTransactions } from "@/server/data/transactions";

export default async function TodayPage() {
  const { user } = await requireSession();
  const today = todayIn(user.timezone);
  const [accounts, recent] = await Promise.all([
    listAccounts(),
    listTransactions(emptyFilter(), { limit: 8 }),
  ]);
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

  const currencies = [...new Set(accounts.map((a) => a.currency))];
  return (
    <>
      <PageHeader title={title} description={formatDate(today, "long")} />
      <div className="mb-8 grid gap-3 sm:grid-cols-2">
        {currencies.map((currency) => (
          <Card key={currency} className="p-5">
            <div className="text-muted flex items-center gap-2 text-sm">
              Across accounts <CurrencyTag currency={currency} />
            </div>
            <Money
              minor={sum(accounts.filter((a) => a.currency === currency).map((a) => a.balance))}
              currency={currency}
              className="mt-1 block text-3xl font-semibold tracking-tight"
            />
          </Card>
        ))}
      </div>
      <Section title="Recent">
        <TransactionList
          items={recent.items}
          empty={
            <EmptyState
              icon={Receipt}
              title="Nothing recorded yet"
              description="Log your first expense — it takes a few seconds."
              action={<AddButton label="Add transaction" />}
            />
          }
        />
      </Section>
    </>
  );
}

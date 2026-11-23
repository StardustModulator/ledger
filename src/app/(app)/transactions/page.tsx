import { Receipt, SearchX } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { AddButton } from "@/components/tx/add-button";
import { SearchBar } from "@/components/tx/search-bar";
import { TransactionList } from "@/components/tx/transaction-list";
import { buttonVariants } from "@/components/ui/button";
import { todayIn } from "@/lib/dates";
import { isEmptyFilter, parseFilter } from "@/lib/filter";
import { requireSession } from "@/server/auth/session";
import { listTransactions } from "@/server/data/transactions";

const PAGE = 100;

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; n?: string }>;
}) {
  const { user } = await requireSession();
  const { q = "", n } = await searchParams;
  const limit = Math.min(Math.max(Number(n) || PAGE, PAGE), 2000);
  const filter = parseFilter(q, todayIn(user.timezone));
  const { items, hasMore } = await listTransactions(filter, { limit });
  const more = new URLSearchParams({ ...(q ? { q } : {}), n: String(limit + PAGE) });

  return (
    <>
      <PageHeader title="Transactions" action={<AddButton />} />
      <SearchBar />
      <h2 className="sr-only">Entries</h2>
      <TransactionList
        items={items}
        empty={
          isEmptyFilter(filter) ? (
            <EmptyState
              icon={Receipt}
              title="No transactions yet"
              description="Everything you spend, earn or move between accounts will show up here."
              action={<AddButton label="Add your first transaction" />}
            />
          ) : (
            <EmptyState
              icon={SearchX}
              title="Nothing matches"
              description="Try fewer words, or remove a filter."
            />
          )
        }
      />
      {hasMore && (
        <div className="mt-4 flex justify-center">
          <Link
            href={`/transactions?${more}`}
            scroll={false}
            className={buttonVariants({ variant: "secondary" })}
          >
            Show more
          </Link>
        </div>
      )}
    </>
  );
}

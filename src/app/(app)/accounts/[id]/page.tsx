import { Pencil, Receipt } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { CurrencyTag, Money } from "@/components/money";
import { AddButton } from "@/components/tx/add-button";
import { TransactionList } from "@/components/tx/transaction-list";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ACCOUNT_TYPE_LABELS } from "@/lib/account-types";
import { formatDate, todayIn } from "@/lib/dates";
import { emptyFilter } from "@/lib/filter";
import { percent } from "@/lib/money";
import { requireSession } from "@/server/auth/session";
import { getAccount } from "@/server/data/accounts";
import { lastReconciliation } from "@/server/data/reconcile";
import { listTransactions } from "@/server/data/transactions";
import { Reconcile } from "./reconcile";

const PAGE = 100;

export default async function AccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ n?: string }>;
}) {
  const { user } = await requireSession();
  const { id } = await params;
  const account = await getAccount(id);
  if (!account) notFound();
  const limit = Math.min(Math.max(Number((await searchParams).n) || PAGE, PAGE), 2000);
  const [{ items, hasMore }, reconciled] = await Promise.all([
    listTransactions({ ...emptyFilter(), accountId: id }, { limit }),
    lastReconciliation(id),
  ]);
  const pending = account.balance - account.clearedBalance;
  const owed = account.balance < 0n ? -account.balance : 0n;
  const utilisation =
    account.type === "credit_card" && account.creditLimit
      ? percent(owed, account.creditLimit)
      : null;

  return (
    <>
      <PageHeader
        title={account.name}
        description={[
          ACCOUNT_TYPE_LABELS[account.type],
          account.institutionName,
          account.last4 ? `••${account.last4}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        back={{ href: "/accounts", label: "Accounts" }}
        action={
          <Link
            href={`/accounts/${id}/edit`}
            aria-label="Edit account"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            <Pencil />
          </Link>
        }
      />

      <Card className="mb-6 p-5">
        <div className="text-muted flex items-center gap-2 text-sm">
          Balance <CurrencyTag currency={account.currency} />
        </div>
        <Money
          minor={account.balance}
          currency={account.currency}
          className={`mt-1 block text-4xl font-semibold tracking-tight ${account.balance < 0n ? "text-negative" : ""}`}
        />
        <dl className="text-muted mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {pending !== 0n && (
            <div className="flex gap-1.5">
              <dt>Pending</dt>
              <dd>
                <Money minor={pending} currency={account.currency} />
              </dd>
            </div>
          )}
          {utilisation !== null && (
            <div className="flex gap-1.5">
              <dt>Utilisation</dt>
              <dd className={`num ${utilisation > 30 ? "text-warning" : ""}`}>{utilisation}%</dd>
            </div>
          )}
          <div className="flex gap-1.5">
            <dt>Reconciled</dt>
            <dd>{reconciled ? formatDate(reconciled.statementDate) : "never"}</dd>
          </div>
        </dl>
        {!account.isArchived && (
          <div className="mt-4 flex flex-wrap gap-2">
            <AddButton accountId={id} label="Add transaction" />
            <Reconcile accountId={id} currency={account.currency} today={todayIn(user.timezone)} />
            <Link
              href={`/import?account=${id}`}
              className={buttonVariants({ variant: "secondary" })}
            >
              Import statement
            </Link>
          </div>
        )}
      </Card>

      <TransactionList
        items={items}
        showAccount={false}
        empty={
          <EmptyState
            icon={Receipt}
            title="No transactions in this account"
            description="Record the first one and the running balance starts from there."
          />
        }
      />
      {hasMore && (
        <div className="mt-4 flex justify-center">
          <Link
            href={`/accounts/${id}?n=${limit + PAGE}`}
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

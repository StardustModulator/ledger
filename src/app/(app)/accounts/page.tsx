import { Landmark, Plus } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader, Section } from "@/components/app/page-header";
import { CurrencyTag, Money } from "@/components/money";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ACCOUNT_TYPE_LABELS, COUNTRY_LABELS } from "@/lib/account-types";
import { sum } from "@/lib/money";
import { requireSession } from "@/server/auth/session";
import { listAccounts, type AccountView } from "@/server/data/accounts";

function AccountRow({ account }: { account: AccountView }) {
  return (
    <li>
      <Link
        href={`/accounts/${account.id}`}
        className="hover:bg-elevated flex items-center gap-3 px-4 py-3 transition-colors"
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 font-medium">
            <span className="truncate">{account.name}</span>
            {account.isArchived && <span className="text-muted text-xs">archived</span>}
          </span>
          <span className="text-muted mt-0.5 block truncate text-xs">
            {ACCOUNT_TYPE_LABELS[account.type]}
            {account.institutionName ? ` · ${account.institutionName}` : ""}
            {account.last4 ? ` · ••${account.last4}` : ""}
          </span>
        </span>
        <Money
          minor={account.balance}
          currency={account.currency}
          className={account.balance < 0n ? "text-negative font-medium" : "font-medium"}
        />
      </Link>
    </li>
  );
}

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ archived?: string }>;
}) {
  await requireSession();
  const showArchived = (await searchParams).archived === "1";
  const accounts = await listAccounts({ includeArchived: showArchived });
  const addLink = (
    <Link href="/accounts/new" className={buttonVariants()}>
      <Plus /> Add account
    </Link>
  );

  if (accounts.length === 0 && !showArchived) {
    return (
      <>
        <PageHeader title="Accounts" back={{ href: "/more", label: "More" }} />
        <EmptyState
          icon={Landmark}
          title="Add your first account"
          description="Start with the bank account or cash you use most. Only a nickname and the last 4 digits are stored — never a password or full number."
          action={addLink}
        />
        <p className="mt-4 text-center text-sm">
          <Link
            href="/accounts?archived=1"
            className="text-accent-text underline-offset-4 hover:underline"
          >
            Show archived accounts
          </Link>
        </p>
      </>
    );
  }

  const countries = [...new Set(accounts.map((a) => a.country))].sort((a, b) =>
    a === "US" ? -1 : b === "US" ? 1 : a.localeCompare(b),
  );

  return (
    <>
      <PageHeader title="Accounts" action={addLink} back={{ href: "/more", label: "More" }} />
      {countries.map((country) => {
        const inCountry = accounts.filter((a) => a.country === country);
        const currencies = [...new Set(inCountry.map((a) => a.currency))];
        return (
          <Section key={country} title={COUNTRY_LABELS[country] ?? "Other"}>
            <Card className="overflow-hidden">
              <ul className="divide-border divide-y">
                {inCountry.map((a) => (
                  <AccountRow key={a.id} account={a} />
                ))}
              </ul>
              <div className="border-border bg-elevated/50 flex flex-wrap items-center justify-end gap-x-4 gap-y-1 border-t px-4 py-2.5 text-sm">
                <span className="text-muted mr-auto">Total</span>
                {currencies.map((currency) => (
                  <span key={currency} className="flex items-center gap-2">
                    <CurrencyTag currency={currency} />
                    <Money
                      minor={sum(
                        inCountry
                          .filter((a) => a.currency === currency && !a.isArchived)
                          .map((a) => a.balance),
                      )}
                      currency={currency}
                      className="font-semibold"
                    />
                  </span>
                ))}
              </div>
            </Card>
          </Section>
        );
      })}
      <p className="text-center text-sm">
        <Link
          href={showArchived ? "/accounts" : "/accounts?archived=1"}
          className="text-accent-text underline-offset-4 hover:underline"
        >
          {showArchived ? "Hide archived accounts" : "Show archived accounts"}
        </Link>
      </p>
    </>
  );
}

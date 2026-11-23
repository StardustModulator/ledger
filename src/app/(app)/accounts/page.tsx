import { Landmark, Plus } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader, Section } from "@/components/app/page-header";
import { CurrencyTag, Money } from "@/components/money";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ACCOUNT_TYPE_LABELS, COUNTRY_LABELS } from "@/lib/account-types";
import { todayIn } from "@/lib/dates";
import { sum } from "@/lib/money";
import { netWorth } from "@/lib/networth";
import { requireSession } from "@/server/auth/session";
import { listAccounts, type AccountView } from "@/server/data/accounts";
import { loadRateBook } from "@/server/data/fx";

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
  searchParams: Promise<{ archived?: string; in?: string }>;
}) {
  const { user } = await requireSession();
  const params = await searchParams;
  const showArchived = params.archived === "1";
  const [accounts, book] = await Promise.all([
    listAccounts({ includeArchived: showArchived }),
    loadRateBook(),
  ]);
  const today = todayIn(user.timezone);
  const viewIn = params.in === "INR" || params.in === "USD" ? params.in : user.baseCurrency;
  const worth = netWorth(
    accounts
      .filter((a) => !a.isArchived)
      .map((a) => ({ currency: a.currency, country: a.country, balance: a.balance })),
    book,
    viewIn,
    today,
  );
  const viewOptions = [...new Set([user.baseCurrency, "USD", "INR"])];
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

      <Card className="mb-8 p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted text-sm">Net worth</p>
          <nav
            aria-label="Show net worth in"
            className="bg-elevated flex gap-1 rounded-lg p-1 text-xs font-medium"
          >
            {viewOptions.map((c) => (
              <Link
                key={c}
                href={`/accounts?in=${c}${showArchived ? "&archived=1" : ""}`}
                aria-current={c === viewIn ? "true" : undefined}
                className={`rounded-md px-2.5 py-1 ${c === viewIn ? "bg-surface text-text shadow-sm" : "text-muted"}`}
              >
                {c}
              </Link>
            ))}
          </nav>
        </div>
        <Money
          minor={worth.net}
          currency={viewIn}
          className={`mt-1 block text-4xl font-semibold tracking-tight ${worth.net < 0n ? "text-negative" : ""}`}
        />
        <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div>
            <dt className="text-muted">Assets</dt>
            <dd className="font-medium">
              <Money minor={worth.assets} currency={viewIn} />
            </dd>
          </div>
          <div>
            <dt className="text-muted">Liabilities</dt>
            <dd className="font-medium">
              <Money minor={worth.liabilities} currency={viewIn} />
            </dd>
          </div>
          {worth.byCurrency.map((c) => (
            <div key={c.currency}>
              <dt className="text-muted flex items-center gap-1.5">
                Held in <CurrencyTag currency={c.currency} />
              </dt>
              <dd className="font-medium">
                <Money minor={c.net} currency={c.currency} />
              </dd>
            </div>
          ))}
        </dl>
        {worth.missingRates > 0 && (
          <p className="text-warning mt-3 text-xs">
            {worth.missingRates} account{worth.missingRates === 1 ? " is" : "s are"} left out: no
            exchange rate yet.{" "}
            <Link href="/settings/currency" className="underline underline-offset-2">
              Fetch rates
            </Link>
          </p>
        )}
      </Card>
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

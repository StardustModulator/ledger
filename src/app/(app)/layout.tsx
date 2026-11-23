import { cookies } from "next/headers";
import { AppShell } from "@/components/app/app-shell";
import { AutoLock } from "@/components/app/auto-lock";
import { CommandPalette } from "@/components/app/command-palette";
import { LedgerDataProvider } from "@/components/app/ledger-data";
import { OfflineSync } from "@/components/app/offline-sync";
import { ReauthProvider } from "@/components/app/reauth";
import { RegisterServiceWorker } from "@/components/app/register-sw";
import { AddTransactionProvider } from "@/components/tx/add-transaction";
import { Toaster } from "@/components/ui/toast";
import { todayIn } from "@/lib/dates";
import { requireSession } from "@/server/auth/session";
import { listAccounts } from "@/server/data/accounts";
import { listCategoryTree } from "@/server/data/categories";
import { listPayees, listTags } from "@/server/data/payees";
import { quickSuggestions } from "@/server/data/suggest";
import { env } from "@/server/env";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireSession();
  const [jar, accounts, groups, payees, tags, suggestions] = await Promise.all([
    cookies(),
    listAccounts(),
    listCategoryTree(),
    listPayees(),
    listTags(),
    quickSuggestions(user.timezone),
  ]);
  const unlockPath = env().UNLOCK_PATH;
  return (
    <ReauthProvider>
      <LedgerDataProvider
        value={{
          accounts: accounts.map((a) => ({
            id: a.id,
            name: a.name,
            currency: a.currency,
            type: a.type,
            aliases: a.aliases,
          })),
          suggestions,
          groups: groups.map((g) => ({
            id: g.id,
            name: g.name,
            isIncome: g.isIncome,
            categories: g.categories.map((c) => ({ id: c.id, name: c.name })),
          })),
          payees: payees
            .slice(0, 300)
            .map((p) => ({ name: p.name, defaultCategoryId: p.defaultCategoryId })),
          tags,
          today: todayIn(user.timezone),
          baseCurrency: user.baseCurrency,
        }}
      >
        <AddTransactionProvider>
          <AutoLock idleMinutes={user.idleTimeoutMinutes} unlockPath={unlockPath} />
          <AppShell privacy={jar.get("privacy")?.value === "on"} unlockPath={unlockPath}>
            <OfflineSync />
            {children}
          </AppShell>
          <CommandPalette />
          <Toaster />
          <RegisterServiceWorker />
        </AddTransactionProvider>
      </LedgerDataProvider>
    </ReauthProvider>
  );
}

import { PageHeader, Section } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { requireSession } from "@/server/auth/session";
import { listAccounts } from "@/server/data/accounts";
import { listImportBatches, listImportProfiles } from "@/server/data/import";
import { ImportWizard } from "./import-wizard";
import { UndoBatch } from "./undo-batch";

export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<{ account?: string }>;
}) {
  const { user } = await requireSession();
  const [{ account }, batches, profiles, accounts] = await Promise.all([
    searchParams,
    listImportBatches(10),
    listImportProfiles(),
    listAccounts({ includeArchived: true }),
  ]);
  const nameOf = new Map(accounts.map((a) => [a.id, a.name]));
  const fmt = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: user.timezone,
  });

  return (
    <>
      <PageHeader
        title="Import a statement"
        description="No bank passwords, ever: download the statement from your bank and bring the file here."
        back={{ href: "/more", label: "More" }}
      />
      <ImportWizard
        defaultAccountId={accounts.some((a) => a.id === account) ? account : undefined}
        savedProfiles={profiles}
      />

      {batches.length > 0 && (
        <div className="mt-8">
          <Section title="Recent imports">
            <Card>
              <ul className="divide-border divide-y text-sm">
                {batches.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <span className={b.undoneAt ? "text-muted line-through" : ""}>
                      <span className="font-medium">{nameOf.get(b.accountId) ?? "Account"}</span> ·{" "}
                      {b.rowCount} rows · {b.source.toUpperCase()}
                      <span className="text-muted block text-xs">{fmt.format(b.createdAt)}</span>
                    </span>
                    {b.undoneAt ? (
                      <span className="text-muted text-xs">undone</span>
                    ) : (
                      <UndoBatch batchId={b.id} />
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          </Section>
        </div>
      )}
    </>
  );
}

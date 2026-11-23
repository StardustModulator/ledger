import { notFound } from "next/navigation";
import { PageHeader, Section } from "@/components/app/page-header";
import { Money } from "@/components/money";
import { Card } from "@/components/ui/card";
import { formatDate } from "@/lib/dates";
import { requireSession } from "@/server/auth/session";
import { listReceipts } from "@/server/data/receipts";
import { getTransaction, transactionHistory, transferRateLabel } from "@/server/data/transactions";
import { DetailForm } from "./detail-form";
import { Receipts } from "./receipts";

const HISTORY_LABELS: Record<string, string> = {
  "transaction.created": "Created",
  "transaction.updated": "Edited",
  "transaction.deleted": "Deleted",
  "transfer.created": "Transfer created",
  "transfer.updated": "Transfer edited",
};

export default async function TransactionPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireSession();
  const { id } = await params;
  const tx = await getTransaction(id);
  if (!tx) notFound();
  const [history, receipts] = await Promise.all([
    transactionHistory(tx.id, tx.transferGroupId),
    listReceipts(tx.id),
  ]);
  const rate = transferRateLabel(tx);
  const fmt = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: user.timezone,
  });

  return (
    <>
      <PageHeader
        title={tx.payee ?? (tx.isTransfer ? "Transfer" : "Transaction")}
        description={formatDate(tx.date, "long")}
        back={{ href: "/transactions", label: "Transactions" }}
      />
      <Card className="mb-6 p-5">
        <p className="text-muted text-sm">{tx.accountName}</p>
        <Money
          minor={tx.amount}
          currency={tx.currency}
          colored={!tx.isTransfer}
          sign={tx.amount > 0n ? "always" : "auto"}
          className="mt-1 block text-4xl font-semibold tracking-tight"
        />
        {tx.counterpart && (
          <p className="text-muted mt-2 text-sm">
            {tx.amount < 0n ? "To" : "From"} {tx.counterpart.accountName}
            {tx.counterpart.currency !== tx.currency && (
              <>
                {" · "}
                <Money
                  minor={tx.counterpart.amount}
                  currency={tx.counterpart.currency}
                  sign="never"
                />
              </>
            )}
            {rate && <span className="num"> · {rate}</span>}
          </p>
        )}
      </Card>

      <Section title="Details">
        <Card className="p-5">
          <DetailForm tx={tx} />
        </Card>
      </Section>

      {!tx.isTransfer && (
        <Section title="Receipts">
          <Card className="p-5">
            <Receipts
              transactionId={tx.id}
              items={receipts.map((r) => ({ id: r.id, mime: r.mime, hasThumb: r.hasThumb }))}
            />
          </Card>
        </Section>
      )}

      <Section title="History">
        <Card>
          <ul className="divide-border divide-y text-sm">
            {history.map((h, i) => (
              <li key={i} className="flex items-center justify-between gap-4 px-4 py-2.5">
                <span>
                  {HISTORY_LABELS[h.action] ?? h.action}
                  {h.meta && "fields" in h.meta && (
                    <span className="text-muted">
                      {" · "}
                      {String(h.meta.fields)
                        .replace(/,?details$/, "")
                        .replace(/,/g, ", ") || "details"}
                    </span>
                  )}
                </span>
                <span className="num text-muted shrink-0">{fmt.format(h.at)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </Section>
    </>
  );
}

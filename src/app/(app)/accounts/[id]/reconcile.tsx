"use client";

import { CheckCircle2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormError } from "@/components/auth/auth-frame";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { reconcileAction } from "../../transactions/actions";

type Outcome = { matched: boolean; difference: bigint; cleared: bigint; updated: number };

/** Enter the bank's statement balance; the app shows the difference or locks the period. */
export function Reconcile({
  accountId,
  currency,
  today,
}: {
  accountId: string;
  currency: string;
  today: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [balance, setBalance] = useState("");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          setOutcome(null);
          setError(null);
          setOpen(true);
        }}
      >
        Reconcile
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Reconcile with your bank"
          description="Enter the closing balance from your statement or banking app. Pending transactions are left out."
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              startTransition(async () => {
                const res = await reconcileAction(accountId, date, balance);
                if (!res.ok) return setError(res.error);
                setOutcome({
                  matched: res.matched,
                  difference: BigInt(res.difference),
                  cleared: BigInt(res.cleared),
                  updated: res.updated,
                });
                if (res.matched) router.refresh();
              });
            }}
          >
            <div className="grid grid-cols-2 gap-4">
              <Field label="Statement date" htmlFor="rec-date">
                <Input
                  id="rec-date"
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </Field>
              <Field label="Statement balance" htmlFor="rec-balance">
                <Input
                  id="rec-balance"
                  inputMode="decimal"
                  required
                  placeholder="0.00"
                  autoComplete="off"
                  value={balance}
                  onChange={(e) => setBalance(e.target.value)}
                  className="num"
                />
              </Field>
            </div>

            {outcome?.matched && (
              <p
                role="status"
                className="rounded-card bg-positive/10 text-positive flex items-start gap-2 p-3 text-sm"
              >
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                Balanced. {outcome.updated} transaction{outcome.updated === 1 ? "" : "s"} locked as
                reconciled.
              </p>
            )}
            {outcome && !outcome.matched && (
              <div role="status" className="rounded-card bg-warning/10 p-3 text-sm">
                <p className="text-warning font-medium">
                  Off by <Money minor={outcome.difference} currency={currency} sign="never" />
                </p>
                <p className="text-muted mt-1">
                  Ledger shows <Money minor={outcome.cleared} currency={currency} /> cleared up to
                  that date.{" "}
                  {outcome.difference > 0n
                    ? "The bank has more: look for missing income, or a payment recorded twice."
                    : "The bank has less: look for a missing payment or fee, or a pending item that has already cleared."}
                </p>
              </div>
            )}
            <FormError message={error} />
            <Button type="submit" size="lg" disabled={pending}>
              {outcome && !outcome.matched ? "Check again" : "Compare"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

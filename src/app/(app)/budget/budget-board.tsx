"use client";

import { ArrowRightLeft, Repeat } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormError } from "@/components/auth/auth-frame";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Segmented, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { budgetStatus, budgetUsed, type BudgetRow, type BudgetStatus } from "@/lib/budget";
import { cn } from "@/lib/cn";
import { currencyInfo, toDecimalString } from "@/lib/money";
import {
  assignAction,
  budgetModeAction,
  copyLastMonthAction,
  moveAction,
  rolloverAction,
} from "./actions";

export type BoardGroup = {
  id: string;
  name: string;
  categories: { id: string; name: string; rollover: boolean; row: BudgetRow }[];
};

const BAR: Record<BudgetStatus, string> = {
  none: "bg-border",
  ok: "bg-positive",
  close: "bg-warning",
  over: "bg-negative",
};
const STATUS_TEXT: Record<BudgetStatus, string> = {
  none: "",
  ok: "On track",
  close: "Close to the limit",
  over: "Over budget",
};

type Result = { ok: boolean; error?: string; undoId?: string };

export function BudgetBoard({
  month,
  mode,
  currency,
  groups,
  uncategorized,
  canCopy,
}: {
  month: string;
  mode: "zero_based" | "limits";
  currency: string;
  groups: BoardGroup[];
  uncategorized: BudgetRow | null;
  canCopy: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<BoardGroup["categories"][number] | null>(null);
  const [amount, setAmount] = useState("");
  const [moveTo, setMoveTo] = useState("");
  const [moveAmount, setMoveAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const symbol = currencyInfo(currency).symbol.trim();

  const run = (action: () => Promise<Result>, message: string, close = true) =>
    startTransition(async () => {
      setError(null);
      const res = await action();
      if (!res.ok) return setError(res.error ?? "Something went wrong");
      toast(message, { undoId: res.undoId });
      if (close) setEditing(null);
      router.refresh();
    });

  const open = (c: BoardGroup["categories"][number]) => {
    setError(null);
    setAmount(c.row.assigned === 0n ? "" : toDecimalString(c.row.assigned, currency));
    setMoveTo("");
    setMoveAmount("");
    setEditing(c);
  };

  const all = groups.flatMap((g) => g.categories);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="w-64 max-w-full">
          <Segmented
            name="budget-mode"
            label="Budget style"
            value={mode}
            onChange={(v) =>
              run(
                () => budgetModeAction(v),
                v === "zero_based" ? "Every dollar gets a job" : "Simple spending limits",
                false,
              )
            }
            options={[
              { value: "zero_based", label: "Zero-based" },
              { value: "limits", label: "Limits" },
            ]}
          />
        </div>
        {canCopy && (
          <Button
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={() =>
              run(() => copyLastMonthAction(month), "Copied last month's budget", false)
            }
          >
            <Repeat /> Copy last month
          </Button>
        )}
      </div>

      {uncategorized && uncategorized.activity !== 0n && (
        <Link
          href={`/transactions?q=${encodeURIComponent(`is:uncategorized date:${month.slice(0, 7)}`)}`}
          className="rounded-card border-warning/40 bg-warning/10 mb-4 flex items-center justify-between gap-3 border px-4 py-3 text-sm"
        >
          <span>
            <span className="text-warning font-medium">Uncategorised spending</span>
            <span className="text-muted block">
              Give these a category so the budget is accurate.
            </span>
          </span>
          <Money minor={-uncategorized.activity} currency={currency} className="font-semibold" />
        </Link>
      )}

      <div className="flex flex-col gap-4">
        {groups.map((g) => (
          <Card key={g.id} className="overflow-hidden">
            <h2 className="border-border bg-elevated/50 border-b px-4 py-2.5 text-sm font-semibold">
              {g.name}
            </h2>
            <ul className="divide-border divide-y">
              {g.categories.map((c) => {
                const status = budgetStatus(c.row);
                const budget = c.row.assigned + c.row.carriedIn;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => open(c)}
                      className="hover:bg-elevated block w-full px-4 py-3 text-left transition-colors"
                    >
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="truncate font-medium">{c.name}</span>
                        <Money
                          minor={c.row.available}
                          currency={currency}
                          className={cn(
                            "font-semibold",
                            c.row.available < 0n
                              ? "text-negative"
                              : c.row.available === 0n
                                ? "text-muted"
                                : "",
                          )}
                        />
                      </span>
                      <span
                        className="bg-border mt-2 block h-1.5 overflow-hidden rounded-full"
                        role="progressbar"
                        aria-label={`${c.name} budget used`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(budgetUsed(c.row))}
                      >
                        <span
                          className={cn(
                            "block h-full rounded-full transition-[width] duration-300",
                            BAR[status],
                          )}
                          style={{ width: `${budgetUsed(c.row)}%` }}
                        />
                      </span>
                      <span className="text-muted mt-1.5 flex justify-between gap-3 text-xs">
                        <span>
                          <Money minor={-c.row.activity} currency={currency} /> of{" "}
                          <Money minor={budget} currency={currency} trimZeros />
                          {c.row.carriedIn !== 0n && (
                            <span>
                              {" "}
                              (incl.{" "}
                              <Money
                                minor={c.row.carriedIn}
                                currency={currency}
                                sign="always"
                              />{" "}
                              rolled over)
                            </span>
                          )}
                        </span>
                        {status !== "none" && status !== "ok" && (
                          <span className={status === "over" ? "text-negative" : "text-warning"}>
                            {STATUS_TEXT[status]}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
      </div>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent
          title={editing?.name ?? ""}
          description={
            mode === "zero_based"
              ? "How much of your money is for this, this month?"
              : "Your spending limit for this month."
          }
        >
          {editing && (
            <div className="flex flex-col gap-5">
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(() => assignAction(month, editing.id, amount), "Budget updated");
                }}
              >
                <Field
                  label={`${mode === "zero_based" ? "Assigned" : "Limit"} (${symbol})`}
                  htmlFor="budget-amount"
                >
                  <Input
                    id="budget-amount"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0.00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="num h-14 text-2xl font-semibold"
                  />
                </Field>
                <dl className="text-muted grid grid-cols-3 gap-2 text-center text-xs">
                  {[
                    ["Rolled over", editing.row.carriedIn],
                    ["Spent", -editing.row.activity],
                    ["Available", editing.row.available],
                  ].map(([label, value]) => (
                    <div key={label as string} className="bg-elevated rounded-lg py-2">
                      <dt>{label as string}</dt>
                      <dd className="text-text mt-0.5 text-sm font-medium">
                        <Money minor={value as bigint} currency={currency} />
                      </dd>
                    </div>
                  ))}
                </dl>
                <Button type="submit" size="lg" disabled={pending}>
                  Save
                </Button>
              </form>

              {editing.row.assigned > 0n && (
                <form
                  className="border-border flex flex-col gap-3 border-t pt-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(() => moveAction(month, editing.id, moveTo, moveAmount), "Money moved");
                  }}
                >
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <ArrowRightLeft className="text-accent-text size-4" /> Move money to another
                    category
                  </p>
                  <div className="grid grid-cols-[1fr_7rem] gap-2">
                    <Select
                      aria-label="Move to category"
                      value={moveTo}
                      onChange={(e) => setMoveTo(e.target.value)}
                      required
                    >
                      <option value="" disabled>
                        Choose category
                      </option>
                      {all
                        .filter((c) => c.id !== editing.id)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </Select>
                    <Input
                      aria-label="Amount to move"
                      inputMode="decimal"
                      placeholder="0.00"
                      required
                      value={moveAmount}
                      onChange={(e) => setMoveAmount(e.target.value)}
                      className="num text-right"
                    />
                  </div>
                  <Button type="submit" variant="secondary" disabled={pending}>
                    Move
                  </Button>
                </form>
              )}

              <label className="border-border flex items-start gap-3 border-t pt-4 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-5 accent-(--accent)"
                  checked={editing.rollover}
                  disabled={pending}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setEditing({ ...editing, rollover: next });
                    run(
                      () => rolloverAction(editing.id, next),
                      next ? "Rollover on" : "Rollover off",
                      false,
                    );
                  }}
                />
                <span>
                  <span className="font-medium">Roll over to next month</span>
                  <span className="text-muted block">
                    Unused money carries forward; overspending is taken from next month.
                  </span>
                </span>
              </label>
              <FormError message={error} />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

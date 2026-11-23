"use client";

import { Check, Plus, Target } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { useLedgerData } from "@/components/app/ledger-data";
import { FormError } from "@/components/auth/auth-frame";
import { Money } from "@/components/money";
import { CategorySelect } from "@/components/tx/category-select";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { formatDate } from "@/lib/dates";
import { CURRENCIES, toDecimalString } from "@/lib/money";
import type { GoalForm, GoalView } from "@/server/data/goals";
import { achieveGoalAction, deleteGoalAction, saveGoalAction } from "./actions";

const TEMPLATES = ["Emergency fund (3 months)", "Spring tuition", "Winter jacket", "Flight home"];

function Ring({ percent, done }: { percent: number; done: boolean }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative grid size-16 shrink-0 place-items-center">
      <svg viewBox="0 0 64 64" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="32" cy="32" r={r} fill="none" stroke="var(--border)" strokeWidth="6" />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke={done ? "var(--positive)" : "var(--accent)"}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - percent / 100)}
          className="transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      {done ? (
        <Check className="text-positive size-5" aria-hidden />
      ) : (
        <span className="num text-xs font-semibold">{Math.floor(percent)}%</span>
      )}
    </span>
  );
}

const empty = (currency: string): GoalForm => ({
  name: "",
  currency,
  targetAmount: "",
  targetDate: "",
  linkedAccountId: "",
  categoryId: "",
  savedAmount: "",
});

export function GoalsBoard({ goals }: { goals: GoalView[] }) {
  const { accounts, baseCurrency } = useLedgerData();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState<GoalForm>(empty(baseCurrency));
  const [tracking, setTracking] = useState<"manual" | "account" | "category">("manual");
  const set = <K extends keyof GoalForm>(key: K, value: GoalForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const run = (action: () => Promise<{ ok: boolean; error?: string }>, message: string) =>
    startTransition(async () => {
      setError(null);
      const res = await action();
      if (!res.ok) return setError(res.error ?? "Something went wrong");
      setEditingId(undefined);
      toast(message);
      router.refresh();
    });

  function openNew(name = "") {
    setError(null);
    setEditingId(null);
    setTracking("manual");
    setForm({ ...empty(baseCurrency), name });
  }

  function openEdit(g: GoalView) {
    setError(null);
    setEditingId(g.id);
    setTracking(g.source);
    setForm({
      name: g.name,
      currency: g.currency,
      targetAmount: toDecimalString(g.targetAmount, g.currency),
      targetDate: g.targetDate ?? "",
      linkedAccountId: g.linkedAccountId ?? "",
      categoryId: g.categoryId ?? "",
      savedAmount: g.savedAmount === 0n ? "" : toDecimalString(g.savedAmount, g.currency),
    });
  }

  const editing = editingId ? goals.find((g) => g.id === editingId) : undefined;

  return (
    <>
      {goals.length === 0 ? (
        <EmptyState
          icon={Target}
          title="What are you saving for?"
          description="Set a target and a date. You'll see how much to put aside each month."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {TEMPLATES.map((t) => (
                <Button key={t} variant="secondary" size="sm" onClick={() => openNew(t)}>
                  {t}
                </Button>
              ))}
            </div>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {goals.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => openEdit(g)}
              className="rounded-card text-left"
            >
              <Card className="hover:bg-elevated flex h-full items-center gap-4 p-4 transition-colors">
                <Ring percent={g.progress.percent} done={g.achieved || g.progress.reached} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{g.name}</span>
                  <span className="mt-0.5 block text-sm">
                    <Money minor={g.current} currency={g.currency} trimZeros />
                    <span className="text-muted">
                      {" "}
                      of <Money minor={g.targetAmount} currency={g.currency} trimZeros />
                    </span>
                  </span>
                  <span
                    className={`mt-1 block text-xs ${g.progress.overdue ? "text-warning" : "text-muted"}`}
                  >
                    {g.achieved || g.progress.reached ? (
                      "Reached"
                    ) : g.progress.monthlyNeeded !== null ? (
                      <>
                        <Money minor={g.progress.monthlyNeeded} currency={g.currency} /> a month
                        {g.targetDate
                          ? ` · ${g.progress.overdue ? "was due" : "by"} ${formatDate(g.targetDate)}`
                          : ""}
                      </>
                    ) : (
                      <>
                        <Money minor={g.progress.remaining} currency={g.currency} /> to go
                      </>
                    )}
                    {g.sourceName ? ` · ${g.sourceName}` : ""}
                  </span>
                </span>
              </Card>
            </button>
          ))}
          <Button variant="secondary" className="h-auto min-h-24" onClick={() => openNew()}>
            <Plus /> New goal
          </Button>
        </div>
      )}

      <Dialog open={editingId !== undefined} onOpenChange={(o) => !o && setEditingId(undefined)}>
        <DialogContent title={editingId ? "Edit goal" : "New goal"}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () =>
                  saveGoalAction(editingId ?? null, {
                    ...form,
                    linkedAccountId: tracking === "account" ? form.linkedAccountId : "",
                    categoryId: tracking === "category" ? form.categoryId : "",
                  }),
                "Goal saved",
              );
            }}
          >
            <Field label="Name" htmlFor="goal-name">
              <Input
                id="goal-name"
                required
                maxLength={60}
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
              />
            </Field>
            <div className="grid grid-cols-[1fr_7rem] gap-4">
              <Field label="Target amount" htmlFor="goal-target">
                <Input
                  id="goal-target"
                  inputMode="decimal"
                  required
                  autoComplete="off"
                  placeholder="0.00"
                  value={form.targetAmount}
                  onChange={(e) => set("targetAmount", e.target.value)}
                  className="num"
                />
              </Field>
              <Field label="Currency" htmlFor="goal-currency">
                <Select
                  id="goal-currency"
                  value={form.currency}
                  onChange={(e) => set("currency", e.target.value)}
                >
                  {Object.keys(CURRENCIES).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Target date (optional)" htmlFor="goal-date">
              <Input
                id="goal-date"
                type="date"
                value={form.targetDate}
                onChange={(e) => set("targetDate", e.target.value)}
              />
            </Field>
            <Field label="Track progress from" htmlFor="goal-tracking">
              <Select
                id="goal-tracking"
                value={tracking}
                onChange={(e) => setTracking(e.target.value as typeof tracking)}
              >
                <option value="manual">An amount I update myself</option>
                <option value="account">The balance of an account</option>
                <option value="category">Money available in a budget category</option>
              </Select>
            </Field>
            {tracking === "manual" && (
              <Field label="Saved so far" htmlFor="goal-saved">
                <Input
                  id="goal-saved"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  value={form.savedAmount}
                  onChange={(e) => set("savedAmount", e.target.value)}
                  className="num"
                />
              </Field>
            )}
            {tracking === "account" && (
              <Field label="Account" htmlFor="goal-account">
                <Select
                  id="goal-account"
                  required
                  value={form.linkedAccountId}
                  onChange={(e) => set("linkedAccountId", e.target.value)}
                >
                  <option value="" disabled>
                    Choose account
                  </option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.currency}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {tracking === "category" && (
              <Field label="Budget category" htmlFor="goal-category">
                <CategorySelect
                  id="goal-category"
                  kind="expense"
                  value={form.categoryId ?? ""}
                  onChange={(v) => set("categoryId", v)}
                />
              </Field>
            )}
            <FormError message={error} />
            <Button type="submit" size="lg" disabled={pending}>
              Save goal
            </Button>
            {editing && (
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => achieveGoalAction(editing.id, !editing.achieved),
                      editing.achieved ? "Goal reopened" : "Goal reached 🎉",
                    )
                  }
                >
                  {editing.achieved ? "Reopen" : "Mark as reached"}
                </Button>
                <Button
                  variant="danger"
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm(`Delete the goal “${editing.name}”?`))
                      run(() => deleteGoalAction(editing.id), "Goal deleted");
                  }}
                >
                  Delete
                </Button>
              </div>
            )}
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

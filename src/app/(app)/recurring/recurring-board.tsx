"use client";

import { CalendarClock, Plus, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { useLedgerData } from "@/components/app/ledger-data";
import { Section } from "@/components/app/page-header";
import { FormError } from "@/components/auth/auth-frame";
import { Money } from "@/components/money";
import { CategorySelect } from "@/components/tx/category-select";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Segmented, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { relativeDay } from "@/lib/dates";
import { toDecimalString } from "@/lib/money";
import { describeSchedule, SCHEDULE_PRESETS } from "@/lib/rrule";
import type { RecurringForm, RecurringView } from "@/server/data/recurring";
import { saveRecurringAction, stopRecurringAction } from "./actions";

export type SuggestionView = {
  payee: string;
  accountId: string;
  categoryId: string | null;
  amount: bigint;
  currency: string;
  isEstimate: boolean;
  rrule: string;
  nextDate: string;
  occurrences: number;
};

const abs = (n: bigint) => (n < 0n ? -n : n);
const presetFor = (rrule: string, anchor: string) =>
  SCHEDULE_PRESETS.find((p) => p.build(anchor) === rrule)?.id ?? "custom";

export function RecurringBoard({
  items,
  suggestions,
}: {
  items: RecurringView[];
  suggestions: SuggestionView[];
}) {
  const { accounts, today } = useLedgerData();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null | undefined>(undefined);
  const [preset, setPreset] = useState("monthly");
  const [form, setForm] = useState<RecurringForm>({
    name: "",
    kind: "expense",
    accountId: accounts[0]?.id ?? "",
    categoryId: "",
    amount: "",
    isEstimate: false,
    scheduleRrule: "",
    nextDate: today,
    remindDaysBefore: 3,
  });
  const set = <K extends keyof RecurringForm>(key: K, value: RecurringForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  function openNew(from?: SuggestionView) {
    setError(null);
    setEditingId(null);
    setPreset(from ? presetFor(from.rrule, from.nextDate) : "monthly");
    setForm({
      name: from?.payee ?? "",
      kind: from && from.amount > 0n ? "income" : "expense",
      accountId: from?.accountId ?? accounts[0]?.id ?? "",
      categoryId: from?.categoryId ?? "",
      amount: from ? toDecimalString(abs(from.amount), from.currency) : "",
      isEstimate: from?.isEstimate ?? false,
      scheduleRrule: from?.rrule ?? "",
      nextDate: from?.nextDate ?? today,
      remindDaysBefore: 3,
    });
  }

  function openEdit(r: RecurringView) {
    setError(null);
    setEditingId(r.id);
    setPreset(presetFor(r.scheduleRrule, r.nextDate));
    setForm({
      name: r.name,
      kind: r.amount > 0n ? "income" : "expense",
      accountId: r.accountId,
      categoryId: r.categoryId ?? "",
      amount: toDecimalString(abs(r.amount), r.currency),
      isEstimate: r.isEstimate,
      scheduleRrule: r.scheduleRrule,
      nextDate: r.nextDate,
      remindDaysBefore: r.remindDaysBefore,
    });
  }

  function submit() {
    const built =
      SCHEDULE_PRESETS.find((p) => p.id === preset)?.build(form.nextDate) ?? form.scheduleRrule;
    setError(null);
    startTransition(async () => {
      const res = await saveRecurringAction(editingId ?? null, { ...form, scheduleRrule: built });
      if (!res.ok) return setError(res.error);
      setEditingId(undefined);
      toast(editingId ? "Saved" : "Recurring item added");
      router.refresh();
    });
  }

  const dialogOpen = editingId !== undefined;

  return (
    <>
      {items.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="No recurring items yet"
          description="Add rent, your phone plan, subscriptions and your pay. They show up automatically when due."
          action={
            <Button onClick={() => openNew()}>
              <Plus /> Add recurring item
            </Button>
          }
        />
      ) : (
        <Section title="Set up">
          <Card className="overflow-hidden">
            <ul className="divide-border divide-y">
              {items.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => openEdit(r)}
                    className="hover:bg-elevated flex w-full items-center gap-3 px-4 py-3 text-left transition-colors"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{r.name}</span>
                      <span className="text-muted mt-0.5 block truncate text-xs">
                        {describeSchedule(r.scheduleRrule)} · next {relativeDay(r.nextDate, today)}{" "}
                        · {r.accountName}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <Money
                        minor={r.amount}
                        currency={r.currency}
                        colored
                        sign={r.amount > 0n ? "always" : "auto"}
                        className="font-medium"
                      />
                      {r.isEstimate && (
                        <span className="text-muted block text-[11px]">estimate</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="border-border border-t p-3">
              <Button variant="secondary" onClick={() => openNew()}>
                <Plus /> Add recurring item
              </Button>
            </div>
          </Card>
        </Section>
      )}

      {suggestions.length > 0 && (
        <Section
          title="Looks recurring"
          description="Spotted in your history. Set them up with one tap."
        >
          <Card className="overflow-hidden">
            <ul className="divide-border divide-y">
              {suggestions.map((s) => (
                <li key={`${s.payee}-${s.accountId}`} className="flex items-center gap-3 px-4 py-3">
                  <Sparkles className="text-accent-text size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{s.payee}</span>
                    <span className="text-muted block text-xs">
                      {describeSchedule(s.rrule)} · seen {s.occurrences} times
                    </span>
                  </span>
                  <Money minor={s.amount} currency={s.currency} className="text-sm font-medium" />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openNew(s)}
                    aria-label={`Set up ${s.payee}`}
                  >
                    Set up
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        </Section>
      )}

      <Dialog open={dialogOpen} onOpenChange={(o) => !o && setEditingId(undefined)}>
        <DialogContent title={editingId ? "Edit recurring item" : "New recurring item"}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <Segmented
              name="recurring-kind"
              label="Type"
              value={form.kind}
              onChange={(v) => set("kind", v)}
              options={[
                { value: "expense", label: "Bill" },
                { value: "income", label: "Income" },
              ]}
            />
            <Field label="Name" htmlFor="rec-name">
              <Input
                id="rec-name"
                required
                maxLength={60}
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
              />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Amount" htmlFor="rec-amount">
                <Input
                  id="rec-amount"
                  inputMode="decimal"
                  required
                  autoComplete="off"
                  placeholder="0.00"
                  value={form.amount}
                  onChange={(e) => set("amount", e.target.value)}
                  className="num"
                />
              </Field>
              <Field label="Account" htmlFor="rec-account">
                <Select
                  id="rec-account"
                  value={form.accountId}
                  onChange={(e) => set("accountId", e.target.value)}
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.currency}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Category" htmlFor="rec-category">
              <CategorySelect
                id="rec-category"
                kind={form.kind}
                value={form.categoryId ?? ""}
                onChange={(v) => set("categoryId", v)}
              />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Repeats" htmlFor="rec-schedule">
                <Select
                  id="rec-schedule"
                  value={preset}
                  onChange={(e) => setPreset(e.target.value)}
                >
                  {SCHEDULE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                  {preset === "custom" && (
                    <option value="custom">{describeSchedule(form.scheduleRrule)}</option>
                  )}
                </Select>
              </Field>
              <Field label="Next date" htmlFor="rec-next">
                <Input
                  id="rec-next"
                  type="date"
                  required
                  value={form.nextDate}
                  onChange={(e) => set("nextDate", e.target.value)}
                />
              </Field>
            </div>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-5 accent-(--accent)"
                checked={form.isEstimate ?? false}
                onChange={(e) => set("isEstimate", e.target.checked)}
              />
              <span>
                <span className="font-medium">The amount varies</span>
                <span className="text-muted block">
                  It&apos;s added as an estimate for you to correct.
                </span>
              </span>
            </label>
            <FormError message={error} />
            <Button type="submit" size="lg" disabled={pending}>
              Save
            </Button>
            {editingId && (
              <Button
                variant="danger"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const res = await stopRecurringAction(editingId, false);
                    if (!res.ok) return setError(res.error);
                    setEditingId(undefined);
                    toast("Recurring item stopped");
                    router.refresh();
                  })
                }
              >
                Stop this recurring item
              </Button>
            )}
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

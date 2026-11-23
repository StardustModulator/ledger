"use client";

import { Plus, Sparkles, Trash2, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useLedgerData } from "@/components/app/ledger-data";
import { Section } from "@/components/app/page-header";
import { FormError } from "@/components/auth/auth-frame";
import { CategorySelect } from "@/components/tx/category-select";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { describeCondition, type Rule, type RuleCondition } from "@/lib/rules";
import type { RuleSuggestion } from "@/server/data/rules";
import { applyRulesAction, deleteRuleAction, saveRuleAction } from "./actions";

type Draft = {
  id: string | null;
  priority: string;
  match: RuleCondition[];
  categoryId: string;
  payee: string;
  tag: string;
  enabled: boolean;
};

const TEXT_OPS: [RuleCondition["op"], string][] = [
  ["contains", "contains"],
  ["starts_with", "starts with"],
  ["equals", "is exactly"],
];
const AMOUNT_OPS: [RuleCondition["op"], string][] = [
  ["gt", "is more than"],
  ["lt", "is less than"],
  ["equals", "is exactly"],
];

export function RulesBoard({
  rules,
  suggestions,
}: {
  rules: (Rule & { hitCount: number })[];
  suggestions: RuleSuggestion[];
}) {
  const { groups } = useLedgerData();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const categoryName = (id?: string) =>
    groups.flatMap((g) => g.categories).find((c) => c.id === id)?.name;

  const run = (action: () => Promise<{ ok: boolean; error?: string }>, message: string) =>
    startTransition(async () => {
      setError(null);
      const res = await action();
      if (!res.ok) return setError(res.error ?? "Something went wrong");
      setDraft(null);
      toast(message);
      router.refresh();
    });

  const blank = (over: Partial<Draft> = {}): Draft => ({
    id: null,
    priority: "100",
    match: [{ field: "payee", op: "contains", value: "" }],
    categoryId: "",
    payee: "",
    tag: "",
    enabled: true,
    ...over,
  });

  const setCondition = (i: number, patch: Partial<RuleCondition>) =>
    setDraft(
      (d) => d && { ...d, match: d.match.map((c, j) => (j === i ? { ...c, ...patch } : c)) },
    );

  return (
    <>
      {suggestions.length > 0 && (
        <Section title="Suggested" description="You've re-categorised these payees more than once.">
          <Card className="overflow-hidden">
            <ul className="divide-border divide-y">
              {suggestions.map((s) => (
                <li key={s.payee} className="flex items-center gap-3 px-4 py-3">
                  <Sparkles className="text-accent-text size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 text-sm">
                    Always put <span className="font-medium">{s.payee}</span> in{" "}
                    <span className="font-medium">{s.categoryName}</span>?
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={pending}
                    onClick={() =>
                      run(
                        () =>
                          saveRuleAction(null, {
                            match: [{ field: "payee", op: "contains", value: s.payee }],
                            actions: { categoryId: s.categoryId },
                          }),
                        "Rule created",
                      )
                    }
                  >
                    Create rule
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        </Section>
      )}

      <Section
        title="Your rules"
        description="Checked in order when a transaction is added without a category."
      >
        <Card className="overflow-hidden">
          <ul className="divide-border divide-y">
            {rules.length === 0 && (
              <li className="text-muted px-4 py-6 text-center text-sm">
                No rules yet. Example: if the payee contains “SAFEWAY”, put it in Groceries.
              </li>
            )}
            {rules.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="hover:bg-elevated block w-full px-4 py-3 text-left transition-colors"
                  onClick={() => {
                    setError(null);
                    setDraft({
                      id: r.id,
                      priority: String(r.priority),
                      match: r.match,
                      categoryId: r.actions.categoryId ?? "",
                      payee: r.actions.payee ?? "",
                      tag: r.actions.tag ?? "",
                      enabled: r.enabled,
                    });
                  }}
                >
                  <span
                    className={`block text-sm font-medium ${r.enabled ? "" : "text-muted line-through"}`}
                  >
                    If {r.match.map(describeCondition).join(" and ")}
                  </span>
                  <span className="text-muted mt-0.5 block text-xs">
                    →{" "}
                    {[
                      r.actions.categoryId &&
                        `category ${categoryName(r.actions.categoryId) ?? "(removed)"}`,
                      r.actions.payee && `rename to “${r.actions.payee}”`,
                      r.actions.tag && `tag #${r.actions.tag}`,
                    ]
                      .filter(Boolean)
                      .join(", ")}{" "}
                    · used {r.hitCount}×
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="border-border flex flex-wrap gap-2 border-t p-3">
            <Button
              variant="secondary"
              onClick={() => {
                setError(null);
                setDraft(blank());
              }}
            >
              <Plus /> New rule
            </Button>
            {rules.length > 0 && (
              <Button
                variant="ghost"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const res = await applyRulesAction();
                    if (!res.ok) return toast(res.error, { tone: "error" });
                    toast(
                      res.count === 0 ? "Nothing new to categorise" : `${res.count} categorised`,
                    );
                    router.refresh();
                  })
                }
              >
                <Wand2 /> Apply to uncategorised
              </Button>
            )}
          </div>
        </Card>
      </Section>

      <Dialog open={draft !== null} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent title={draft?.id ? "Edit rule" : "New rule"}>
          {draft && (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                run(
                  () =>
                    saveRuleAction(draft.id, {
                      priority: Number(draft.priority) || 100,
                      match: draft.match,
                      actions: { categoryId: draft.categoryId, payee: draft.payee, tag: draft.tag },
                      enabled: draft.enabled,
                    }),
                  "Rule saved",
                );
              }}
            >
              <fieldset className="flex flex-col gap-2">
                <legend className="text-muted mb-1 text-sm font-medium">
                  If all of these are true
                </legend>
                {draft.match.map((c, i) => (
                  <div
                    key={i}
                    className="grid grid-cols-[6.5rem_1fr] gap-2 sm:grid-cols-[6.5rem_8rem_1fr_2.75rem]"
                  >
                    <Select
                      aria-label={`Field ${i + 1}`}
                      value={c.field}
                      onChange={(e) => {
                        const field = e.target.value as RuleCondition["field"];
                        setCondition(i, { field, op: field === "amount" ? "gt" : "contains" });
                      }}
                    >
                      <option value="payee">Payee</option>
                      <option value="notes">Note</option>
                      <option value="account">Account</option>
                      <option value="amount">Amount</option>
                    </Select>
                    <Select
                      aria-label={`Comparison ${i + 1}`}
                      value={c.op}
                      onChange={(e) =>
                        setCondition(i, { op: e.target.value as RuleCondition["op"] })
                      }
                    >
                      {(c.field === "amount" ? AMOUNT_OPS : TEXT_OPS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </Select>
                    <Input
                      aria-label={`Value ${i + 1}`}
                      required
                      maxLength={100}
                      inputMode={c.field === "amount" ? "decimal" : "text"}
                      value={c.value}
                      onChange={(e) => setCondition(i, { value: e.target.value })}
                      className="col-span-2 sm:col-span-1"
                    />
                    {draft.match.length > 1 && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove condition ${i + 1}`}
                        onClick={() =>
                          setDraft({ ...draft, match: draft.match.filter((_, j) => j !== i) })
                        }
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                ))}
                {draft.match.length < 5 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        match: [...draft.match, { field: "amount", op: "gt", value: "" }],
                      })
                    }
                  >
                    <Plus /> Add condition
                  </Button>
                )}
              </fieldset>

              <fieldset className="flex flex-col gap-3">
                <legend className="text-muted mb-1 text-sm font-medium">Then</legend>
                <Field label="Set category" htmlFor="rule-category">
                  <CategorySelect
                    id="rule-category"
                    value={draft.categoryId}
                    onChange={(v) => setDraft({ ...draft, categoryId: v })}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Rename payee to" htmlFor="rule-payee">
                    <Input
                      id="rule-payee"
                      maxLength={80}
                      value={draft.payee}
                      onChange={(e) => setDraft({ ...draft, payee: e.target.value })}
                    />
                  </Field>
                  <Field label="Add tag" htmlFor="rule-tag">
                    <Input
                      id="rule-tag"
                      maxLength={40}
                      autoCapitalize="none"
                      value={draft.tag}
                      onChange={(e) => setDraft({ ...draft, tag: e.target.value })}
                    />
                  </Field>
                </div>
              </fieldset>

              <div className="grid grid-cols-2 items-end gap-3">
                <Field label="Order" htmlFor="rule-priority" hint="Lower numbers run first.">
                  <Input
                    id="rule-priority"
                    type="number"
                    min={1}
                    max={999}
                    value={draft.priority}
                    onChange={(e) => setDraft({ ...draft, priority: e.target.value })}
                    className="num"
                  />
                </Field>
                <label className="flex h-11 items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="size-5 accent-(--accent)"
                    checked={draft.enabled}
                    onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                  />
                  Enabled
                </label>
              </div>
              <FormError message={error} />
              <Button type="submit" size="lg" disabled={pending}>
                Save rule
              </Button>
              {draft.id && (
                <Button
                  variant="danger"
                  disabled={pending}
                  onClick={() => run(() => deleteRuleAction(draft.id!), "Rule deleted")}
                >
                  Delete rule
                </Button>
              )}
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

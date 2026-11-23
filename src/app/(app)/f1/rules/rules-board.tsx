"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Textarea } from "@/components/ui/field";
import { formatDate } from "@/lib/dates";
import { formatBps, RULE_INFO, type RuleEntry, type RuleField, type RuleKey } from "@/lib/f1/rules";
import { formatMoney, toDecimalString } from "@/lib/money";
import { markRuleVerifiedAction, saveRuleAction } from "../actions";
import { CheckField, FormDialog, TextField, useAction } from "../form";
import { Chip } from "../ui";

type RuleRow = RuleEntry & { stale: boolean };

const numberOf = (rule: RuleEntry, field: RuleField): number =>
  (rule.value as Record<string, number>)[field.name] ?? 0;

function display(field: RuleField, value: number): string {
  if (field.kind === "usd") return formatMoney(BigInt(value), "USD", { trimZeros: true });
  if (field.kind === "inr") return formatMoney(BigInt(value), "INR", { trimZeros: true });
  if (field.kind === "percent") return formatBps(value);
  return String(value);
}

function editable(field: RuleField, value: number): string {
  if (field.kind === "usd") return toDecimalString(BigInt(value), "USD");
  if (field.kind === "inr") return toDecimalString(BigInt(value), "INR");
  if (field.kind === "percent") return formatBps(value).replace("%", "");
  return String(value);
}

const hintFor: Record<RuleField["kind"], string | undefined> = {
  usd: "US dollars",
  inr: "Indian rupees",
  percent: "Per cent",
  count: undefined,
};

export function RulesBoard({ rules }: { rules: RuleRow[] }) {
  const { pending, error, setError, run } = useAction();
  const [editing, setEditing] = useState<RuleKey | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [sourceNote, setSourceNote] = useState("");
  const [markVerified, setMarkVerified] = useState(true);

  function openEdit(rule: RuleRow) {
    setError(null);
    setEditing(rule.key);
    setValues(
      Object.fromEntries(
        RULE_INFO[rule.key].fields.map((f) => [f.name, editable(f, numberOf(rule, f))]),
      ),
    );
    setSourceNote(rule.sourceNote);
    setMarkVerified(true);
  }

  const info = editing ? RULE_INFO[editing] : null;

  return (
    <>
      <ul className="flex flex-col gap-3">
        {rules.map((rule) => {
          const { title, fields } = RULE_INFO[rule.key];
          return (
            <li key={rule.key}>
              <Card className="p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold">{title}</h2>
                  {rule.stale ? <Chip tone="warn">Check this</Chip> : null}
                  {rule.isDefault ? <Chip>Default</Chip> : null}
                </div>
                <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
                  {fields.map((f) => (
                    <div
                      key={f.name}
                      className="flex items-baseline justify-between gap-3 sm:block"
                    >
                      <dt className="text-muted text-sm">{f.label}</dt>
                      <dd className="num font-medium">{display(f, numberOf(rule, f))}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-muted mt-3 text-sm">{rule.sourceNote}</p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <p className={`text-xs ${rule.stale ? "text-warning" : "text-muted"}`}>
                    Last verified {formatDate(rule.lastVerified)}
                    {rule.stale ? " — more than 12 months ago" : ""}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={pending}
                      aria-label={`Mark verified today: ${title}`}
                      onClick={() =>
                        run(() => markRuleVerifiedAction(rule.key), `${title}: verified today`)
                      }
                    >
                      Mark verified today
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={`Edit: ${title}`}
                      onClick={() => openEdit(rule)}
                    >
                      Edit
                    </Button>
                  </div>
                </div>
              </Card>
            </li>
          );
        })}
      </ul>

      <FormDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={info ? `Edit: ${info.title}` : "Edit rule"}
        description="Change a value only after checking the official source."
        pending={pending}
        error={error}
        submitLabel="Save rule"
        onSubmit={() =>
          editing &&
          run(
            () => saveRuleAction(editing, { values, sourceNote, markVerified }),
            "Rule saved",
            () => setEditing(null),
          )
        }
      >
        {info?.fields.map((f) => (
          <TextField
            key={f.name}
            id={`rule-${f.name}`}
            label={f.label}
            kind={f.kind === "count" ? "number" : "amount"}
            required
            hint={hintFor[f.kind]}
            placeholder=""
            value={values[f.name] ?? ""}
            onChange={(v) => setValues((old) => ({ ...old, [f.name]: v }))}
          />
        ))}
        <Field label="Source note" htmlFor="rule-source" hint="Where this number comes from.">
          <Textarea
            id="rule-source"
            maxLength={500}
            value={sourceNote}
            onChange={(e) => setSourceNote(e.target.value)}
          />
        </Field>
        <CheckField
          id="rule-verified"
          label="I checked this against the source today"
          checked={markVerified}
          onChange={setMarkVerified}
        />
      </FormDialog>
    </>
  );
}

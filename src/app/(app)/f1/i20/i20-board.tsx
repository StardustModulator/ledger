"use client";

import { BadgeCheck, Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { Section } from "@/components/app/page-header";
import { CurrencyTag, Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/field";
import { formatDate } from "@/lib/dates";
import { formatMoney, toDecimalString } from "@/lib/money";
import type { FundingForm, FundingView, I20Page, SourceKind } from "@/server/data/f1/i20";
import { deleteFundingAction, saveFundingAction } from "../actions";
import { FormDialog, TextField, useAction } from "../form";
import { Chip, Notice, ProgressBar, ratio } from "../ui";

const KIND_LABELS: Record<SourceKind, string> = {
  personal: "Personal funds",
  family: "Family sponsor",
  loan: "Education loan",
  scholarship: "Scholarship / assistantship",
};

function Comparison({
  label,
  have,
  need,
  hint,
}: {
  label: string;
  have: bigint;
  need: bigint;
  hint: string;
}) {
  const enough = have >= need;
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="font-medium">{label}</span>
        <span>
          <Money minor={have} currency="USD" trimZeros />
          <span className="text-muted">
            {" "}
            of <Money minor={need} currency="USD" trimZeros />
          </span>
        </span>
      </div>
      <ProgressBar
        label={label}
        value={ratio(have, need)}
        max={100}
        tone={enough ? "ok" : "warn"}
        valueText={`${formatMoney(have, "USD")} of ${formatMoney(need, "USD")}`}
      />
      <p className="text-muted mt-1.5 text-xs">
        {enough ? (
          "Covers the I-20 estimate. "
        ) : (
          <>
            <Money minor={need - have} currency="USD" trimZeros /> short of the I-20 estimate.{" "}
          </>
        )}
        {hint}
      </p>
    </div>
  );
}

export function I20Board({ page }: { page: I20Page }) {
  const { pending, error, setError, run } = useAction();
  const [editingId, setEditingId] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState<FundingForm>({
    i20IssueDate: "",
    estTotal: "",
    sourceKind: "personal",
    sourceAmount: "",
    documentDate: "",
    note: "",
  });
  const set = <K extends keyof FundingForm>(key: K, value: FundingForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const close = () => setEditingId(undefined);
  const stale = page.current.filter((v) => v.documentStale);
  const missingRate = page.liquidAccounts.filter((a) => a.usd === null);

  function openNew() {
    setError(null);
    setEditingId(null);
    setForm({
      i20IssueDate: page.currentIssueDate ?? "",
      estTotal: page.required > 0n ? toDecimalString(page.required, "USD") : "",
      sourceKind: "personal",
      sourceAmount: "",
      documentDate: "",
      note: "",
    });
  }
  function openEdit(v: FundingView) {
    setError(null);
    setEditingId(v.id);
    setForm({
      i20IssueDate: v.i20IssueDate,
      estTotal: toDecimalString(v.estTotal, "USD"),
      sourceKind: v.sourceKind,
      sourceAmount: toDecimalString(v.sourceAmount, "USD"),
      documentDate: v.documentDate ?? "",
      note: v.note,
    });
  }

  const addButton = (
    <Button onClick={openNew}>
      <Plus /> Add funding source
    </Button>
  );

  const sourceList = (rows: FundingView[]) => (
    <Card className="divide-border divide-y">
      {rows.map((v) => (
        <div key={v.id} className="flex items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="font-medium">
              {KIND_LABELS[v.sourceKind]}{" "}
              {v.documentStale ? <Chip tone="warn">Refresh document</Chip> : null}
            </p>
            <p className="text-muted text-sm">
              {v.documentDate ? `Document dated ${formatDate(v.documentDate)}` : "No document date"}
              {v.note ? ` · ${v.note}` : ""}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Money minor={v.sourceAmount} currency="USD" trimZeros className="font-medium" />
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Edit ${KIND_LABELS[v.sourceKind]}`}
              onClick={() => openEdit(v)}
            >
              Edit
            </Button>
          </div>
        </div>
      ))}
    </Card>
  );

  return (
    <>
      {page.currentIssueDate === null ? (
        <EmptyState
          icon={BadgeCheck}
          title="Enter your I-20's numbers"
          description="Add the estimated expenses from your I-20 and each funding source listed on it."
          action={addButton}
        />
      ) : (
        <>
          {stale.length > 0 ? (
            <Notice
              title={
                stale.length === 1
                  ? "One supporting document is getting old"
                  : `${stale.length} supporting documents are getting old`
              }
            >
              Documents older than {page.staleMonths} months: refresh them before travel or a visa
              renewal.
            </Notice>
          ) : null}

          <Card className="mb-8 p-5">
            <p className="text-muted text-sm">
              I-20 issued {formatDate(page.currentIssueDate)} · estimated expenses
            </p>
            <p className="mt-1 text-3xl font-semibold tracking-tight">
              <Money minor={page.required} currency="USD" trimZeros />
            </p>
            <div className="mt-5 flex flex-col gap-5">
              <Comparison
                label="Sources listed on the I-20"
                have={page.listed}
                need={page.required}
                hint="This is what your documents show."
              />
              <Comparison
                label="In your accounts right now"
                have={page.liquidUsd}
                need={page.required}
                hint="Live balance of checking, savings, cash and forex-card accounts, in USD at today's rate. Loans and sponsors' money aren't in here."
              />
            </div>
          </Card>

          <Section title="Funding sources">
            {sourceList(page.current)}
            <div className="mt-3">{addButton}</div>
          </Section>

          <Section title="Liquid accounts counted">
            <Card className="divide-border divide-y">
              {page.liquidAccounts.length === 0 ? (
                <p className="text-muted p-4 text-sm">
                  No checking, savings, cash or forex-card accounts yet.
                </p>
              ) : (
                page.liquidAccounts.map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-3 p-4">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-medium">{a.name}</span>
                      <CurrencyTag currency={a.currency} />
                    </span>
                    <span className="text-right">
                      {a.usd === null ? (
                        <span className="text-muted text-sm">No exchange rate</span>
                      ) : (
                        <Money minor={a.usd} currency="USD" />
                      )}
                      {a.currency !== "USD" ? (
                        <span className="text-muted block text-xs">
                          <Money minor={a.balance} currency={a.currency} />
                        </span>
                      ) : null}
                    </span>
                  </div>
                ))
              )}
            </Card>
            {missingRate.length > 0 ? (
              <p className="text-warning mt-2 text-xs">
                {missingRate.length === 1 ? "One account is" : `${missingRate.length} accounts are`}{" "}
                left out of the total because no exchange rate is stored for its currency.
              </p>
            ) : null}
          </Section>

          {page.older.length > 0 && (
            <Section title="Earlier I-20s">{sourceList(page.older)}</Section>
          )}
        </>
      )}

      <FormDialog
        open={editingId !== undefined}
        onClose={close}
        title={editingId ? "Edit funding source" : "Add funding source"}
        pending={pending}
        error={error}
        submitLabel="Save source"
        onSubmit={() =>
          run(() => saveFundingAction(editingId ?? null, form), "Funding source saved", close)
        }
        onDelete={
          editingId
            ? () => {
                if (window.confirm("Delete this funding source?"))
                  run(() => deleteFundingAction(editingId), "Funding source deleted", close);
              }
            : undefined
        }
      >
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="i20-issued"
            label="I-20 issue date"
            kind="date"
            required
            value={form.i20IssueDate}
            onChange={(v) => set("i20IssueDate", v)}
          />
          <TextField
            id="i20-total"
            label="Estimated expenses ($)"
            kind="amount"
            required
            hint="The total on the I-20"
            value={form.estTotal}
            onChange={(v) => set("estTotal", v)}
          />
        </div>
        <Field label="Funding source" htmlFor="i20-kind">
          <Select
            id="i20-kind"
            value={form.sourceKind}
            onChange={(e) => set("sourceKind", e.target.value as SourceKind)}
          >
            {(Object.keys(KIND_LABELS) as SourceKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="i20-amount"
            label="Amount ($)"
            kind="amount"
            required
            value={form.sourceAmount}
            onChange={(v) => set("sourceAmount", v)}
          />
          <TextField
            id="i20-doc-date"
            label="Document date"
            kind="date"
            hint="Bank letter, sanction letter…"
            value={form.documentDate}
            onChange={(v) => set("documentDate", v)}
          />
        </div>
        <TextField
          id="i20-note"
          label="Note"
          maxLength={200}
          placeholder="Where the document is kept"
          value={form.note}
          onChange={(v) => set("note", v)}
        />
      </FormDialog>
    </>
  );
}

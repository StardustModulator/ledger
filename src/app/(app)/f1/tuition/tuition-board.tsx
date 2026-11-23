"use client";

import { GraduationCap, Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { useLedgerData } from "@/components/app/ledger-data";
import { Section } from "@/components/app/page-header";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/field";
import { formatDate } from "@/lib/dates";
import type { Rules } from "@/lib/f1/rules";
import {
  billOutstanding,
  billStatus,
  defaultTermLines,
  METHOD_LABELS,
  PAYMENT_METHODS,
  totalOutstanding,
  type BillStatus,
} from "@/lib/f1/tuition";
import { formatMoney, toDecimalString } from "@/lib/money";
import type { TermDefaultsForm, TuitionBillForm, TuitionBillView } from "@/server/data/f1/tuition";
import {
  addTermFromDefaultsAction,
  deleteTuitionBillAction,
  saveTuitionBillAction,
} from "../actions";
import { CheckField, FormDialog, TextField, useAction } from "../form";
import { cell, Chip, DataTable, numCell, type Tone } from "../ui";

const STATUS: Record<BillStatus, { label: string; tone: Tone }> = {
  paid: { label: "Paid", tone: "ok" },
  overdue: { label: "Overdue", tone: "bad" },
  due_soon: { label: "Due soon", tone: "warn" },
  open: { label: "Open", tone: "neutral" },
};

const blankBill = (term = ""): TuitionBillForm => ({
  term,
  item: "",
  amount: "",
  dueDate: "",
  paidAmount: "",
  paidDate: "",
  method: "",
});

export function TuitionBoard({
  bills,
  defaults,
}: {
  bills: TuitionBillView[];
  defaults: Rules["tuition"];
}) {
  const { today } = useLedgerData();
  const { pending, error, setError, run } = useAction();
  const [editingId, setEditingId] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState<TuitionBillForm>(blankBill());
  const [termOpen, setTermOpen] = useState(false);
  const [termForm, setTermForm] = useState<TermDefaultsForm>({
    term: "",
    dueDate: "",
    matriculation: false,
    healthInsurance: false,
  });
  const set = <K extends keyof TuitionBillForm>(key: K, value: TuitionBillForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const close = () => setEditingId(undefined);

  const terms = [...new Set(bills.map((b) => b.term))];
  const outstanding = totalOutstanding(bills);
  const nextDue = bills
    .filter((b) => billOutstanding(b) > 0n && b.dueDate)
    .sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : 1))[0];
  const preview = defaultTermLines(defaults, termForm);

  function openTerm() {
    setError(null);
    setTermForm({
      term: "",
      dueDate: "",
      matriculation: bills.length === 0,
      healthInsurance: bills.length === 0,
    });
    setTermOpen(true);
  }
  function openNew() {
    setError(null);
    setEditingId(null);
    setForm(blankBill(terms[terms.length - 1]));
  }
  function openEdit(b: TuitionBillView) {
    setError(null);
    setEditingId(b.id);
    setForm({
      term: b.term,
      item: b.item,
      amount: toDecimalString(b.amount, "USD"),
      dueDate: b.dueDate ?? "",
      paidAmount: b.paidAmount === 0n ? "" : toDecimalString(b.paidAmount, "USD"),
      paidDate: b.paidDate ?? "",
      method: b.method ?? "",
    });
  }

  const actions = (
    <div className="flex flex-wrap justify-center gap-2">
      <Button onClick={openTerm}>
        <Plus /> Add a term from defaults
      </Button>
      <Button variant="secondary" onClick={openNew}>
        <Plus /> Add one charge
      </Button>
    </div>
  );

  return (
    <>
      {bills.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title="No bills yet"
          description="Start a term from the JHU defaults, then correct each line against your SIS bill."
          action={actions}
        />
      ) : (
        <>
          <Card className="mb-6 p-5">
            <p className="text-muted text-sm">Outstanding balance</p>
            <p className="mt-1 text-3xl font-semibold tracking-tight">
              <Money minor={outstanding} currency="USD" />
            </p>
            <p className="text-muted mt-1 text-sm">
              {outstanding === 0n
                ? "Everything is paid."
                : nextDue
                  ? `Next due: ${nextDue.item} (${nextDue.term}) on ${formatDate(nextDue.dueDate!)}.`
                  : "No due dates entered."}
            </p>
          </Card>
          <div className="mb-6">{actions}</div>

          {terms.map((term) => {
            const lines = bills.filter((b) => b.term === term);
            return (
              <Section key={term} title={term}>
                <DataTable
                  caption={`Charges for ${term}`}
                  columns={[
                    { label: "Charge" },
                    { label: "Amount", numeric: true },
                    { label: "Paid", numeric: true },
                    { label: "Status" },
                    { label: "Actions", hidden: true },
                  ]}
                >
                  {lines.map((b) => {
                    const status = STATUS[billStatus(b, today)];
                    return (
                      <tr key={b.id}>
                        <th scope="row" className={`${cell} text-left font-normal`}>
                          {b.item}
                          <span className="text-muted block text-xs">
                            {b.dueDate ? `Due ${formatDate(b.dueDate)}` : "No due date"}
                          </span>
                        </th>
                        <td className={numCell}>
                          <Money minor={b.amount} currency="USD" />
                        </td>
                        <td className={numCell}>
                          <Money minor={b.paidAmount} currency="USD" />
                          {b.paidAmount > 0n && (b.method || b.paidDate) ? (
                            <span className="text-muted block text-xs">
                              {[
                                b.method ? METHOD_LABELS[b.method] : null,
                                b.paidDate ? formatDate(b.paidDate) : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          ) : null}
                        </td>
                        <td className={cell}>
                          <Chip tone={status.tone}>{status.label}</Chip>
                        </td>
                        <td className={numCell}>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Edit ${b.item}, ${term}`}
                            onClick={() => openEdit(b)}
                          >
                            Edit
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                  <tr>
                    <th scope="row" className={`${cell} text-left font-semibold`}>
                      Still due
                    </th>
                    <td className={`${numCell} font-semibold`} colSpan={2}>
                      <Money minor={totalOutstanding(lines)} currency="USD" />
                    </td>
                    <td colSpan={2} />
                  </tr>
                </DataTable>
              </Section>
            );
          })}
        </>
      )}

      <FormDialog
        open={termOpen}
        onClose={() => setTermOpen(false)}
        title="Add a term from defaults"
        description="Creates one line per charge. Verify each amount against your SIS bill."
        pending={pending}
        error={error}
        submitLabel="Add term"
        onSubmit={() =>
          run(
            () => addTermFromDefaultsAction(termForm),
            "Term added",
            () => setTermOpen(false),
          )
        }
      >
        <TextField
          id="term-name"
          label="Term"
          required
          maxLength={40}
          placeholder="Fall 2026"
          value={termForm.term}
          onChange={(v) => setTermForm((f) => ({ ...f, term: v }))}
        />
        <TextField
          id="term-due"
          label="Due date (optional)"
          kind="date"
          value={termForm.dueDate}
          onChange={(v) => setTermForm((f) => ({ ...f, dueDate: v }))}
        />
        <CheckField
          id="term-matriculation"
          label="Include the one-time matriculation fee"
          checked={termForm.matriculation}
          onChange={(v) => setTermForm((f) => ({ ...f, matriculation: v }))}
        />
        <CheckField
          id="term-insurance"
          label="Include student health insurance (yearly)"
          checked={termForm.healthInsurance}
          onChange={(v) => setTermForm((f) => ({ ...f, healthInsurance: v }))}
          hint={`Published range: ${formatMoney(BigInt(defaults.healthInsuranceMinCents), "USD", { trimZeros: true })}–${formatMoney(BigInt(defaults.healthInsuranceMaxCents), "USD", { trimZeros: true })}. The lower figure is used; edit it afterwards.`}
        />
        <ul className="bg-elevated rounded-xl p-3 text-sm" aria-label="Lines that will be added">
          {preview.map((l) => (
            <li key={l.item} className="flex justify-between gap-3 py-0.5">
              <span>{l.item}</span>
              <Money minor={l.amount} currency="USD" />
            </li>
          ))}
        </ul>
      </FormDialog>

      <FormDialog
        open={editingId !== undefined}
        onClose={close}
        title={editingId ? "Edit charge" : "Add a charge"}
        pending={pending}
        error={error}
        submitLabel="Save charge"
        onSubmit={() =>
          run(() => saveTuitionBillAction(editingId ?? null, form), "Charge saved", close)
        }
        onDelete={
          editingId
            ? () => {
                if (window.confirm("Delete this charge?"))
                  run(() => deleteTuitionBillAction(editingId), "Charge deleted", close);
              }
            : undefined
        }
      >
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="bill-term"
            label="Term"
            required
            maxLength={40}
            placeholder="Fall 2026"
            value={form.term}
            onChange={(v) => set("term", v)}
          />
          <TextField
            id="bill-item"
            label="Charge"
            required
            maxLength={60}
            placeholder="Tuition"
            value={form.item}
            onChange={(v) => set("item", v)}
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="bill-amount"
            label="Amount ($)"
            kind="amount"
            required
            value={form.amount}
            onChange={(v) => set("amount", v)}
          />
          <TextField
            id="bill-due"
            label="Due date"
            kind="date"
            value={form.dueDate}
            onChange={(v) => set("dueDate", v)}
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="bill-paid"
            label="Paid so far ($)"
            kind="amount"
            value={form.paidAmount ?? ""}
            onChange={(v) => set("paidAmount", v)}
          />
          <TextField
            id="bill-paid-date"
            label="Paid on"
            kind="date"
            value={form.paidDate}
            onChange={(v) => set("paidDate", v)}
          />
        </div>
        <Field label="How it was paid" htmlFor="bill-method">
          <Select
            id="bill-method"
            value={form.method}
            onChange={(e) => set("method", e.target.value as TuitionBillForm["method"])}
          >
            <option value="">Not paid yet / not sure</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {METHOD_LABELS[m]}
              </option>
            ))}
          </Select>
        </Field>
        {editingId ? (
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() =>
              setForm((f) => ({ ...f, paidAmount: f.amount, paidDate: f.paidDate || today }))
            }
          >
            Fill in “paid in full”
          </Button>
        ) : null}
      </FormDialog>
    </>
  );
}

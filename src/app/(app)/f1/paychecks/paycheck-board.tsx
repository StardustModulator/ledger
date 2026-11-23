"use client";

import { Plus, Receipt } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { useLedgerData } from "@/components/app/ledger-data";
import { Section } from "@/components/app/page-header";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDate } from "@/lib/dates";
import { ficaFlag, sumStubs } from "@/lib/f1/paystub";
import { toDecimalString } from "@/lib/money";
import type { PaystubForm, PaystubView } from "@/server/data/f1/paystubs";
import { deletePaystubAction, savePaystubAction } from "../actions";
import { FormDialog, TextField, useAction } from "../form";
import { cell, Chip, DataTable, Notice, numCell, Stat } from "../ui";

const FICA_MESSAGE =
  "FICA was withheld — nonresident F-1 students are generally exempt; ask payroll about a refund.";

const blank = (today: string, employer = ""): PaystubForm => ({
  payDate: today,
  employer,
  gross: "",
  federalWh: "",
  stateWh: "",
  localWh: "",
  ficaSs: "",
  ficaMedicare: "",
  net: "",
});
const optional = (cents: bigint) => (cents === 0n ? "" : toDecimalString(cents, "USD"));

export function PaycheckBoard({ stubs }: { stubs: PaystubView[] }) {
  const { today } = useLedgerData();
  const { pending, error, setError, run } = useAction();
  const [editingId, setEditingId] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState<PaystubForm>(blank(today));
  const set = (key: keyof PaystubForm, value: string) => setForm((f) => ({ ...f, [key]: value }));
  const close = () => setEditingId(undefined);

  const years = [...new Set(stubs.map((s) => s.payDate.slice(0, 4)))];
  const flagged = stubs.filter(ficaFlag);

  function openNew() {
    setError(null);
    setEditingId(null);
    setForm(blank(today, stubs[0]?.employer));
  }
  function openEdit(s: PaystubView) {
    setError(null);
    setEditingId(s.id);
    setForm({
      payDate: s.payDate,
      employer: s.employer,
      gross: toDecimalString(s.gross, "USD"),
      federalWh: optional(s.federalWh),
      stateWh: optional(s.stateWh),
      localWh: optional(s.localWh),
      ficaSs: optional(s.ficaSs),
      ficaMedicare: optional(s.ficaMedicare),
      net: toDecimalString(s.net, "USD"),
    });
  }

  const addButton = (
    <Button onClick={openNew}>
      <Plus /> Add paystub
    </Button>
  );
  const withholdingFields: { key: keyof PaystubForm; label: string }[] = [
    { key: "federalWh", label: "Federal tax ($)" },
    { key: "stateWh", label: "Maryland state tax ($)" },
    { key: "localWh", label: "Local tax ($)" },
    { key: "ficaSs", label: "Social Security ($)" },
    { key: "ficaMedicare", label: "Medicare ($)" },
  ];

  return (
    <>
      {flagged.length > 0 ? (
        <Notice tone="bad" title={FICA_MESSAGE}>
          {flagged.length === 1
            ? `Seen on the paystub of ${formatDate(flagged[0].payDate)}.`
            : `Seen on ${flagged.length} paystubs.`}{" "}
          Total withheld:{" "}
          <Money minor={sumStubs(flagged).fica} currency="USD" className="text-text font-medium" />.
        </Notice>
      ) : null}

      {stubs.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No paystubs yet"
          description="Add a paystub and the app checks whether Social Security or Medicare was taken out by mistake."
          action={addButton}
        />
      ) : (
        <>
          <Section title="Year totals">
            <div className="flex flex-col gap-3">
              {years.map((year) => {
                const t = sumStubs(stubs.filter((s) => s.payDate.startsWith(year)));
                return (
                  <Card key={year} className="p-4">
                    <h3 className="font-semibold">
                      {year}{" "}
                      <span className="text-muted text-sm font-normal">
                        · {t.count} {t.count === 1 ? "paystub" : "paystubs"}
                      </span>
                    </h3>
                    <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
                      <Stat label="Gross pay">
                        <Money minor={t.gross} currency="USD" />
                      </Stat>
                      <Stat label="Net pay">
                        <Money minor={t.net} currency="USD" />
                      </Stat>
                      <Stat label="Federal tax">
                        <Money minor={t.federalWh} currency="USD" />
                      </Stat>
                      <Stat label="State tax">
                        <Money minor={t.stateWh} currency="USD" />
                      </Stat>
                      <Stat label="Local tax">
                        <Money minor={t.localWh} currency="USD" />
                      </Stat>
                      <Stat label="FICA (SS + Medicare)">
                        <Money
                          minor={t.fica}
                          currency="USD"
                          className={t.fica > 0n ? "text-negative" : undefined}
                        />
                      </Stat>
                    </div>
                  </Card>
                );
              })}
            </div>
          </Section>

          <Section title="Paystubs">
            <div className="mb-3 flex justify-end">{addButton}</div>
            <DataTable
              caption="Paystubs, newest first"
              columns={[
                { label: "Pay date" },
                { label: "Gross", numeric: true },
                { label: "Federal", numeric: true },
                { label: "State", numeric: true },
                { label: "FICA", numeric: true },
                { label: "Net", numeric: true },
                { label: "Actions", hidden: true },
              ]}
            >
              {stubs.map((s) => (
                <tr key={s.id}>
                  <th scope="row" className={`${cell} text-left font-normal whitespace-nowrap`}>
                    {formatDate(s.payDate)}
                    <span className="text-muted block text-xs">{s.employer}</span>
                  </th>
                  <td className={numCell}>
                    <Money minor={s.gross} currency="USD" />
                  </td>
                  <td className={numCell}>
                    <Money minor={s.federalWh} currency="USD" />
                  </td>
                  <td className={numCell}>
                    <Money minor={s.stateWh + s.localWh} currency="USD" />
                  </td>
                  <td className={numCell}>
                    <Money minor={s.ficaSs + s.ficaMedicare} currency="USD" />
                    {ficaFlag(s) ? (
                      <span className="mt-0.5 block">
                        <Chip tone="bad">Ask payroll</Chip>
                      </span>
                    ) : null}
                  </td>
                  <td className={numCell}>
                    <Money minor={s.net} currency="USD" />
                  </td>
                  <td className={numCell}>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Edit paystub of ${formatDate(s.payDate)}`}
                      onClick={() => openEdit(s)}
                    >
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </DataTable>
          </Section>
        </>
      )}

      <FormDialog
        open={editingId !== undefined}
        onClose={close}
        title={editingId ? "Edit paystub" : "Add paystub"}
        description="Copy the amounts for this pay period (not year-to-date) from the stub."
        pending={pending}
        error={error}
        submitLabel="Save paystub"
        onSubmit={() =>
          run(() => savePaystubAction(editingId ?? null, form), "Paystub saved", close)
        }
        onDelete={
          editingId
            ? () => {
                if (window.confirm("Delete this paystub?"))
                  run(() => deletePaystubAction(editingId), "Paystub deleted", close);
              }
            : undefined
        }
      >
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="stub-date"
            label="Pay date"
            kind="date"
            required
            value={form.payDate}
            onChange={(v) => set("payDate", v)}
          />
          <TextField
            id="stub-employer"
            label="Employer"
            required
            maxLength={60}
            value={form.employer}
            onChange={(v) => set("employer", v)}
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="stub-gross"
            label="Gross pay ($)"
            kind="amount"
            required
            value={form.gross}
            onChange={(v) => set("gross", v)}
          />
          <TextField
            id="stub-net"
            label="Net pay ($)"
            kind="amount"
            required
            value={form.net}
            onChange={(v) => set("net", v)}
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          {withholdingFields.map(({ key, label }) => (
            <TextField
              key={key}
              id={`stub-${key}`}
              label={label}
              kind="amount"
              value={form[key] ?? ""}
              onChange={(v) => set(key, v)}
            />
          ))}
        </div>
        {(form.ficaSs ?? "").trim() || (form.ficaMedicare ?? "").trim() ? (
          <p className="text-warning text-xs" aria-live="polite">
            {FICA_MESSAGE}
          </p>
        ) : null}
      </FormDialog>
    </>
  );
}

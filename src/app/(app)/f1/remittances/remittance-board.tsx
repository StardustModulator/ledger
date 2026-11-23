"use client";

import { Plus, Send } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { useLedgerData } from "@/components/app/ledger-data";
import { Section } from "@/components/app/page-header";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/field";
import { formatDate, indianFY } from "@/lib/dates";
import { formatBps } from "@/lib/f1/rules";
import {
  amountAboveThreshold,
  estimateTcs,
  FUND_SOURCES,
  priorInr,
  PURPOSE_LABELS,
  PURPOSES,
  remitterKey,
  SOURCE_LABELS,
  tcsRateBps,
  type FundSource,
  type Purpose,
  type RemitterSummary,
} from "@/lib/f1/tcs";
import { convert, formatMoney, invertRate, parseAmount, toDecimalString } from "@/lib/money";
import type { RemittanceForm, RemittancePage, RemittanceView } from "@/server/data/f1/remittances";
import { deleteRemittanceAction, saveRemittanceAction } from "../actions";
import { FormDialog, TextField, useAction } from "../form";
import { cell, Chip, DataTable, numCell, ProgressBar, ratio, Stat } from "../ui";

/** "0.0116279070" USD per INR → "₹86.00" per dollar. */
function rupeesPerDollar(rate: string): string {
  const inverse = invertRate(rate);
  const [whole, fraction = ""] = inverse.split(".");
  return `₹${whole}.${fraction.slice(0, 2).padEnd(2, "0")}`;
}

const blank = (today: string): RemittanceForm => ({
  date: today,
  remitterName: "",
  panLast4: "",
  purpose: "education",
  sourceOfFunds: "self",
  inrAmount: "",
  usdAmount: "",
  provider: "",
  feesInr: "",
  gstInr: "",
  tcsInr: "",
  midMarketRate: "",
});

const optional = (minor: bigint) => (minor === 0n ? "" : toDecimalString(minor, "INR"));

function SummaryCard({ s }: { s: RemitterSummary }) {
  const lrsTone = s.lrsOver ? "bad" : ratio(s.totalUsd, s.lrsCeilingUsd) >= 90 ? "warn" : "neutral";
  const thresholdFull = s.thresholdRemainingInr === 0n;
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{s.remitterName}</h3>
        <span className="text-muted text-xs">
          FY {s.indianFy} · {s.count} {s.count === 1 ? "transfer" : "transfers"}
        </span>
      </div>

      <div className="mt-4">
        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
          <span className="text-muted">LRS limit</span>
          <span>
            <Money minor={s.totalUsd} currency="USD" trimZeros />
            <span className="text-muted">
              {" "}
              of <Money minor={s.lrsCeilingUsd} currency="USD" trimZeros />
            </span>
          </span>
        </div>
        <ProgressBar
          label={`${s.remitterName}: LRS limit used`}
          value={ratio(s.totalUsd, s.lrsCeilingUsd)}
          max={100}
          tone={lrsTone}
          valueText={`${formatMoney(s.totalUsd, "USD")} of ${formatMoney(s.lrsCeilingUsd, "USD")}`}
        />
        {s.lrsOver ? (
          <p className="text-negative mt-1.5 text-xs">Over the LRS ceiling for this year.</p>
        ) : null}
      </div>

      <div className="mt-4">
        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
          <span className="text-muted">TCS-free threshold</span>
          <span>
            <Money minor={s.thresholdUsedInr} currency="INR" trimZeros />
            <span className="text-muted">
              {" "}
              of <Money minor={s.thresholdInr} currency="INR" trimZeros />
            </span>
          </span>
        </div>
        <ProgressBar
          label={`${s.remitterName}: TCS-free threshold used`}
          value={ratio(s.thresholdUsedInr, s.thresholdInr)}
          max={100}
          tone={thresholdFull ? "warn" : "neutral"}
          valueText={`${formatMoney(s.thresholdUsedInr, "INR")} of ${formatMoney(s.thresholdInr, "INR")}`}
        />
        <p className="text-muted mt-1.5 text-xs">
          {thresholdFull ? (
            "Used up — further transfers this year attract TCS (except loan-funded education)."
          ) : (
            <>
              <Money minor={s.thresholdRemainingInr} currency="INR" trimZeros /> left before TCS
              applies.
            </>
          )}
        </p>
      </div>

      <div className="border-border mt-4 grid grid-cols-2 gap-4 border-t pt-4">
        <Stat label="Total sent">
          <Money minor={s.totalInr} currency="INR" trimZeros />
        </Stat>
        <Stat
          label="TCS to claim back in ITR"
          hint={
            s.tcsCollectedInr !== s.tcsEstimatedInr ? (
              <>
                The rules predict <Money minor={s.tcsEstimatedInr} currency="INR" trimZeros />
              </>
            ) : undefined
          }
        >
          <Money minor={s.tcsToClaimInr} currency="INR" trimZeros />
        </Stat>
      </div>
    </Card>
  );
}

function Calculator({ page }: { page: RemittancePage }) {
  const remitters = useMemo(
    () => [...new Set(page.remittances.map((r) => r.remitterName))],
    [page.remittances],
  );
  const [remitter, setRemitter] = useState(remitters[0] ?? "");
  const [purpose, setPurpose] = useState<Purpose>("education");
  const [source, setSource] = useState<FundSource>("self");
  const [text, setText] = useState("");

  const amountInr = parseAmount(text, "INR");
  const valid = amountInr !== null && amountInr > 0n;
  const prior = priorInr(page.remittances, remitter, page.currentFy);
  const threshold = BigInt(page.rules.tcsThreshold.inrPaise);
  const above = valid ? amountAboveThreshold(amountInr, prior, threshold) : 0n;
  const tcs = valid
    ? estimateTcs({ purpose, source, amountInr, priorInrThisFy: prior, rules: page.rules })
    : 0n;
  const rate = tcsRateBps(purpose, source, page.rules);

  return (
    <Card className="p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Who is sending?" htmlFor="calc-remitter">
          <Select id="calc-remitter" value={remitter} onChange={(e) => setRemitter(e.target.value)}>
            {remitters.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
            <option value="">Someone who hasn&apos;t sent this year</option>
          </Select>
        </Field>
        <TextField
          id="calc-amount"
          label="Amount to send (₹)"
          kind="amount"
          value={text}
          onChange={setText}
        />
        <Field label="Purpose" htmlFor="calc-purpose">
          <Select
            id="calc-purpose"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value as Purpose)}
          >
            {PURPOSES.map((p) => (
              <option key={p} value={p}>
                {PURPOSE_LABELS[p]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Paid from" htmlFor="calc-source">
          <Select
            id="calc-source"
            value={source}
            onChange={(e) => setSource(e.target.value as FundSource)}
          >
            {FUND_SOURCES.map((s) => (
              <option key={s} value={s}>
                {SOURCE_LABELS[s]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="border-border mt-4 border-t pt-4" aria-live="polite">
        {valid ? (
          <>
            <p className="text-muted text-sm">Estimated TCS the bank will collect</p>
            <p className="mt-0.5 text-2xl font-semibold">
              <Money minor={tcs} currency="INR" />
            </p>
            <p className="text-muted mt-1 text-sm">
              {above === 0n ? (
                <>
                  Still inside the {formatMoney(threshold, "INR", { trimZeros: true })} threshold.
                </>
              ) : (
                <>
                  <Money minor={above} currency="INR" trimZeros /> of this is above the threshold,
                  taxed at {formatBps(rate)}.
                </>
              )}{" "}
              Already sent in FY {page.currentFy}: <Money minor={prior} currency="INR" trimZeros />.
              {page.midMarketToday ? (
                <>
                  {" "}
                  At today&apos;s mid-market rate that is about{" "}
                  <Money
                    minor={convert(amountInr, "INR", "USD", invertRate(page.midMarketToday))}
                    currency="USD"
                  />
                  .
                </>
              ) : null}
            </p>
            {tcs > 0n ? (
              <p className="text-muted mt-1 text-sm">
                TCS is not a cost: the remitter claims it back when filing their ITR.
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-muted text-sm">
            Enter an amount to see the TCS before you send. The threshold counts everything this
            person has sent in FY {page.currentFy}, for any purpose, through any bank.
          </p>
        )}
      </div>
    </Card>
  );
}

export function RemittanceBoard({ page }: { page: RemittancePage }) {
  const { today } = useLedgerData();
  const { pending, error, setError, run } = useAction();
  const [editingId, setEditingId] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState<RemittanceForm>(blank(today));
  const set = <K extends keyof RemittanceForm>(key: K, value: RemittanceForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const close = () => setEditingId(undefined);

  const current = page.summaries.filter((s) => s.indianFy === page.currentFy);
  const earlier = page.summaries.filter((s) => s.indianFy !== page.currentFy);
  const panByRemitter = new Map(
    page.remittances
      .filter((r) => r.panLast4)
      .map((r) => [remitterKey(r.remitterName), r.panLast4!]),
  );
  const remitterNames = [...new Set(page.remittances.map((r) => r.remitterName))];

  function openNew() {
    setError(null);
    setEditingId(null);
    const last = page.remittances[0];
    setForm({
      ...blank(today),
      remitterName: last?.remitterName ?? "",
      panLast4: last?.panLast4 ?? "",
      provider: last?.provider ?? "",
    });
  }

  function openEdit(r: RemittanceView) {
    setError(null);
    setEditingId(r.id);
    setForm({
      date: r.date,
      remitterName: r.remitterName,
      panLast4: r.panLast4 ?? "",
      purpose: r.purpose,
      sourceOfFunds: r.sourceOfFunds,
      inrAmount: toDecimalString(r.inrAmount, "INR"),
      usdAmount: toDecimalString(r.usdAmount, "USD"),
      provider: r.provider,
      feesInr: optional(r.feesInr),
      gstInr: optional(r.gstInr),
      tcsInr: optional(r.tcsInr),
      midMarketRate: r.midMarketRate ? r.midMarketRate.replace(/\.?0+$/, "") : "",
    });
  }

  // Live estimate for the transfer being typed, counting what this remitter sent before it.
  const typedInr = parseAmount(form.inrAmount, "INR");
  const formFy = /^\d{4}-\d{2}-\d{2}$/.test(form.date) ? indianFY(form.date) : page.currentFy;
  const estimate =
    typedInr !== null && typedInr > 0n
      ? estimateTcs({
          purpose: form.purpose,
          source: form.sourceOfFunds,
          amountInr: typedInr,
          priorInrThisFy: priorInr(
            page.remittances.filter((r) => r.date <= form.date),
            form.remitterName,
            formFy,
            editingId ?? undefined,
          ),
          rules: page.rules,
        })
      : null;

  const addButton = (
    <Button onClick={openNew}>
      <Plus /> Log a transfer
    </Button>
  );

  return (
    <>
      {page.remittances.length === 0 ? (
        <EmptyState
          icon={Send}
          title="No transfers logged yet"
          description="Log each transfer from India to see the LRS limit, the TCS threshold and what it really cost."
          action={addButton}
        />
      ) : (
        <>
          <Section
            title={`This year · FY ${page.currentFy}`}
            description="TCS and the LRS limit go by the remitter's PAN, so each person has their own totals."
          >
            {current.length === 0 ? (
              <Card className="text-muted p-4 text-sm">Nothing sent yet this financial year.</Card>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {current.map((s) => (
                  <SummaryCard key={`${s.indianFy}-${s.remitterName}`} s={s} />
                ))}
              </div>
            )}
          </Section>
        </>
      )}

      <Section title="Estimate before I send">
        <Calculator page={page} />
      </Section>

      {page.remittances.length > 0 && (
        <Section title="Transfers">
          <div className="mb-3 flex justify-end">{addButton}</div>
          <DataTable
            caption="Remittances, newest first"
            columns={[
              { label: "Date" },
              { label: "Remitter" },
              { label: "Sent", numeric: true },
              { label: "Received", numeric: true },
              { label: "Rate", numeric: true },
              { label: "Cost vs mid-market", numeric: true },
              { label: "TCS", numeric: true },
              { label: "Actions", hidden: true },
            ]}
          >
            {page.remittances.map((r) => (
              <tr key={r.id}>
                <th scope="row" className={`${cell} text-left font-normal whitespace-nowrap`}>
                  {formatDate(r.date)}
                  <span className="text-muted block text-xs">FY {r.indianFy}</span>
                </th>
                <td className={cell}>
                  {r.remitterName}
                  <span className="text-muted block text-xs">
                    {PURPOSE_LABELS[r.purpose].split(" /")[0]} ·{" "}
                    {r.sourceOfFunds === "loan" ? "loan" : "own funds"}
                    {r.provider ? ` · ${r.provider}` : ""}
                  </span>
                </td>
                <td className={numCell}>
                  <Money minor={r.inrAmount} currency="INR" />
                  {r.feesInr + r.gstInr > 0n ? (
                    <span className="text-muted block text-xs">
                      + <Money minor={r.feesInr + r.gstInr} currency="INR" /> fees &amp; GST
                    </span>
                  ) : null}
                </td>
                <td className={numCell}>
                  <Money minor={r.usdAmount} currency="USD" />
                </td>
                <td className={`${numCell} num whitespace-nowrap`}>
                  {rupeesPerDollar(r.effectiveRate)}
                  <span className="text-muted block text-xs">per $1</span>
                </td>
                <td className={numCell}>
                  {r.cost ? (
                    <>
                      <span className="num">{formatBps(r.cost.costBps)}</span>
                      <span className="text-muted block text-xs">
                        <Money minor={r.cost.costInr} currency="INR" />
                      </span>
                    </>
                  ) : (
                    <span className="text-muted">No rate</span>
                  )}
                </td>
                <td className={numCell}>
                  <Money minor={r.tcsInr} currency="INR" />
                  {r.tcsInr !== r.estimatedTcsInr ? (
                    <span className="mt-0.5 block">
                      <Chip tone="warn">
                        expected {formatMoney(r.estimatedTcsInr, "INR", { trimZeros: true })}
                      </Chip>
                    </span>
                  ) : null}
                </td>
                <td className={numCell}>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Edit transfer of ${formatDate(r.date)}`}
                    onClick={() => openEdit(r)}
                  >
                    Edit
                  </Button>
                </td>
              </tr>
            ))}
          </DataTable>
          <p className="text-muted mt-2 text-xs">
            Cost = what you paid (amount + fees + GST) beyond what the dollars were worth at the
            mid-market rate. TCS is shown separately because it is refundable.
          </p>
        </Section>
      )}

      {earlier.length > 0 && (
        <Section title="Earlier years">
          <div className="grid gap-3 sm:grid-cols-2">
            {earlier.map((s) => (
              <SummaryCard key={`${s.indianFy}-${s.remitterName}`} s={s} />
            ))}
          </div>
        </Section>
      )}

      <FormDialog
        open={editingId !== undefined}
        onClose={close}
        title={editingId ? "Edit transfer" : "Log a transfer"}
        pending={pending}
        error={error}
        submitLabel="Save transfer"
        onSubmit={() =>
          run(() => saveRemittanceAction(editingId ?? null, form), "Transfer saved", close)
        }
        onDelete={
          editingId
            ? () => {
                if (window.confirm("Delete this transfer?"))
                  run(() => deleteRemittanceAction(editingId), "Transfer deleted", close);
              }
            : undefined
        }
      >
        <TextField
          id="rem-date"
          label="Date"
          kind="date"
          required
          value={form.date}
          onChange={(v) => set("date", v)}
        />
        <div className="grid grid-cols-[1fr_8rem] gap-4">
          <TextField
            id="rem-remitter"
            label="Remitter"
            required
            maxLength={60}
            list="rem-remitters"
            placeholder="Whose account it left"
            value={form.remitterName}
            onChange={(v) =>
              setForm((f) => ({
                ...f,
                remitterName: v,
                panLast4: f.panLast4 || panByRemitter.get(remitterKey(v)) || "",
              }))
            }
          />
          <datalist id="rem-remitters">
            {remitterNames.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <TextField
            id="rem-pan"
            label="PAN, last 4"
            maxLength={4}
            placeholder="123F"
            value={form.panLast4 ?? ""}
            onChange={(v) => set("panLast4", v)}
          />
        </div>
        <Field label="Purpose" htmlFor="rem-purpose">
          <Select
            id="rem-purpose"
            value={form.purpose}
            onChange={(e) => set("purpose", e.target.value as Purpose)}
          >
            {PURPOSES.map((p) => (
              <option key={p} value={p}>
                {PURPOSE_LABELS[p]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Paid from" htmlFor="rem-source">
          <Select
            id="rem-source"
            value={form.sourceOfFunds}
            onChange={(e) => set("sourceOfFunds", e.target.value as FundSource)}
          >
            {FUND_SOURCES.map((s) => (
              <option key={s} value={s}>
                {SOURCE_LABELS[s]}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="rem-inr"
            label="INR converted (₹)"
            kind="amount"
            required
            hint="Without fees, GST or TCS"
            value={form.inrAmount}
            onChange={(v) => set("inrAmount", v)}
          />
          <TextField
            id="rem-usd"
            label="USD received ($)"
            kind="amount"
            required
            hint="What actually arrived"
            value={form.usdAmount}
            onChange={(v) => set("usdAmount", v)}
          />
        </div>
        <TextField
          id="rem-provider"
          label="Bank or provider"
          maxLength={60}
          placeholder="HDFC, SBI, Wise, Flywire…"
          value={form.provider ?? ""}
          onChange={(v) => set("provider", v)}
        />
        <div className="grid grid-cols-3 gap-3">
          <TextField
            id="rem-fees"
            label="Fees (₹)"
            kind="amount"
            value={form.feesInr ?? ""}
            onChange={(v) => set("feesInr", v)}
          />
          <TextField
            id="rem-gst"
            label="GST (₹)"
            kind="amount"
            value={form.gstInr ?? ""}
            onChange={(v) => set("gstInr", v)}
          />
          <TextField
            id="rem-tcs"
            label="TCS (₹)"
            kind="amount"
            value={form.tcsInr ?? ""}
            onChange={(v) => set("tcsInr", v)}
          />
        </div>
        {estimate !== null ? (
          <p className="text-muted -mt-2 text-xs" aria-live="polite">
            The rules predict {formatMoney(estimate, "INR")} of TCS on this transfer. Enter what the
            bank actually collected.
          </p>
        ) : null}
        <TextField
          id="rem-mid"
          label="Mid-market rate (₹ per $1)"
          kind="amount"
          placeholder="e.g. 85.40"
          hint="Leave blank to use the stored daily rate for that date."
          value={form.midMarketRate ?? ""}
          onChange={(v) => set("midMarketRate", v)}
        />
      </FormDialog>
    </>
  );
}

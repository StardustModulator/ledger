"use client";

import { CreditCard, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { useLedgerData } from "@/components/app/ledger-data";
import { Section } from "@/components/app/page-header";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDate, relativeDay } from "@/lib/dates";
import type { UtilisationBand } from "@/lib/f1/credit";
import { formatBps } from "@/lib/f1/rules";
import type { CardView, CreditScoreForm, CreditScoreView } from "@/server/data/f1/credit";
import { deleteCreditScoreAction, saveCreditScoreAction } from "../actions";
import { FormDialog, TextField, useAction } from "../form";
import { cell, Chip, DataTable, numCell, ProgressBar, type Tone } from "../ui";

const BAND: Record<UtilisationBand, { label: string; tone: Tone; advice: string }> = {
  great: {
    label: "Great",
    tone: "ok",
    advice: "Under 10% — exactly where you want it when the statement closes.",
  },
  ok: {
    label: "OK",
    tone: "warn",
    advice:
      "Under 30% is fine. Paying some off before the statement date would bring it under 10%.",
  },
  high: {
    label: "High",
    tone: "bad",
    advice: "Above 30% can pull your score down. Pay it down before the statement date.",
  },
};

/** Inline sparkline; the table below carries the same numbers for screen readers. */
function Sparkline({ scores }: { scores: CreditScoreView[] }) {
  if (scores.length < 2) return null;
  const values = scores.map((s) => s.score);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = Math.max(hi - lo, 1);
  const width = 280;
  const height = 56;
  const pad = 4;
  const points = values.map((v, i) => {
    const x = pad + (i * (width - 2 * pad)) / (values.length - 1);
    const y = height - pad - ((v - lo) * (height - 2 * pad)) / span;
    return [x, y] as const;
  });
  const [lastX, lastY] = points[points.length - 1];
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 h-14 w-full max-w-xs" aria-hidden>
      <polyline
        points={points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={lastX} cy={lastY} r="3.5" fill="var(--accent)" />
    </svg>
  );
}

export function CreditBoard({ cards, scores }: { cards: CardView[]; scores: CreditScoreView[] }) {
  const { today } = useLedgerData();
  const { pending, error, setError, run } = useAction();
  const [editingId, setEditingId] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState<CreditScoreForm>({ date: today, score: "", source: "" });
  const close = () => setEditingId(undefined);
  const latest = scores[scores.length - 1];
  const previous = scores[scores.length - 2];
  const change = latest && previous ? latest.score - previous.score : null;

  function openNew() {
    setError(null);
    setEditingId(null);
    setForm({ date: today, score: "", source: latest?.source ?? "" });
  }
  function openEdit(s: CreditScoreView) {
    setError(null);
    setEditingId(s.id);
    setForm({ date: s.date, score: String(s.score), source: s.source });
  }

  return (
    <>
      <Section title="Cards">
        {cards.length === 0 ? (
          <EmptyState
            icon={CreditCard}
            title="No credit card yet"
            description="Add your secured or student card as a credit-card account, with its limit, statement day and due day."
            action={
              <Link
                href="/accounts"
                className="text-accent-text text-sm font-medium hover:underline"
              >
                Go to Accounts
              </Link>
            }
          />
        ) : (
          <div className="flex flex-col gap-3">
            {cards.map((c) => {
              const band = c.band ? BAND[c.band] : null;
              return (
                <Card key={c.id} className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">{c.name}</h3>
                    {band ? <Chip tone={band.tone}>{band.label}</Chip> : null}
                  </div>
                  {c.utilisationBps !== null && c.creditLimit !== null && band ? (
                    <>
                      <p className="mt-2">
                        <span className="num text-3xl font-semibold tracking-tight">
                          {formatBps(c.utilisationBps)}
                        </span>
                        <span className="text-muted ml-2 text-sm">
                          used · <Money minor={c.owed} currency={c.currency} /> of{" "}
                          <Money minor={c.creditLimit} currency={c.currency} trimZeros />
                        </span>
                      </p>
                      <div className="mt-3">
                        <ProgressBar
                          label={`${c.name}: credit used`}
                          value={c.utilisationBps}
                          max={10_000}
                          tone={band.tone}
                          valueText={`${formatBps(c.utilisationBps)} of the limit`}
                        />
                      </div>
                      <p className="text-muted mt-2 text-sm">{band.advice}</p>
                    </>
                  ) : (
                    <p className="text-muted mt-2 text-sm">
                      Owed now: <Money minor={c.owed} currency={c.currency} />. Add the credit limit
                      to this account to see utilisation.
                    </p>
                  )}
                  <dl className="border-border mt-4 grid grid-cols-2 gap-4 border-t pt-4 text-sm">
                    <div>
                      <dt className="text-muted text-xs">Next statement</dt>
                      <dd className="mt-0.5 font-medium">
                        {c.nextStatement ? relativeDay(c.nextStatement, today) : "Day not set"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted text-xs">Next payment due</dt>
                      <dd className="mt-0.5 font-medium">
                        {c.nextDue ? relativeDay(c.nextDue, today) : "Day not set"}
                      </dd>
                    </div>
                  </dl>
                  <p className="text-muted mt-3 text-sm">
                    Pay the full statement balance by the due date, every month — you pay no
                    interest and build a clean payment history.
                  </p>
                </Card>
              );
            })}
          </div>
        )}
        <p className="text-muted mt-3 text-xs">
          After 6–12 months of on-time payments, ask the bank whether a secured card can graduate to
          a regular one and return your deposit.
        </p>
      </Section>

      <Section title="Credit score log">
        {scores.length === 0 ? (
          <EmptyState
            icon={CreditCard}
            title="No scores logged"
            description="Note your score once a month from your bank's app. A score usually appears after about six months of history."
            action={
              <Button onClick={openNew}>
                <Plus /> Log a score
              </Button>
            }
          />
        ) : (
          <>
            <Card className="mb-3 p-4">
              <p className="text-muted text-sm">Latest · {formatDate(latest.date)}</p>
              <p className="mt-1">
                <span className="num text-4xl font-semibold tracking-tight">{latest.score}</span>
                {change !== null ? (
                  <span
                    className={`num ml-3 text-sm ${change > 0 ? "text-positive" : change < 0 ? "text-negative" : "text-muted"}`}
                  >
                    {change > 0 ? `+${change}` : change < 0 ? `−${-change}` : "no change"} since{" "}
                    {formatDate(previous.date)}
                  </span>
                ) : null}
              </p>
              <Sparkline scores={scores} />
            </Card>
            <div className="mb-3 flex justify-end">
              <Button onClick={openNew}>
                <Plus /> Log a score
              </Button>
            </div>
            <DataTable
              caption="Credit scores, newest first"
              columns={[
                { label: "Date" },
                { label: "Score", numeric: true },
                { label: "Source" },
                { label: "Actions", hidden: true },
              ]}
            >
              {[...scores].reverse().map((s) => (
                <tr key={s.id}>
                  <th scope="row" className={`${cell} text-left font-normal whitespace-nowrap`}>
                    {formatDate(s.date)}
                  </th>
                  <td className={`${numCell} num font-medium`}>{s.score}</td>
                  <td className={`${cell} text-muted`}>{s.source || "—"}</td>
                  <td className={numCell}>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Edit score of ${formatDate(s.date)}`}
                      onClick={() => openEdit(s)}
                    >
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </DataTable>
          </>
        )}
      </Section>

      <FormDialog
        open={editingId !== undefined}
        onClose={close}
        title={editingId ? "Edit score" : "Log a score"}
        pending={pending}
        error={error}
        submitLabel="Save score"
        onSubmit={() =>
          run(() => saveCreditScoreAction(editingId ?? null, form), "Score saved", close)
        }
        onDelete={
          editingId
            ? () => run(() => deleteCreditScoreAction(editingId), "Score deleted", close)
            : undefined
        }
      >
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="score-date"
            label="Date"
            kind="date"
            required
            value={form.date}
            onChange={(v) => setForm((f) => ({ ...f, date: v }))}
          />
          <TextField
            id="score-value"
            label="Score (300–850)"
            kind="number"
            required
            maxLength={3}
            value={form.score}
            onChange={(v) => setForm((f) => ({ ...f, score: v }))}
          />
        </div>
        <TextField
          id="score-source"
          label="Where you saw it"
          maxLength={40}
          placeholder="Discover app, Credit Karma…"
          value={form.source}
          onChange={(v) => setForm((f) => ({ ...f, source: v }))}
        />
      </FormDialog>
    </>
  );
}

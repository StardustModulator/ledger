"use client";

import { Clock, Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { useLedgerData } from "@/components/app/ledger-data";
import { Section } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Segmented, Select, Textarea } from "@/components/ui/field";
import { formatDate } from "@/lib/dates";
import { formatHours, type WeekSummary } from "@/lib/f1/work";
import type {
  AuthorizationForm,
  AuthorizationView,
  ShiftForm,
  ShiftView,
  TermForm,
  TermView,
  WorkPage,
} from "@/server/data/f1/work";
import {
  deleteAuthorizationAction,
  deleteShiftAction,
  deleteTermAction,
  saveAuthorizationAction,
  saveShiftAction,
  saveTermAction,
} from "../actions";
import { FormDialog, TextField, useAction } from "../form";
import { cell, Chip, DataTable, Notice, numCell, ProgressBar, type Tone } from "../ui";

const AUTH_LABELS: Record<AuthorizationView["type"], string> = {
  on_campus: "On-campus job",
  CPT: "CPT",
  OPT: "OPT",
  STEM_OPT: "STEM OPT",
};
const statusTone: Record<WeekSummary["status"], Tone> = { ok: "ok", warn: "warn", over: "bad" };

function weekLabel(week: WeekSummary): string {
  if (week.kind === "break") return "Break — no cap";
  if (week.status === "over") return "Over the cap";
  if (week.status === "warn") return "Close to the cap";
  return "Within the cap";
}

type Editor =
  | { kind: "shift"; id: string | null }
  | { kind: "term"; id: string | null }
  | { kind: "authorization"; id: string | null }
  | null;

export function WorkBoard({ page }: { page: WorkPage }) {
  const { today } = useLedgerData();
  const { pending, error, setError, run } = useAction();
  const [editor, setEditor] = useState<Editor>(null);
  const [shift, setShift] = useState<ShiftForm>({
    date: today,
    employer: "",
    hours: "",
    isOnCampus: true,
  });
  const [term, setTerm] = useState<TermForm>({ name: "", start: "", end: "", kind: "in_session" });
  const [auth, setAuth] = useState<AuthorizationForm>({
    type: "CPT",
    employer: "",
    start: "",
    end: "",
    notes: "",
  });
  const close = () => setEditor(null);
  const open = (next: Editor) => {
    setError(null);
    setEditor(next);
  };

  const { thisWeek: week, limits } = page;
  const cap = limits.weeklyCap * 100;
  const capped = week.kind === "in_session";
  const left = cap - week.onCampusHours;

  function newShift() {
    setShift({
      date: today,
      employer: page.shifts[0]?.employer ?? "",
      hours: "",
      isOnCampus: page.shifts[0]?.isOnCampus ?? true,
    });
    open({ kind: "shift", id: null });
  }
  function editShift(s: ShiftView) {
    setShift({
      date: s.date,
      employer: s.employer,
      hours: formatHours(s.hours),
      isOnCampus: s.isOnCampus,
    });
    open({ kind: "shift", id: s.id });
  }
  function editTerm(t: TermView | null) {
    setTerm(
      t
        ? { name: t.name, start: t.start, end: t.end, kind: t.kind }
        : { name: "", start: "", end: "", kind: "in_session" },
    );
    open({ kind: "term", id: t?.id ?? null });
  }
  function editAuth(a: AuthorizationView | null) {
    setAuth(
      a
        ? { type: a.type, employer: a.employer, start: a.start, end: a.end ?? "", notes: a.notes }
        : { type: "CPT", employer: "", start: "", end: "", notes: "" },
    );
    open({ kind: "authorization", id: a?.id ?? null });
  }

  return (
    <>
      {capped && week.status === "over" ? (
        <Notice tone="bad" title={`Over ${limits.weeklyCap} hours this week`}>
          You have logged {formatHours(week.onCampusHours)} on-campus hours while school is in
          session. Stop taking shifts this week and talk to your supervisor and OIS.
        </Notice>
      ) : null}

      <Card className="mb-8 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-muted text-sm">
              This week · {formatDate(week.weekStart, "day")} – {formatDate(week.weekEnd, "day")}
            </p>
            <p className="mt-1">
              <span
                className={`num text-5xl font-semibold tracking-tight ${
                  capped && week.status === "over"
                    ? "text-negative"
                    : capped && week.status === "warn"
                      ? "text-warning"
                      : ""
                }`}
              >
                {formatHours(week.onCampusHours)}
              </span>
              <span className="text-muted ml-2 text-lg">
                {capped ? `of ${limits.weeklyCap} hours` : "hours"}
              </span>
            </p>
          </div>
          <Button onClick={newShift}>
            <Plus /> Add shift
          </Button>
        </div>
        <div className="mt-4">
          <ProgressBar
            label="On-campus hours this week"
            value={week.onCampusHours}
            max={cap}
            tone={capped ? statusTone[week.status] : "neutral"}
            valueText={`${formatHours(week.onCampusHours)} of ${limits.weeklyCap} hours`}
          />
        </div>
        <p className="text-muted mt-3 text-sm">
          {!capped
            ? "Official break this week — the weekly cap doesn't apply."
            : week.status === "over"
              ? `${formatHours(-left)} h over the cap.`
              : week.status === "warn"
                ? `Careful: only ${formatHours(left)} h left before the ${limits.weeklyCap} h cap.`
                : `${formatHours(left)} h left this week.`}
          {week.offCampusHours > 0
            ? ` Plus ${formatHours(week.offCampusHours)} h of authorised off-campus work.`
            : ""}
        </p>
      </Card>

      <Section title="Recent weeks">
        {page.weeks.length === 0 ? (
          <EmptyState
            icon={Clock}
            title="No shifts logged yet"
            description={`Add each shift and the app keeps a running total against the ${limits.weeklyCap}-hour week.`}
            action={
              <Button onClick={newShift}>
                <Plus /> Add shift
              </Button>
            }
          />
        ) : (
          <DataTable
            caption="Hours per week, newest first"
            columns={[
              { label: "Week" },
              { label: "On campus", numeric: true },
              { label: "Off campus", numeric: true },
              { label: "Status" },
            ]}
          >
            {page.weeks.slice(0, 12).map((w) => (
              <tr key={w.weekStart}>
                <th scope="row" className={`${cell} text-left font-normal whitespace-nowrap`}>
                  {formatDate(w.weekStart, "day")} – {formatDate(w.weekEnd)}
                </th>
                <td className={`${numCell} num`}>{formatHours(w.onCampusHours)} h</td>
                <td className={`${numCell} num text-muted`}>
                  {w.offCampusHours > 0 ? `${formatHours(w.offCampusHours)} h` : "—"}
                </td>
                <td className={cell}>
                  <Chip tone={w.kind === "break" ? "neutral" : statusTone[w.status]}>
                    {weekLabel(w)}
                  </Chip>
                </td>
              </tr>
            ))}
          </DataTable>
        )}
      </Section>

      {page.shifts.length > 0 && (
        <Section title="Shifts">
          <DataTable
            caption="Shifts, newest first"
            columns={[
              { label: "Date" },
              { label: "Employer" },
              { label: "Hours", numeric: true },
              { label: "Actions", hidden: true },
            ]}
          >
            {page.shifts.slice(0, 30).map((s) => (
              <tr key={s.id}>
                <th scope="row" className={`${cell} text-left font-normal whitespace-nowrap`}>
                  {formatDate(s.date, "day")}
                </th>
                <td className={cell}>
                  {s.employer} {!s.isOnCampus ? <Chip>Off campus</Chip> : null}
                </td>
                <td className={`${numCell} num`}>{formatHours(s.hours)}</td>
                <td className={numCell}>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Edit shift on ${formatDate(s.date)}`}
                    onClick={() => editShift(s)}
                  >
                    Edit
                  </Button>
                </td>
              </tr>
            ))}
          </DataTable>
        </Section>
      )}

      <Section
        title="Academic calendar"
        description="Tell the app when school is in session and when it is on an official break. A week counts as a break only if every day of it is inside one; anything else is treated as in session."
      >
        <Card className="divide-border divide-y">
          {page.terms.length === 0 ? (
            <p className="text-muted p-4 text-sm">
              No dates yet. Until you add them, every week is treated as in session.
            </p>
          ) : (
            page.terms.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-medium">
                    {t.name}{" "}
                    <Chip tone={t.kind === "break" ? "ok" : "neutral"}>
                      {t.kind === "break" ? "Break" : "In session"}
                    </Chip>
                  </p>
                  <p className="text-muted text-sm">
                    {formatDate(t.start)} – {formatDate(t.end)}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Edit ${t.name}`}
                  onClick={() => editTerm(t)}
                >
                  Edit
                </Button>
              </div>
            ))
          )}
        </Card>
        <Button variant="secondary" className="mt-3" onClick={() => editTerm(null)}>
          <Plus /> Add term or break
        </Button>
      </Section>

      <Section
        title="Work authorisations"
        description="Off-campus shifts can only be logged on dates covered by a CPT, OPT or STEM OPT authorisation."
      >
        <Card className="divide-border divide-y">
          {page.authorizations.length === 0 ? (
            <p className="text-muted p-4 text-sm">No authorisations entered.</p>
          ) : (
            page.authorizations.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-medium">
                    {AUTH_LABELS[a.type]}
                    {a.employer ? ` · ${a.employer}` : ""}
                  </p>
                  <p className="text-muted text-sm">
                    {formatDate(a.start)} – {a.end ? formatDate(a.end) : "no end date"}
                    {a.notes ? ` · ${a.notes}` : ""}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Edit ${AUTH_LABELS[a.type]} authorisation`}
                  onClick={() => editAuth(a)}
                >
                  Edit
                </Button>
              </div>
            ))
          )}
        </Card>
        <Button variant="secondary" className="mt-3" onClick={() => editAuth(null)}>
          <Plus /> Add authorisation
        </Button>
      </Section>

      <FormDialog
        open={editor?.kind === "shift"}
        onClose={close}
        title={editor?.id ? "Edit shift" : "Add shift"}
        pending={pending}
        error={error}
        submitLabel="Save shift"
        onSubmit={() => run(() => saveShiftAction(editor?.id ?? null, shift), "Shift saved", close)}
        onDelete={
          editor?.id
            ? () => run(() => deleteShiftAction(editor.id!), "Shift deleted", close)
            : undefined
        }
      >
        <Segmented
          name="shift-place"
          label="Where was the shift?"
          value={shift.isOnCampus ? "on" : "off"}
          onChange={(v) => setShift((s) => ({ ...s, isOnCampus: v === "on" }))}
          options={[
            { value: "on", label: "On campus" },
            { value: "off", label: "Off campus" },
          ]}
        />
        <div className="grid grid-cols-[1fr_7rem] gap-4">
          <TextField
            id="shift-date"
            label="Date"
            kind="date"
            required
            value={shift.date}
            onChange={(v) => setShift((s) => ({ ...s, date: v }))}
          />
          <TextField
            id="shift-hours"
            label="Hours"
            kind="amount"
            required
            placeholder="4"
            value={shift.hours}
            onChange={(v) => setShift((s) => ({ ...s, hours: v }))}
          />
        </div>
        <TextField
          id="shift-employer"
          label="Employer"
          required
          maxLength={60}
          list="shift-employers"
          value={shift.employer}
          onChange={(v) => setShift((s) => ({ ...s, employer: v }))}
        />
        <datalist id="shift-employers">
          {page.employers.map((e) => (
            <option key={e} value={e} />
          ))}
        </datalist>
      </FormDialog>

      <FormDialog
        open={editor?.kind === "term"}
        onClose={close}
        title={editor?.id ? "Edit term or break" : "Add term or break"}
        pending={pending}
        error={error}
        onSubmit={() =>
          run(() => saveTermAction(editor?.id ?? null, term), "Calendar saved", close)
        }
        onDelete={
          editor?.id
            ? () => run(() => deleteTermAction(editor.id!), "Removed from the calendar", close)
            : undefined
        }
      >
        <Segmented
          name="term-kind"
          label="Kind of period"
          value={term.kind}
          onChange={(v) => setTerm((t) => ({ ...t, kind: v }))}
          options={[
            { value: "in_session", label: "In session" },
            { value: "break", label: "Official break" },
          ]}
        />
        <TextField
          id="term-name"
          label="Name"
          required
          maxLength={60}
          placeholder={term.kind === "break" ? "Winter break" : "Fall 2026"}
          value={term.name}
          onChange={(v) => setTerm((t) => ({ ...t, name: v }))}
        />
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="term-start"
            label="First day"
            kind="date"
            required
            value={term.start}
            onChange={(v) => setTerm((t) => ({ ...t, start: v }))}
          />
          <TextField
            id="term-end"
            label="Last day"
            kind="date"
            required
            value={term.end}
            onChange={(v) => setTerm((t) => ({ ...t, end: v }))}
          />
        </div>
      </FormDialog>

      <FormDialog
        open={editor?.kind === "authorization"}
        onClose={close}
        title={editor?.id ? "Edit authorisation" : "Add authorisation"}
        pending={pending}
        error={error}
        onSubmit={() =>
          run(() => saveAuthorizationAction(editor?.id ?? null, auth), "Authorisation saved", close)
        }
        onDelete={
          editor?.id
            ? () => run(() => deleteAuthorizationAction(editor.id!), "Authorisation deleted", close)
            : undefined
        }
      >
        <Field label="Type" htmlFor="auth-type">
          <Select
            id="auth-type"
            value={auth.type}
            onChange={(e) =>
              setAuth((a) => ({ ...a, type: e.target.value as AuthorizationForm["type"] }))
            }
          >
            {(Object.keys(AUTH_LABELS) as AuthorizationView["type"][]).map((t) => (
              <option key={t} value={t}>
                {AUTH_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <TextField
          id="auth-employer"
          label="Employer"
          maxLength={60}
          value={auth.employer ?? ""}
          onChange={(v) => setAuth((a) => ({ ...a, employer: v }))}
        />
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="auth-start"
            label="Start date"
            kind="date"
            required
            value={auth.start}
            onChange={(v) => setAuth((a) => ({ ...a, start: v }))}
          />
          <TextField
            id="auth-end"
            label="End date"
            kind="date"
            value={auth.end ?? ""}
            onChange={(v) => setAuth((a) => ({ ...a, end: v }))}
          />
        </div>
        <Field label="Notes" htmlFor="auth-notes">
          <Textarea
            id="auth-notes"
            maxLength={300}
            value={auth.notes ?? ""}
            onChange={(e) => setAuth((a) => ({ ...a, notes: e.target.value }))}
          />
        </Field>
      </FormDialog>
    </>
  );
}

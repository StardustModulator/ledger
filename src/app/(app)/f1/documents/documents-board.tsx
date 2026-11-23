"use client";

import { IdCard, Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/app/empty-state";
import { useLedgerData } from "@/components/app/ledger-data";
import { Section } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/field";
import { diffDays, formatDate } from "@/lib/dates";
import { docStatus, type DocStatus } from "@/lib/f1/timeline";
import type {
  DocForm,
  DocKind,
  DocView,
  F1Profile,
  F1ProfileForm,
} from "@/server/data/f1/documents";
import { deleteDocAction, saveDocAction, saveF1ProfileAction } from "../actions";
import { FormDialog, TextField, useAction } from "../form";
import { Chip, type Tone } from "../ui";

export type Milestone = {
  id: string;
  title: string;
  date: string;
  endDate?: string;
  tone: Tone;
  chip: string;
  detail: string;
};

const KIND_LABELS: Record<DocKind, string> = {
  passport: "Passport",
  visa: "F-1 visa",
  i20: "I-20",
  travel_signature: "Travel signature",
  ead: "EAD card",
  ssn_card: "Social Security card",
  other: "Other document",
};
const STATUS: Record<DocStatus, { label: string; tone: Tone }> = {
  ok: { label: "OK", tone: "ok" },
  due_soon: { label: "Due soon", tone: "warn" },
  expired: { label: "Expired", tone: "bad" },
  no_expiry: { label: "No expiry", tone: "neutral" },
};

const blank: DocForm = {
  kind: "passport",
  numberLast4: "",
  issueDate: "",
  expiryDate: "",
  remindDaysBefore: "90",
};

function expiryText(expiry: string, today: string): string {
  const days = diffDays(today, expiry);
  if (days < 0) return `Expired ${formatDate(expiry)}`;
  if (days === 0) return "Expires today";
  return `Expires ${formatDate(expiry)} · in ${days} ${days === 1 ? "day" : "days"}`;
}

export function DocumentsBoard({
  docs,
  profile,
  milestones,
}: {
  docs: DocView[];
  profile: F1Profile;
  milestones: Milestone[];
}) {
  const { today } = useLedgerData();
  const { pending, error, setError, run } = useAction();
  const [editingId, setEditingId] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState<DocForm>(blank);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileForm, setProfileForm] = useState<F1ProfileForm>({
    programStart: "",
    programEnd: "",
    firstUsEntry: "",
  });
  const set = <K extends keyof DocForm>(key: K, value: DocForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const close = () => setEditingId(undefined);

  function openNew() {
    setError(null);
    setEditingId(null);
    setForm(blank);
  }
  function openEdit(d: DocView) {
    setError(null);
    setEditingId(d.id);
    setForm({
      kind: d.kind,
      numberLast4: d.numberLast4 ?? "",
      issueDate: d.issueDate ?? "",
      expiryDate: d.expiryDate ?? "",
      remindDaysBefore: String(d.remindDaysBefore),
    });
  }
  function openProfile() {
    setError(null);
    setProfileForm({
      programStart: profile.programStart ?? "",
      programEnd: profile.programEnd ?? "",
      firstUsEntry: profile.firstUsEntry ?? "",
    });
    setProfileOpen(true);
  }

  const addButton = (
    <Button onClick={openNew}>
      <Plus /> Add document
    </Button>
  );
  const isSignature = form.kind === "travel_signature";

  return (
    <>
      <Section title="Documents">
        {docs.length === 0 ? (
          <EmptyState
            icon={IdCard}
            title="No documents yet"
            description="Add your passport, visa and I-20 to see what expires next. Only the last 4 characters of a number are ever stored."
            action={addButton}
          />
        ) : (
          <>
            <ol className="flex flex-col gap-3">
              {docs.map((d) => {
                const status = STATUS[docStatus(d.expiryDate, d.remindDaysBefore, today)];
                return (
                  <li key={d.id}>
                    <Card className="flex items-center justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-medium">
                          {KIND_LABELS[d.kind]}
                          {d.numberLast4 ? (
                            <span className="text-muted num text-sm font-normal">
                              ····{d.numberLast4}
                            </span>
                          ) : null}
                          <Chip tone={status.tone}>{status.label}</Chip>
                        </p>
                        <p className="text-muted mt-0.5 text-sm">
                          {d.expiryDate
                            ? expiryText(d.expiryDate, today)
                            : d.issueDate
                              ? `${isSignatureKind(d.kind) ? "Signed" : "Issued"} ${formatDate(d.issueDate)}`
                              : ""}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Edit ${KIND_LABELS[d.kind]}`}
                        onClick={() => openEdit(d)}
                      >
                        Edit
                      </Button>
                    </Card>
                  </li>
                );
              })}
            </ol>
            <div className="mt-3">{addButton}</div>
          </>
        )}
      </Section>

      <Section
        title="Programme dates"
        description="Used to work out the CPT and OPT dates below, and the presence counter in Tax season."
      >
        <Card className="p-4">
          <dl className="grid gap-3 sm:grid-cols-3">
            {(
              [
                ["Programme start", profile.programStart],
                ["Programme end", profile.programEnd],
                ["First US entry", profile.firstUsEntry],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className="text-muted text-xs">{label}</dt>
                <dd className="mt-0.5 font-medium">{value ? formatDate(value) : "Not set"}</dd>
              </div>
            ))}
          </dl>
          <Button variant="secondary" size="sm" className="mt-4" onClick={openProfile}>
            Edit programme dates
          </Button>
        </Card>
      </Section>

      <Section title="Windows and milestones">
        {milestones.length === 0 ? (
          <Card className="text-muted p-4 text-sm">
            Add your programme dates to see when CPT becomes possible and when the OPT window opens.
            Add a travel signature document to track how fresh it is.
          </Card>
        ) : (
          <ul className="flex flex-col gap-3">
            {milestones.map((m) => (
              <li key={m.id}>
                <Card className="p-4">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {m.title} <Chip tone={m.tone}>{m.chip}</Chip>
                  </p>
                  <p className="mt-1 text-sm">
                    {m.endDate
                      ? `${formatDate(m.date)} – ${formatDate(m.endDate)}`
                      : formatDate(m.date)}
                  </p>
                  <p className="text-muted mt-1 text-sm">{m.detail}</p>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <FormDialog
        open={editingId !== undefined}
        onClose={close}
        title={editingId ? "Edit document" : "Add document"}
        pending={pending}
        error={error}
        submitLabel="Save document"
        onSubmit={() => run(() => saveDocAction(editingId ?? null, form), "Document saved", close)}
        onDelete={
          editingId
            ? () => {
                if (window.confirm("Delete this document?"))
                  run(() => deleteDocAction(editingId), "Document deleted", close);
              }
            : undefined
        }
      >
        <div className="grid grid-cols-[1fr_8rem] gap-4">
          <Field label="Document" htmlFor="doc-kind">
            <Select
              id="doc-kind"
              value={form.kind}
              onChange={(e) => set("kind", e.target.value as DocKind)}
            >
              {(Object.keys(KIND_LABELS) as DocKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </Select>
          </Field>
          <TextField
            id="doc-last4"
            label="Number, last 4"
            maxLength={4}
            value={form.numberLast4}
            onChange={(v) => set("numberLast4", v)}
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id="doc-issued"
            label={isSignature ? "Signed on" : "Issue date"}
            kind="date"
            value={form.issueDate}
            onChange={(v) => set("issueDate", v)}
          />
          <TextField
            id="doc-expiry"
            label={form.kind === "i20" ? "Programme end date" : "Expiry date"}
            kind="date"
            hint={isSignature ? "Leave blank — it's worked out for you" : undefined}
            value={form.expiryDate}
            onChange={(v) => set("expiryDate", v)}
          />
        </div>
        <TextField
          id="doc-remind"
          label="Flag as due soon (days before expiry)"
          kind="number"
          maxLength={3}
          value={form.remindDaysBefore ?? ""}
          onChange={(v) => set("remindDaysBefore", v)}
        />
      </FormDialog>

      <FormDialog
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        title="Programme dates"
        description="Copy these from your I-20 and your passport stamp or I-94."
        pending={pending}
        error={error}
        submitLabel="Save dates"
        onSubmit={() =>
          run(
            () => saveF1ProfileAction(profileForm),
            "Dates saved",
            () => setProfileOpen(false),
          )
        }
      >
        <TextField
          id="profile-start"
          label="Programme start date"
          kind="date"
          value={profileForm.programStart}
          onChange={(v) => setProfileForm((f) => ({ ...f, programStart: v }))}
        />
        <TextField
          id="profile-end"
          label="Programme end date"
          kind="date"
          value={profileForm.programEnd}
          onChange={(v) => setProfileForm((f) => ({ ...f, programEnd: v }))}
        />
        <TextField
          id="profile-entry"
          label="First entry to the US as F-1"
          kind="date"
          value={profileForm.firstUsEntry}
          onChange={(v) => setProfileForm((f) => ({ ...f, firstUsEntry: v }))}
        />
      </FormDialog>
    </>
  );
}

const isSignatureKind = (kind: DocKind) => kind === "travel_signature";

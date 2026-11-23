"use client";

import { Plane, Plus } from "lucide-react";
import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/app/empty-state";
import { useLedgerData } from "@/components/app/ledger-data";
import { Section } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { diffDays, formatDate } from "@/lib/dates";
import { TAX_CHECKLIST, type ChecklistId } from "@/lib/f1/tax";
import type { StayForm, StayView } from "@/server/data/f1/tax";
import { deleteStayAction, saveStayAction, setChecklistItemAction } from "../actions";
import { FormDialog, TextField, useAction } from "../form";

export function TaxBoard({
  year,
  checked,
  stays,
}: {
  year: number;
  checked: ChecklistId[];
  stays: StayView[];
}) {
  const { today } = useLedgerData();
  const router = useRouter();
  const { pending, error, setError, run } = useAction();
  const [, startToggle] = useTransition();
  const [ticked, setTicked] = useOptimistic(checked);
  const [editingId, setEditingId] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState<StayForm>({ dateIn: "", dateOut: "" });
  const close = () => setEditingId(undefined);

  function toggle(id: ChecklistId, done: boolean) {
    startToggle(async () => {
      setTicked(done ? [...ticked, id] : ticked.filter((i) => i !== id));
      const res = await setChecklistItemAction(year, id, done);
      if (!res.ok) toast("Couldn't save that tick. Try again.", { tone: "error" });
      router.refresh();
    });
  }
  function openNew() {
    setError(null);
    setEditingId(null);
    setForm({ dateIn: "", dateOut: "" });
  }
  function openEdit(s: StayView) {
    setError(null);
    setEditingId(s.id);
    setForm({ dateIn: s.dateIn, dateOut: s.dateOut ?? "" });
  }

  return (
    <>
      <Section title={`Checklist for ${year}`}>
        <Card className="divide-border divide-y">
          {TAX_CHECKLIST.map((item) => (
            <div key={item.id} className="flex items-start gap-3 p-4">
              <input
                id={`check-${item.id}`}
                type="checkbox"
                checked={ticked.includes(item.id)}
                onChange={(e) => toggle(item.id, e.target.checked)}
                aria-describedby={`check-${item.id}-detail`}
                className="accent-accent-solid mt-0.5 size-5 shrink-0"
              />
              <div>
                <label htmlFor={`check-${item.id}`} className="cursor-pointer font-medium">
                  {item.label}
                </label>
                <p id={`check-${item.id}-detail`} className="text-muted mt-0.5 text-sm">
                  {item.detail}
                </p>
              </div>
            </div>
          ))}
        </Card>
      </Section>

      <Section
        title="Travel log"
        description="Each stay in the US. Arrival and departure days both count as days present (Form 8843 asks for the total)."
      >
        {stays.length === 0 ? (
          <EmptyState
            icon={Plane}
            title="No stays logged"
            description="Add the day you arrived. Leave the departure blank while you are still in the US."
            action={
              <Button onClick={openNew}>
                <Plus /> Add a stay
              </Button>
            }
          />
        ) : (
          <>
            <Card className="divide-border divide-y">
              {stays.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 p-4">
                  <div>
                    <p className="font-medium">
                      {formatDate(s.dateIn)} –{" "}
                      {s.dateOut ? formatDate(s.dateOut) : "still in the US"}
                    </p>
                    <p className="text-muted num text-sm">
                      {diffDays(s.dateIn, s.dateOut ?? today) + 1} days
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Edit stay from ${formatDate(s.dateIn)}`}
                    onClick={() => openEdit(s)}
                  >
                    Edit
                  </Button>
                </div>
              ))}
            </Card>
            <Button variant="secondary" className="mt-3" onClick={openNew}>
              <Plus /> Add a stay
            </Button>
          </>
        )}
      </Section>

      <FormDialog
        open={editingId !== undefined}
        onClose={close}
        title={editingId ? "Edit stay" : "Add a stay"}
        description="Use the dates stamped in your passport or shown on your I-94 travel history."
        pending={pending}
        error={error}
        submitLabel="Save stay"
        onSubmit={() => run(() => saveStayAction(editingId ?? null, form), "Stay saved", close)}
        onDelete={
          editingId
            ? () => run(() => deleteStayAction(editingId), "Stay deleted", close)
            : undefined
        }
      >
        <TextField
          id="stay-in"
          label="Arrived in the US"
          kind="date"
          required
          value={form.dateIn}
          onChange={(v) => setForm((f) => ({ ...f, dateIn: v }))}
        />
        <TextField
          id="stay-out"
          label="Left the US"
          kind="date"
          hint="Leave blank if you are still there."
          value={form.dateOut}
          onChange={(v) => setForm((f) => ({ ...f, dateOut: v }))}
        />
      </FormDialog>
    </>
  );
}

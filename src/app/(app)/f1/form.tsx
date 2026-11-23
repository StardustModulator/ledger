"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormError } from "@/components/auth/auth-frame";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";

type Result = { ok: boolean; error?: string };

/** Runs a server action, shows its error inline or a toast on success, then refreshes the page. */
export function useAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<Result>, message: string, onDone?: () => void) =>
    startTransition(async () => {
      setError(null);
      const res = await action();
      if (!res.ok) {
        setError(
          res.error === "unauthenticated"
            ? "Your session has ended. Unlock the app and try again."
            : (res.error ?? "Something went wrong"),
        );
        return;
      }
      onDone?.();
      toast(message);
      router.refresh();
    });
  return { pending, error, setError, run };
}

/** Add/edit dialog: a form, its error line, a save button and (when editing) a delete button. */
export function FormDialog({
  open,
  onClose,
  title,
  description,
  onSubmit,
  pending,
  error,
  submitLabel = "Save",
  onDelete,
  deleteLabel = "Delete",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  onSubmit: () => void;
  pending: boolean;
  error: string | null;
  submitLabel?: string;
  onDelete?: () => void;
  deleteLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={title} description={description}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {children}
          <FormError message={error} />
          <Button type="submit" size="lg" disabled={pending}>
            {submitLabel}
          </Button>
          {onDelete ? (
            <Button variant="danger" disabled={pending} onClick={onDelete}>
              {deleteLabel}
            </Button>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Label + input. `kind="amount"` gives a right-sized decimal keypad and tabular figures. */
export function TextField({
  id,
  label,
  value,
  onChange,
  kind = "text",
  required,
  hint,
  placeholder,
  maxLength,
  list,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  kind?: "text" | "amount" | "date" | "number";
  required?: boolean;
  hint?: string;
  placeholder?: string;
  maxLength?: number;
  list?: string;
  className?: string;
}) {
  return (
    <Field label={label} htmlFor={id} hint={hint} className={className}>
      <Input
        id={id}
        type={kind === "date" ? "date" : "text"}
        inputMode={kind === "amount" ? "decimal" : kind === "number" ? "numeric" : undefined}
        autoComplete="off"
        required={required}
        placeholder={placeholder ?? (kind === "amount" ? "0.00" : undefined)}
        maxLength={maxLength}
        list={list}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={kind === "amount" || kind === "number" ? "num" : undefined}
      />
    </Field>
  );
}

/** A labelled checkbox row. */
export function CheckField({
  id,
  label,
  checked,
  onChange,
  hint,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="flex cursor-pointer items-center gap-3 text-sm">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="accent-accent-solid size-5 shrink-0"
        />
        {label}
      </label>
      {hint ? <p className="text-muted mt-1 ml-8 text-xs">{hint}</p> : null}
    </div>
  );
}

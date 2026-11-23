"use client";

import { useRouter } from "next/navigation";
import { useSyncExternalStore, useTransition } from "react";
import { undoAction } from "@/app/(app)/transactions/actions";

type Toast = { id: number; message: string; undoId?: string; tone?: "default" | "error" };

const UNDO_WINDOW_MS = 10_000;
let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

/** Shows a toast. With `undoId`, it carries an Undo button for 10 seconds. */
export function toast(message: string, opts: { undoId?: string; tone?: Toast["tone"] } = {}) {
  const id = nextId++;
  toasts = [...toasts.slice(-2), { id, message, ...opts }];
  emit();
  window.setTimeout(() => dismiss(id), opts.undoId ? UNDO_WINDOW_MS : 4000);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const EMPTY: Toast[] = [];

export function Toaster() {
  const items = useSyncExternalStore(
    subscribe,
    () => toasts,
    () => EMPTY,
  );
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[calc(4rem+env(safe-area-inset-top))] z-[60] flex flex-col items-center gap-2 px-4 lg:top-auto lg:bottom-6"
    >
      {items.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`shadow-card pointer-events-auto flex w-full max-w-sm animate-[sheet-in_200ms_var(--ease-out-soft)] items-center gap-3 rounded-xl border px-4 py-3 text-sm ${
            t.tone === "error"
              ? "border-negative/40 bg-elevated text-negative"
              : "border-border bg-elevated"
          }`}
        >
          <span className="flex-1">{t.message}</span>
          {t.undoId && (
            <button
              type="button"
              disabled={pending}
              className="text-accent-text hover:bg-border/60 rounded-lg px-2 py-1 font-semibold"
              onClick={() =>
                startTransition(async () => {
                  const res = await undoAction(t.undoId!);
                  dismiss(t.id);
                  if (res.ok) {
                    toast("Undone");
                    router.refresh();
                  } else toast(res.error, { tone: "error" });
                })
              }
            >
              Undo
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

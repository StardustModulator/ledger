"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { QuickAdd, type MoreOptions } from "./quick-add";
import { TransactionForm } from "./transaction-form";

type Defaults = { accountId?: string; kind?: "expense" | "income" | "transfer" };
type State = { open: boolean; defaults?: Defaults; key: number; full: MoreOptions | null };
const Ctx = createContext<((defaults?: Defaults) => void) | null>(null);

/** Opens the "add transaction" sheet from anywhere in the app. */
export function useAddTransaction() {
  const open = useContext(Ctx);
  if (!open) throw new Error("useAddTransaction must be used inside <AddTransactionProvider>");
  return open;
}

export function AddTransactionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>({ open: false, key: 0, full: null });
  const openAdd = useCallback(
    (defaults?: Defaults) =>
      setState((s) => ({ open: true, defaults, key: s.key + 1, full: null })),
    [],
  );
  const close = () => setState((s) => ({ ...s, open: false }));

  // Keyboard shortcut: "n" opens the sheet (unless typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== "n" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      openAdd();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openAdd]);

  // Transfers and income start in the full form; everyday spending starts on the keypad.
  const full =
    state.full !== null ||
    (state.defaults?.kind !== undefined && state.defaults.kind !== "expense");

  return (
    <Ctx.Provider value={openAdd}>
      {children}
      <Dialog open={state.open} onOpenChange={(open) => setState((s) => ({ ...s, open }))}>
        <DialogContent title="Add transaction">
          {full ? (
            <TransactionForm
              key={state.key}
              defaults={{ ...state.defaults, ...(state.full ?? {}) }}
              onDone={close}
            />
          ) : (
            <QuickAdd
              key={state.key}
              defaults={state.defaults}
              onDone={close}
              onMore={(values) => setState((s) => ({ ...s, full: values }))}
            />
          )}
        </DialogContent>
      </Dialog>
    </Ctx.Provider>
  );
}

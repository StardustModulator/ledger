"use client";

import { ArrowLeftRight, Check, Clock, Lock, Tag, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  categorizeAction,
  deleteTransactionsAction,
  setStatusAction,
} from "@/app/(app)/transactions/actions";
import { useLedgerData } from "@/components/app/ledger-data";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { relativeDay } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { TxView } from "@/server/data/transactions";
import { CategorySelect } from "./category-select";

type Result = { ok: boolean; error?: string; undoId?: string; count?: number };

function categoryLabel(tx: TxView): string {
  if (tx.isTransfer) {
    const other = tx.counterpart?.accountName ?? "another account";
    return tx.amount < 0n ? `Transfer to ${other}` : `Transfer from ${other}`;
  }
  if (tx.splits.length > 1) return `Split · ${tx.splits.length} categories`;
  return tx.splits[0]?.categoryName ?? "Uncategorised";
}

/** Per-currency totals for a day, excluding transfers (which are neither income nor spending). */
function dayTotals(items: TxView[]): string {
  const totals = new Map<string, bigint>();
  for (const tx of items) {
    if (tx.isTransfer) continue;
    totals.set(tx.currency, (totals.get(tx.currency) ?? 0n) + tx.amount);
  }
  return [...totals]
    .map(([currency, minor]) => formatMoney(minor, currency, { sign: "always" }))
    .join(" · ");
}

const SWIPE_TRIGGER = 88;

function Row({
  tx,
  selecting,
  selected,
  showAccount,
  onToggle,
  onDelete,
  onCategorize,
}: {
  tx: TxView;
  selecting: boolean;
  selected: boolean;
  showAccount: boolean;
  onToggle: () => void;
  onDelete: () => void;
  onCategorize: () => void;
}) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; active: boolean } | null>(null);
  const swiped = useRef(false);
  const uncategorised = !tx.isTransfer && tx.splits.some((s) => s.categoryId === null);
  const title = tx.payee ?? (tx.isTransfer ? "Transfer" : categoryLabel(tx));

  return (
    <li className="relative overflow-hidden">
      {/* Swipe backdrops (touch only): right = categorise, left = delete */}
      <div
        aria-hidden
        className="absolute inset-0 flex items-center justify-between px-5 text-white"
      >
        <span
          className={cn(
            "flex items-center gap-2 text-sm font-medium",
            dx > 0 ? "opacity-100" : "opacity-0",
          )}
        >
          <Tag className="size-4" /> Categorise
        </span>
        <span
          className={cn(
            "flex items-center gap-2 text-sm font-medium",
            dx < 0 ? "opacity-100" : "opacity-0",
          )}
        >
          Delete <Trash2 className="size-4" />
        </span>
      </div>
      <div
        aria-hidden
        className={cn(
          "absolute inset-0 -z-10",
          dx > 0 ? "bg-accent-solid" : dx < 0 ? "bg-negative" : "",
        )}
      />
      <div
        className={cn(
          "bg-surface relative flex touch-pan-y items-center gap-3 px-4 py-3",
          dx === 0 && "transition-transform duration-200",
          selected && "bg-accent/10",
        )}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined }}
        onPointerDown={(e) => {
          if (e.pointerType !== "touch" || selecting) return;
          start.current = { x: e.clientX, y: e.clientY, active: false };
          swiped.current = false;
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s) return;
          const mx = e.clientX - s.x;
          const my = e.clientY - s.y;
          if (!s.active) {
            if (Math.abs(my) > 10) return void (start.current = null);
            if (Math.abs(mx) < 12) return;
            s.active = true;
          }
          swiped.current = true;
          const max = tx.isTransfer ? 0 : 140;
          setDx(Math.max(-140, Math.min(max, mx)));
        }}
        onPointerUp={() => {
          if (dx <= -SWIPE_TRIGGER) onDelete();
          else if (dx >= SWIPE_TRIGGER) onCategorize();
          start.current = null;
          setDx(0);
        }}
        onPointerCancel={() => {
          start.current = null;
          setDx(0);
        }}
      >
        {selecting && (
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggle}
            aria-label={`Select ${title}`}
            className="size-5 shrink-0 accent-(--accent)"
          />
        )}
        <Link
          href={`/transactions/${tx.id}`}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg"
          onClick={(e) => {
            if (swiped.current) e.preventDefault();
            else if (selecting) {
              e.preventDefault();
              onToggle();
            }
          }}
          draggable={false}
        >
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 font-medium">
              {tx.isTransfer && (
                <ArrowLeftRight className="text-muted size-3.5 shrink-0" aria-hidden />
              )}
              <span className="truncate">{title}</span>
            </span>
            <span className="text-muted mt-0.5 flex items-center gap-1.5 text-xs">
              <span className={cn("truncate", uncategorised && "text-warning font-medium")}>
                {categoryLabel(tx)}
              </span>
              {showAccount && <span className="shrink-0 truncate">· {tx.accountName}</span>}
              {tx.tags.map((t) => (
                <span key={t} className="shrink-0">
                  #{t}
                </span>
              ))}
            </span>
          </span>
          <span className="flex shrink-0 flex-col items-end">
            <Money
              minor={tx.amount}
              currency={tx.currency}
              colored={!tx.isTransfer}
              sign={tx.amount > 0n ? "always" : "auto"}
              className={cn("font-medium", tx.isTransfer && "text-muted")}
            />
            {tx.status !== "cleared" && (
              <span className="text-muted mt-0.5 flex items-center gap-1 text-[11px]">
                {tx.status === "pending" ? (
                  <Clock className="size-3" />
                ) : (
                  <Lock className="size-3" />
                )}
                {tx.status}
              </span>
            )}
          </span>
        </Link>
      </div>
    </li>
  );
}

/** Transactions grouped by day with sticky headers, swipe actions and multi-select bulk edit. */
export function TransactionList({
  items,
  showAccount = true,
  empty,
}: {
  items: TxView[];
  showAccount?: boolean;
  empty?: React.ReactNode;
}) {
  const { today } = useLedgerData();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [categorizing, setCategorizing] = useState<string[] | null>(null);
  const [categoryId, setCategoryId] = useState("");

  const run = (action: () => Promise<Result>, message: (r: Result) => string) =>
    startTransition(async () => {
      const res = await action();
      if (!res.ok) return toast(res.error ?? "Something went wrong", { tone: "error" });
      toast(message(res), { undoId: res.undoId });
      setSelected(new Set());
      setSelecting(false);
      router.refresh();
    });

  const remove = (ids: string[]) =>
    run(
      () => deleteTransactionsAction(ids),
      () => (ids.length === 1 ? "Transaction deleted" : `${ids.length} transactions deleted`),
    );

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (items.length === 0) return <>{empty}</>;

  const days = new Map<string, TxView[]>();
  for (const tx of items) days.set(tx.date, [...(days.get(tx.date) ?? []), tx]);
  const ids = [...selected];

  return (
    <div>
      <div className="mb-2 flex justify-end">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setSelecting(!selecting);
            setSelected(new Set());
          }}
        >
          {selecting ? "Done" : "Select"}
        </Button>
      </div>

      <div className="rounded-card border-border bg-surface overflow-clip border">
        {[...days].map(([date, dayItems]) => (
          <section key={date} aria-label={relativeDay(date, today)}>
            <h3 className="border-border bg-elevated/95 text-muted sticky top-14 z-10 flex items-center justify-between border-b px-4 py-2 text-xs font-semibold backdrop-blur lg:top-0">
              <span>{relativeDay(date, today)}</span>
              <span className="num font-medium">{dayTotals(dayItems)}</span>
            </h3>
            <ul className="divide-border divide-y">
              {dayItems.map((tx) => (
                <Row
                  key={tx.id}
                  tx={tx}
                  selecting={selecting}
                  selected={selected.has(tx.id)}
                  showAccount={showAccount}
                  onToggle={() => toggle(tx.id)}
                  onDelete={() => remove([tx.id])}
                  onCategorize={() => {
                    setCategoryId(tx.splits[0]?.categoryId ?? "");
                    setCategorizing([tx.id]);
                  }}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>

      {selecting && selected.size > 0 && (
        <div
          role="toolbar"
          aria-label="Bulk actions"
          className="border-border bg-elevated shadow-card fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-xl items-center gap-1 rounded-2xl border p-2 lg:bottom-6"
        >
          <span className="num px-2 text-sm font-medium">{selected.size} selected</span>
          <span className="flex-1" />
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => {
              setCategoryId("");
              setCategorizing(ids);
            }}
          >
            <Tag /> Categorise
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() =>
              run(
                () => setStatusAction(ids, "cleared"),
                (r) => `${r.count} marked cleared`,
              )
            }
          >
            <Check /> Clear
          </Button>
          <Button variant="danger" size="sm" disabled={pending} onClick={() => remove(ids)}>
            <Trash2 /> Delete
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Clear selection"
            onClick={() => setSelected(new Set())}
          >
            <X />
          </Button>
        </div>
      )}

      <Dialog open={categorizing !== null} onOpenChange={(o) => !o && setCategorizing(null)}>
        <DialogContent
          title="Categorise"
          description={
            categorizing && categorizing.length > 1
              ? `Applies to ${categorizing.length} transactions (transfers and splits are skipped).`
              : undefined
          }
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              const target = categorizing ?? [];
              setCategorizing(null);
              run(
                () => categorizeAction(target, categoryId),
                (r) => (r.count === 1 ? "Category updated" : `${r.count} transactions categorised`),
              );
            }}
          >
            <CategorySelect aria-label="Category" value={categoryId} onChange={setCategoryId} />
            <Button type="submit" size="lg" disabled={pending}>
              Apply
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

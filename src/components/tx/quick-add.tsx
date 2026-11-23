"use client";

import { Delete, SlidersHorizontal, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { saveTransaction, type TxForm } from "@/app/(app)/transactions/actions";
import { useLedgerData } from "@/components/app/ledger-data";
import { FormError } from "@/components/auth/auth-frame";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { addDays } from "@/lib/dates";
import { currencyInfo, formatMoney, toDecimalString } from "@/lib/money";
import { enqueue, looksOffline, newClientId } from "@/lib/offline-queue";
import { parseQuick, type QuickContext } from "@/lib/quick-parse";
import { CategorySelect } from "./category-select";

const LAST_ACCOUNT_KEY = "ledger:last-account";
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"] as const;

function lastAccount(): string | null {
  try {
    return window.localStorage.getItem(LAST_ACCOUNT_KEY);
  } catch {
    return null;
  }
}

export type QuickDefaults = { accountId?: string };
export type MoreOptions = {
  accountId: string;
  amount: string;
  payee: string;
  categoryId: string;
  date: string;
  notes: string;
};

/** Keypad-first entry: amount, one-tap payee chips, done. Or just type "chai 40". */
export function QuickAdd({
  defaults,
  onDone,
  onMore,
}: {
  defaults?: QuickDefaults;
  onDone: () => void;
  onMore: (values: MoreOptions) => void;
}) {
  const { accounts, groups, payees, suggestions, today } = useLedgerData();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [text, setText] = useState("");
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState(
    () =>
      defaults?.accountId ??
      accounts.find((a) => a.id === lastAccount())?.id ??
      accounts[0]?.id ??
      "",
  );
  const [payee, setPayee] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState("");

  const account = accounts.find((a) => a.id === accountId);
  const currency = account?.currency ?? "USD";
  const { decimals, symbol } = currencyInfo(currency);

  const context = useMemo<QuickContext>(
    () => ({
      accounts,
      categories: groups.flatMap((g) => g.categories.map((c) => ({ ...c, isIncome: g.isIncome }))),
      payees,
      defaultAccountId: accountId,
      today,
    }),
    [accounts, groups, payees, accountId, today],
  );
  const parsed = text.trim() ? parseQuick(text, context) : null;
  const categoryName = (id: string | null) =>
    groups.flatMap((g) => g.categories).find((c) => c.id === id)?.name ?? "Uncategorised";

  function press(key: (typeof KEYS)[number]) {
    setError(null);
    setAmount((current) => {
      if (key === "⌫") return current.slice(0, -1);
      if (key === ".")
        return decimals === 0 || current.includes(".") ? current : `${current || "0"}.`;
      const [, fraction] = current.split(".");
      if (fraction !== undefined && fraction.length >= decimals) return current;
      if (current.replace(".", "").length >= 11) return current;
      return current === "0" ? key : current + key;
    });
  }

  function send(form: TxForm, label: string) {
    setError(null);
    const withId = { ...form, clientId: newClientId() };
    const queueIt = () => {
      enqueue(withId);
      toast("Saved on this device — it will sync when you're back online");
      onDone();
    };
    if (typeof navigator !== "undefined" && !navigator.onLine) return queueIt();
    startTransition(async () => {
      try {
        const res = await saveTransaction(withId);
        if (!res.ok) return setError(res.error);
        try {
          window.localStorage.setItem(LAST_ACCOUNT_KEY, form.accountId);
        } catch {
          /* private browsing */
        }
        toast(label, { undoId: res.undoId });
        router.refresh();
        onDone();
      } catch (e) {
        if (looksOffline(e)) queueIt();
        else setError("Couldn't save. Please try again.");
      }
    });
  }

  function saveParsed() {
    if (!parsed) return;
    if (!parsed.ok) return setError(parsed.error);
    const e = parsed.entry;
    send(
      {
        kind: e.kind,
        accountId: e.accountId,
        date: e.date,
        amount: toDecimalString(e.amount, e.currency),
        payee: e.payee,
        categoryId: e.categoryId ?? "",
      },
      `${e.kind === "income" ? "+" : ""}${formatMoney(e.amount, e.currency)} ${e.payee || "added"}`,
    );
  }

  function saveKeypad() {
    if (!amount || Number(amount) === 0) return setError("Enter an amount first.");
    send(
      { kind: "expense", accountId, date, amount, payee, categoryId, notes },
      `${symbol}${amount} ${payee || "added"}`,
    );
  }

  if (accounts.length === 0) {
    return (
      <p className="text-muted text-sm">Add an account first, then you can record transactions.</p>
    );
  }

  const chips = suggestions.filter((s) => accounts.some((a) => a.id === s.accountId));

  return (
    <div className="flex flex-col gap-4">
      {/* Natural text entry */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveParsed();
        }}
      >
        <div className="relative">
          <Sparkles
            className="text-accent-text pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            aria-label="Quick entry"
            placeholder="Type it: chai 40 · uber 14.5 visa"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="done"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            className="pl-9"
          />
        </div>
        {parsed?.ok && (
          <button
            type="submit"
            disabled={pending}
            className="border-accent/50 bg-accent/10 mt-2 flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left text-sm"
          >
            <span className="min-w-0">
              <span className="num font-semibold">
                {parsed.entry.kind === "income" ? "+" : ""}
                {formatMoney(parsed.entry.amount, parsed.entry.currency)}
              </span>
              {parsed.entry.payee && <span className="font-medium"> {parsed.entry.payee}</span>}
              <span className="text-muted block truncate text-xs">
                {categoryName(parsed.entry.categoryId)} ·{" "}
                {accounts.find((a) => a.id === parsed.entry.accountId)?.name}
                {parsed.entry.date !== today ? " · yesterday" : ""}
              </span>
            </span>
            <span className="text-accent-text shrink-0 font-semibold">Save ↵</span>
          </button>
        )}
      </form>

      {!text.trim() && (
        <>
          <div className="flex items-end justify-between gap-3">
            <output
              aria-label="Amount"
              className="num min-w-0 truncate text-5xl font-semibold tracking-tight"
            >
              <span className="text-muted">{symbol}</span>
              {amount || "0"}
            </output>
            <Select
              aria-label="Account"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="h-10 w-auto max-w-[45%] text-sm"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.currency}
                </option>
              ))}
            </Select>
          </div>

          {chips.length > 0 && (
            <div
              className="-mx-6 flex [scrollbar-width:none] gap-2 overflow-x-auto px-6 pb-1"
              aria-label="Suggestions"
            >
              {chips.map((s) => {
                const active = payee === s.payee;
                return (
                  <button
                    key={s.payee}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setPayee(active ? "" : s.payee);
                      setCategoryId(active ? "" : (s.categoryId ?? ""));
                      if (!active) setAccountId(s.accountId);
                    }}
                    className={cn(
                      "shrink-0 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors",
                      active
                        ? "border-accent bg-accent/15 text-accent-text"
                        : "border-border text-text",
                    )}
                  >
                    {s.payee}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Input
              aria-label="Payee"
              placeholder="Payee"
              autoComplete="off"
              maxLength={80}
              value={payee}
              onChange={(e) => {
                setPayee(e.target.value);
                const known = payees.find(
                  (p) => p.name.toLowerCase() === e.target.value.trim().toLowerCase(),
                );
                if (known?.defaultCategoryId) setCategoryId(known.defaultCategoryId);
              }}
            />
            <CategorySelect
              aria-label="Category"
              kind="expense"
              value={categoryId}
              onChange={setCategoryId}
            />
          </div>

          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Keypad">
            {KEYS.map((key) => (
              <button
                key={key}
                type="button"
                aria-label={key === "⌫" ? "Delete digit" : key === "." ? "Decimal point" : key}
                onClick={() => press(key)}
                className="num bg-elevated active:bg-border grid h-14 place-items-center rounded-xl text-2xl font-medium transition-transform duration-100 active:scale-95"
              >
                {key === "⌫" ? <Delete className="size-6" /> : key}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="bg-elevated flex gap-1 rounded-xl p-1" role="group" aria-label="Date">
              {[
                { label: "Today", value: today },
                { label: "Yesterday", value: addDays(today, -1) },
              ].map((d) => (
                <button
                  key={d.label}
                  type="button"
                  aria-pressed={date === d.value}
                  onClick={() => setDate(d.value)}
                  className={cn(
                    "h-9 rounded-lg px-3 text-sm font-medium",
                    date === d.value ? "bg-surface text-text shadow-sm" : "text-muted",
                  )}
                >
                  {d.label}
                </button>
              ))}
            </div>
            <Input
              aria-label="Note"
              placeholder="Note"
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="h-11 flex-1"
            />
          </div>
        </>
      )}

      <FormError message={error} />

      <div className="flex gap-2">
        <Button
          variant="secondary"
          size="lg"
          aria-label="More options"
          onClick={() => onMore({ accountId, amount, payee, categoryId, date, notes })}
        >
          <SlidersHorizontal />
        </Button>
        <Button
          size="lg"
          className="flex-1"
          disabled={pending}
          onClick={() => (text.trim() ? saveParsed() : saveKeypad())}
        >
          Save
        </Button>
      </div>
    </div>
  );
}

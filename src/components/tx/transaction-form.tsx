"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { saveTransaction, saveTransfer } from "@/app/(app)/transactions/actions";
import { useLedgerData } from "@/components/app/ledger-data";
import { FormError } from "@/components/auth/auth-frame";
import { Button } from "@/components/ui/button";
import { Field, Segmented, Select, Textarea } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { rateEntry, shownRate } from "@/lib/fx-entry";
import { currencyInfo, formatMoney, parseAmount, toDecimalString } from "@/lib/money";
import type { TxView } from "@/server/data/transactions";
import { CategorySelect } from "./category-select";

type Kind = "expense" | "income" | "transfer";
type SplitRow = { categoryId: string; amount: string; memo: string };

const abs = (n: bigint) => (n < 0n ? -n : n);
const LAST_ACCOUNT_KEY = "ledger:last-account";

function rememberedAccount(): string | null {
  try {
    return window.localStorage.getItem(LAST_ACCOUNT_KEY);
  } catch {
    return null;
  }
}

/** Create or edit a transaction or transfer. Used in the add dialog and on the detail page. */
export function TransactionForm({
  initial,
  defaults,
  onDone,
}: {
  initial?: TxView;
  defaults?: {
    accountId?: string;
    kind?: Kind;
    amount?: string;
    payee?: string;
    categoryId?: string;
    date?: string;
    notes?: string;
  };
  onDone?: () => void;
}) {
  const { accounts, payees, tags: knownTags, today, baseCurrency } = useLedgerData();
  const router = useRouter();
  const uid = useId();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const editing = Boolean(initial);
  const [kind, setKind] = useState<Kind>(
    initial
      ? initial.isTransfer
        ? "transfer"
        : initial.amount > 0n
          ? "income"
          : "expense"
      : (defaults?.kind ?? "expense"),
  );

  const outSide = initial?.isTransfer
    ? initial.amount < 0n
      ? { accountId: initial.accountId, amount: initial.amount, currency: initial.currency }
      : initial.counterpart
    : null;
  const inSide = initial?.isTransfer
    ? initial.amount > 0n
      ? { accountId: initial.accountId, amount: initial.amount, currency: initial.currency }
      : initial.counterpart
    : null;

  const [accountId, setAccountId] = useState(
    () =>
      outSide?.accountId ??
      initial?.accountId ??
      defaults?.accountId ??
      accounts.find((a) => a.id === rememberedAccount())?.id ??
      accounts[0]?.id ??
      "",
  );
  const [toAccountId, setToAccountId] = useState(
    () => inSide?.accountId ?? accounts.find((a) => a.id !== accountId)?.id ?? "",
  );
  const account = accounts.find((a) => a.id === accountId);
  const toAccount = accounts.find((a) => a.id === toAccountId);
  const currency = account?.currency ?? "USD";
  const crossCurrency = kind === "transfer" && toAccount && toAccount.currency !== currency;

  const [amount, setAmount] = useState(
    initial
      ? toDecimalString(
          abs(outSide?.amount ?? initial.amount),
          outSide?.currency ?? initial.currency,
        )
      : "",
  );
  const [received, setReceived] = useState(
    inSide && outSide && inSide.currency !== outSide.currency
      ? toDecimalString(abs(inSide.amount), inSide.currency)
      : "",
  );
  const [date, setDate] = useState(initial?.date ?? defaults?.date ?? today);
  const [payee, setPayee] = useState(initial?.payee ?? defaults?.payee ?? "");
  const [categoryId, setCategoryId] = useState(
    initial?.splits[0]?.categoryId ?? defaults?.categoryId ?? "",
  );
  const [categoryTouched, setCategoryTouched] = useState(editing);
  const [notes, setNotes] = useState(initial?.notes ?? defaults?.notes ?? "");
  const [tags, setTags] = useState(initial?.tags.join(", ") ?? "");
  const [status, setStatus] = useState(initial?.status ?? "cleared");
  const [splits, setSplits] = useState<SplitRow[]>(
    initial && initial.splits.length > 1
      ? initial.splits.map((s) => ({
          categoryId: s.categoryId ?? "",
          amount: toDecimalString(abs(s.amount), initial.currency),
          memo: s.memo ?? "",
        }))
      : [],
  );
  const isSplit = splits.length > 0;
  const [fxRate, setFxRate] = useState(
    initial?.fxRate && initial.fxQuote === baseCurrency
      ? shownRate(initial.fxRate, initial.currency, baseCurrency)
      : "",
  );

  const total = parseAmount(amount, currency);
  const splitSum = splits.reduce((acc, s) => acc + (parseAmount(s.amount, currency) ?? 0n), 0n);
  const remaining = total !== null ? total - splitSum : null;

  function onPayeeChange(value: string) {
    setPayee(value);
    if (categoryTouched || isSplit) return;
    const known = payees.find((p) => p.name.toLowerCase() === value.trim().toLowerCase());
    if (known?.defaultCategoryId) setCategoryId(known.defaultCategoryId);
  }

  function startSplit() {
    setSplits([
      { categoryId, amount, memo: "" },
      { categoryId: "", amount: "", memo: "" },
    ]);
  }

  function submit() {
    setError(null);
    startTransition(async () => {
      const res =
        kind === "transfer"
          ? await saveTransfer({
              groupId: initial?.transferGroupId ?? undefined,
              fromAccountId: accountId,
              toAccountId,
              date,
              amount,
              receivedAmount: received,
              notes,
              status,
            })
          : await saveTransaction({
              id: initial?.id,
              kind,
              accountId,
              date,
              amount,
              payee,
              categoryId,
              notes,
              tags,
              status,
              fxRate,
              splits: isSplit ? splits : [],
            });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      try {
        window.localStorage.setItem(LAST_ACCOUNT_KEY, accountId);
      } catch {
        /* private browsing: fine */
      }
      toast(editing ? "Saved" : kind === "transfer" ? "Transfer added" : "Transaction added", {
        undoId: res.undoId,
      });
      router.refresh();
      onDone?.();
    });
  }

  if (accounts.length === 0) {
    return (
      <p className="text-muted text-sm">Add an account first, then you can record transactions.</p>
    );
  }

  const symbol = currencyInfo(currency).symbol.trim();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Segmented
        name={`${uid}-kind`}
        label="Type"
        value={kind}
        onChange={setKind}
        options={[
          { value: "expense", label: "Expense", disabled: editing && kind === "transfer" },
          { value: "income", label: "Income", disabled: editing && kind === "transfer" },
          { value: "transfer", label: "Transfer", disabled: editing && kind !== "transfer" },
        ]}
      />

      <Field label={`Amount (${symbol})`} htmlFor={`${uid}-amount`}>
        <Input
          id={`${uid}-amount`}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="num h-14 text-2xl font-semibold"
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={kind === "transfer" ? "From" : "Account"} htmlFor={`${uid}-account`}>
          <Select
            id={`${uid}-account`}
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.currency}
              </option>
            ))}
          </Select>
        </Field>

        {kind === "transfer" ? (
          <Field label="To" htmlFor={`${uid}-to`}>
            <Select
              id={`${uid}-to`}
              value={toAccountId}
              onChange={(e) => setToAccountId(e.target.value)}
            >
              <option value="" disabled>
                Choose account
              </option>
              {accounts
                .filter((a) => a.id !== accountId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {a.currency}
                  </option>
                ))}
            </Select>
          </Field>
        ) : (
          <Field label={kind === "income" ? "From (payer)" : "Payee"} htmlFor={`${uid}-payee`}>
            <Input
              id={`${uid}-payee`}
              list={`${uid}-payees`}
              autoComplete="off"
              maxLength={80}
              value={payee}
              onChange={(e) => onPayeeChange(e.target.value)}
            />
            <datalist id={`${uid}-payees`}>
              {payees.map((p) => (
                <option key={p.name} value={p.name} />
              ))}
            </datalist>
          </Field>
        )}
      </div>

      {crossCurrency && toAccount && (
        <Field
          label={`Amount received (${currencyInfo(toAccount.currency).symbol.trim()})`}
          htmlFor={`${uid}-received`}
          hint="Enter exactly what arrived, after fees. The effective exchange rate is worked out from the two amounts."
        >
          <Input
            id={`${uid}-received`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={received}
            onChange={(e) => setReceived(e.target.value)}
            className="num"
          />
        </Field>
      )}

      {kind !== "transfer" && !isSplit && (
        <Field label="Category" htmlFor={`${uid}-category`}>
          <div className="flex gap-2">
            <CategorySelect
              id={`${uid}-category`}
              kind={kind}
              value={categoryId}
              onChange={(v) => {
                setCategoryId(v);
                setCategoryTouched(true);
              }}
            />
            <Button variant="secondary" onClick={startSplit} className="shrink-0">
              Split
            </Button>
          </div>
        </Field>
      )}

      {kind !== "transfer" && isSplit && (
        <fieldset className="rounded-card border-border flex flex-col gap-2 border p-3">
          <legend className="text-muted px-1 text-sm font-medium">Split between categories</legend>
          {splits.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_6.5rem_2.75rem] gap-2">
              <CategorySelect
                aria-label={`Category for split ${i + 1}`}
                kind={kind}
                value={s.categoryId}
                onChange={(v) =>
                  setSplits(splits.map((r, j) => (j === i ? { ...r, categoryId: v } : r)))
                }
              />
              <Input
                aria-label={`Amount for split ${i + 1}`}
                inputMode="decimal"
                placeholder="0.00"
                value={s.amount}
                onChange={(e) =>
                  setSplits(splits.map((r, j) => (j === i ? { ...r, amount: e.target.value } : r)))
                }
                className="num px-2 text-right"
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove split ${i + 1}`}
                onClick={() => {
                  const next = splits.filter((_, j) => j !== i);
                  if (next.length <= 1) {
                    setCategoryId(next[0]?.categoryId ?? "");
                    setSplits([]);
                  } else setSplits(next);
                }}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <div className="flex items-center justify-between">
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                setSplits([
                  ...splits,
                  {
                    categoryId: "",
                    amount:
                      remaining !== null && remaining > 0n
                        ? toDecimalString(remaining, currency)
                        : "",
                    memo: "",
                  },
                ])
              }
            >
              <Plus /> Add line
            </Button>
            {remaining !== null && (
              <p className={`num text-sm ${remaining === 0n ? "text-positive" : "text-warning"}`}>
                {remaining === 0n
                  ? "Adds up"
                  : `${formatMoney(abs(remaining), currency)} ${remaining > 0n ? "left to assign" : "over"}`}
              </p>
            )}
          </div>
        </fieldset>
      )}

      <div className="grid grid-cols-2 gap-4">
        <Field label="Date" htmlFor={`${uid}-date`}>
          <Input
            id={`${uid}-date`}
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Field label="Status" htmlFor={`${uid}-status`}>
          <Select
            id={`${uid}-status`}
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
          >
            <option value="pending">Pending</option>
            <option value="cleared">Cleared</option>
            <option value="reconciled">Reconciled</option>
          </Select>
        </Field>
      </div>

      {kind !== "transfer" && currency !== baseCurrency && (
        <Field
          label="Exchange rate (optional)"
          htmlFor={`${uid}-fx`}
          hint="Leave empty to use the day's reference rate. Fill in the rate your bank actually gave you."
        >
          <div className="flex items-center gap-2">
            <span className="num text-muted shrink-0 text-sm">
              {rateEntry(currency, baseCurrency).left}
            </span>
            <Input
              id={`${uid}-fx`}
              inputMode="decimal"
              autoComplete="off"
              value={fxRate}
              onChange={(e) => setFxRate(e.target.value)}
              className="num"
            />
            <span className="num text-muted shrink-0 text-sm">
              {rateEntry(currency, baseCurrency).right}
            </span>
          </div>
        </Field>
      )}

      <Field label="Note" htmlFor={`${uid}-notes`}>
        <Textarea
          id={`${uid}-notes`}
          rows={2}
          maxLength={500}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>

      {kind !== "transfer" && (
        <Field
          label="Tags"
          htmlFor={`${uid}-tags`}
          hint={
            knownTags.length
              ? `Used before: ${knownTags.slice(0, 8).join(", ")}`
              : "Separate with commas"
          }
        >
          <Input
            id={`${uid}-tags`}
            autoComplete="off"
            autoCapitalize="none"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
          />
        </Field>
      )}

      <FormError message={error} />
      <Button type="submit" size="lg" disabled={pending}>
        {editing ? "Save changes" : kind === "transfer" ? "Add transfer" : "Add transaction"}
      </Button>
    </form>
  );
}

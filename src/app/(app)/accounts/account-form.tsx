"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormError } from "@/components/auth/auth-frame";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { ACCOUNT_TYPE_LABELS, isDebtType } from "@/lib/account-types";
import { CURRENCIES, toDecimalString } from "@/lib/money";
import type { AccountView } from "@/server/data/accounts";
import { archiveAccount, saveAccount } from "./actions";

type Institution = { id: string; name: string; country: string };

const abs = (n: bigint) => (n < 0n ? -n : n);

export function AccountForm({
  account,
  institutions,
  today,
  hasTransactions = false,
}: {
  account?: AccountView;
  institutions: Institution[];
  today: string;
  hasTransactions?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({
    name: account?.name ?? "",
    type: account?.type ?? "checking",
    currency: account?.currency ?? "USD",
    institutionId: account?.institutionId ?? "",
    last4: account?.last4 ?? "",
    openingBalance: account ? toDecimalString(abs(account.openingBalance), account.currency) : "",
    openingDate: account?.openingDate ?? today,
    creditLimit:
      account?.creditLimit != null ? toDecimalString(account.creditLimit, account.currency) : "",
    statementDay: account?.statementDay?.toString() ?? "",
    dueDay: account?.dueDay?.toString() ?? "",
    interestRate:
      account?.interestRateBps != null ? (account.interestRateBps / 100).toString() : "",
    onBudget: account?.onBudget ?? true,
    aliases: account?.aliases.join(" ") ?? "",
  });
  const set = <K extends keyof typeof f>(key: K, value: (typeof f)[K]) =>
    setF((prev) => ({ ...prev, [key]: value }));
  const debt = isDebtType(f.type);
  const isCard = f.type === "credit_card";
  const hasRate = f.type === "investment" || f.type === "loan" || f.type === "savings";

  function pickInstitution(id: string) {
    const inst = institutions.find((i) => i.id === id);
    setF((prev) => ({
      ...prev,
      institutionId: id,
      // Sensible defaults for a brand-new account: currency follows the bank's country.
      currency: !account && inst ? (inst.country === "IN" ? "INR" : "USD") : prev.currency,
      name:
        !account && inst && !prev.name
          ? `${inst.name} ${ACCOUNT_TYPE_LABELS[prev.type]}`
          : prev.name,
    }));
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const res = await saveAccount(account?.id ?? null, f);
          if (!res.ok) return setError(res.error);
          toast(account ? "Account saved" : "Account added");
          router.push(`/accounts/${res.id}`);
          router.refresh();
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Bank or provider" htmlFor="acc-inst">
          <Select
            id="acc-inst"
            value={f.institutionId}
            onChange={(e) => pickInstitution(e.target.value)}
          >
            <option value="">None / other</option>
            <optgroup label="India">
              {institutions
                .filter((i) => i.country === "IN")
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
            </optgroup>
            <optgroup label="United States">
              {institutions
                .filter((i) => i.country === "US")
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
            </optgroup>
          </Select>
        </Field>
        <Field label="Type" htmlFor="acc-type">
          <Select
            id="acc-type"
            value={f.type}
            onChange={(e) => set("type", e.target.value as typeof f.type)}
          >
            {Object.entries(ACCOUNT_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field label="Name" htmlFor="acc-name" hint="A nickname only you see, e.g. “HDFC Savings”.">
        <Input
          id="acc-name"
          required
          maxLength={60}
          value={f.name}
          onChange={(e) => set("name", e.target.value)}
        />
      </Field>

      <div className="grid grid-cols-2 gap-4">
        <Field
          label="Currency"
          htmlFor="acc-currency"
          hint={hasTransactions ? "Locked: this account has transactions." : undefined}
        >
          <Select
            id="acc-currency"
            value={f.currency}
            disabled={hasTransactions}
            onChange={(e) => set("currency", e.target.value)}
          >
            {Object.entries(CURRENCIES).map(([code, info]) => (
              <option key={code} value={code}>
                {code} — {info.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Last 4 digits" htmlFor="acc-last4" hint="Optional. Never the full number.">
          <Input
            id="acc-last4"
            inputMode="numeric"
            maxLength={4}
            pattern="\d{4}"
            autoComplete="off"
            value={f.last4}
            onChange={(e) => set("last4", e.target.value.replace(/\D/g, ""))}
            className="num"
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Field
          label={debt ? "Amount owed at start" : "Opening balance"}
          htmlFor="acc-opening"
          hint={debt ? "Enter what you owed as a positive number." : undefined}
        >
          <Input
            id="acc-opening"
            inputMode="decimal"
            placeholder="0.00"
            autoComplete="off"
            value={f.openingBalance}
            onChange={(e) => set("openingBalance", e.target.value)}
            className="num"
          />
        </Field>
        <Field label="As of" htmlFor="acc-date">
          <Input
            id="acc-date"
            type="date"
            required
            value={f.openingDate}
            onChange={(e) => set("openingDate", e.target.value)}
          />
        </Field>
      </div>

      {isCard && (
        <div className="grid grid-cols-3 gap-4">
          <Field label="Credit limit" htmlFor="acc-limit">
            <Input
              id="acc-limit"
              inputMode="decimal"
              autoComplete="off"
              value={f.creditLimit}
              onChange={(e) => set("creditLimit", e.target.value)}
              className="num"
            />
          </Field>
          <Field label="Statement day" htmlFor="acc-stmt">
            <Input
              id="acc-stmt"
              type="number"
              min={1}
              max={31}
              value={f.statementDay}
              onChange={(e) => set("statementDay", e.target.value)}
              className="num"
            />
          </Field>
          <Field label="Due day" htmlFor="acc-due">
            <Input
              id="acc-due"
              type="number"
              min={1}
              max={31}
              value={f.dueDay}
              onChange={(e) => set("dueDay", e.target.value)}
              className="num"
            />
          </Field>
        </div>
      )}

      {hasRate && (
        <Field label="Interest rate (% per year)" htmlFor="acc-rate">
          <Input
            id="acc-rate"
            inputMode="decimal"
            autoComplete="off"
            placeholder="e.g. 7.25"
            value={f.interestRate}
            onChange={(e) => set("interestRate", e.target.value)}
            className="num"
          />
        </Field>
      )}

      <Field
        label="Quick-add words"
        htmlFor="acc-aliases"
        hint="Short words that pick this account when you type a quick entry, e.g. “visa hdfc”."
      >
        <Input
          id="acc-aliases"
          autoCapitalize="none"
          autoComplete="off"
          value={f.aliases}
          onChange={(e) => set("aliases", e.target.value)}
        />
      </Field>

      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-5 accent-(--accent)"
          checked={f.onBudget}
          onChange={(e) => set("onBudget", e.target.checked)}
        />
        <span>
          <span className="font-medium">Include in budget</span>
          <span className="text-muted block">
            Turn off for accounts you only track for net worth (fixed deposits, loans, assets).
          </span>
        </span>
      </label>

      <FormError message={error} />
      <Button type="submit" size="lg" disabled={pending}>
        {account ? "Save account" : "Add account"}
      </Button>
      {account && (
        <Button
          variant="ghost"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const res = await archiveAccount(account.id, !account.isArchived);
              if (!res.ok) return setError(res.error);
              toast(account.isArchived ? "Account restored" : "Account archived");
              router.push("/accounts");
              router.refresh();
            })
          }
        >
          {account.isArchived ? "Restore account" : "Archive account"}
        </Button>
      )}
    </form>
  );
}

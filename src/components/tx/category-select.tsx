"use client";

import { useLedgerData } from "@/components/app/ledger-data";
import { Select } from "@/components/ui/field";

/** Category dropdown grouped by category group. `kind` puts the likely groups first. */
export function CategorySelect({
  id,
  value,
  onChange,
  kind,
  className,
  "aria-label": ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  kind?: "expense" | "income";
  className?: string;
  "aria-label"?: string;
}) {
  const { groups } = useLedgerData();
  const ordered = kind
    ? [...groups].sort(
        (a, b) =>
          Number(b.isIncome === (kind === "income")) - Number(a.isIncome === (kind === "income")),
      )
    : groups;
  return (
    <Select
      id={id}
      value={value}
      aria-label={ariaLabel}
      className={className}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">Uncategorised</option>
      {ordered.map((g) => (
        <optgroup key={g.id} label={g.name}>
          {g.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}

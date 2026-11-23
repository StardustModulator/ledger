"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormError } from "@/components/auth/auth-frame";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { CURRENCIES } from "@/lib/money";
import { updateProfileAction } from "./actions";

const ZONES = [
  ["Asia/Kolkata", "India (IST)"],
  ["America/New_York", "Baltimore / US Eastern"],
  ["America/Chicago", "US Central"],
  ["America/Denver", "US Mountain"],
  ["America/Los_Angeles", "US Pacific"],
  ["Europe/London", "London"],
  ["Asia/Dubai", "Dubai"],
  ["Asia/Singapore", "Singapore"],
  ["UTC", "UTC"],
];

export function ProfileForm({
  displayName,
  baseCurrency,
  timezone,
}: {
  displayName: string;
  baseCurrency: string;
  timezone: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({ displayName, baseCurrency, timezone });
  const zones = ZONES.some(([z]) => z === timezone) ? ZONES : [[timezone, timezone], ...ZONES];

  return (
    <Card className="p-5">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          startTransition(async () => {
            const res = await updateProfileAction(f);
            if (!res.ok) return setError(res.error);
            toast("Profile saved");
            router.refresh();
          });
        }}
      >
        <Field label="Name" htmlFor="profile-name">
          <Input
            id="profile-name"
            maxLength={60}
            autoComplete="given-name"
            value={f.displayName}
            onChange={(e) => setF({ ...f, displayName: e.target.value })}
          />
        </Field>
        <Field
          label="Base currency"
          htmlFor="profile-currency"
          hint="Totals, budgets and reports are shown in this currency. Switching never changes what is stored — every amount stays in its account's currency."
        >
          <Select
            id="profile-currency"
            value={f.baseCurrency}
            onChange={(e) => setF({ ...f, baseCurrency: e.target.value })}
          >
            {Object.entries(CURRENCIES).map(([code, info]) => (
              <option key={code} value={code}>
                {code} — {info.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Time zone"
          htmlFor="profile-timezone"
          hint="Decides what “today” means. Change it when you land in Baltimore."
        >
          <Select
            id="profile-timezone"
            value={f.timezone}
            onChange={(e) => setF({ ...f, timezone: e.target.value })}
          >
            {zones.map(([zone, label]) => (
              <option key={zone} value={zone}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <FormError message={error} />
        <Button type="submit" size="lg" disabled={pending}>
          Save
        </Button>
      </form>
    </Card>
  );
}

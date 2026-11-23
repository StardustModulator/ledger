"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormError } from "@/components/auth/auth-frame";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { setManualRateAction, syncRatesAction } from "../profile/actions";

export function RateTools({ today }: { today: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState(today);
  const [rate, setRate] = useState("");

  return (
    <Card className="flex flex-col gap-4 p-5">
      <Button
        variant="secondary"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await syncRatesAction();
            if (!res.ok) return toast(res.error, { tone: "error" });
            toast(
              res.added > 0 ? `${res.added} new rates fetched` : "Rates are already up to date",
            );
            router.refresh();
          })
        }
      >
        <RefreshCw /> Fetch latest rates now
      </Button>
      <form
        className="border-border flex flex-col gap-3 border-t pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          startTransition(async () => {
            const res = await setManualRateAction(date, "USD", "INR", rate);
            if (!res.ok) return setError(res.error);
            setRate("");
            toast("Rate saved");
            router.refresh();
          });
        }}
      >
        <p className="text-sm font-medium">Enter a rate by hand</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date" htmlFor="rate-date">
            <Input
              id="rate-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          <Field label="1 USD = … INR" htmlFor="rate-value">
            <Input
              id="rate-value"
              inputMode="decimal"
              required
              autoComplete="off"
              placeholder="85.25"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              className="num"
            />
          </Field>
        </div>
        <FormError message={error} />
        <Button type="submit" disabled={pending}>
          Save rate
        </Button>
      </form>
    </Card>
  );
}

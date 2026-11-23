"use client";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";

/** Six-digit code field; calls `onComplete` as soon as six digits are entered. */
export function CodeInput({
  value,
  onChange,
  onComplete,
  disabled,
  id = "code",
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  disabled?: boolean;
  id?: string;
  className?: string;
}) {
  return (
    <Input
      id={id}
      name="code"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]*"
      maxLength={6}
      placeholder="000000"
      aria-label="Six-digit code"
      disabled={disabled}
      value={value}
      onChange={(e) => {
        const next = e.target.value.replace(/\D/g, "").slice(0, 6);
        onChange(next);
        if (next.length === 6) onComplete?.(next);
      }}
      className={cn("num h-14 text-center text-2xl tracking-[0.4em]", className)}
    />
  );
}

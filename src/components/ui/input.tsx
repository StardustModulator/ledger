import type { InputHTMLAttributes, LabelHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "border-border bg-bg text-text placeholder:text-muted/70 h-11 w-full rounded-xl border px-3 text-base",
        "focus-visible:border-accent focus-visible:ring-accent/40 transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none",
        "aria-invalid:border-negative disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("text-muted text-sm font-medium", className)} {...props} />;
}

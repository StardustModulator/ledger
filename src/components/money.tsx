import { cn } from "@/lib/cn";
import { formatMoney, type FormatOptions } from "@/lib/money";

/** An amount: tabular figures, optional income/spend colouring, blurred in privacy mode. */
export function Money({
  minor,
  currency,
  colored = false,
  className,
  ...format
}: {
  minor: bigint;
  currency: string;
  /** Green for money in, default text colour for money out. */
  colored?: boolean;
  className?: string;
} & FormatOptions) {
  return (
    <span
      className={cn("num whitespace-nowrap", colored && minor > 0n && "text-positive", className)}
    >
      {formatMoney(minor, currency, format)}
    </span>
  );
}

export function CurrencyTag({ currency }: { currency: string }) {
  const tone =
    currency === "INR"
      ? "bg-inr/15 text-inr"
      : currency === "USD"
        ? "bg-usd/15 text-usd"
        : "bg-border text-muted";
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-wide", tone)}>
      {currency}
    </span>
  );
}

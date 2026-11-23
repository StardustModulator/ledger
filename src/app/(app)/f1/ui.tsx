import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";

export type Tone = "ok" | "warn" | "bad" | "neutral";

const toneText: Record<Tone, string> = {
  ok: "text-positive",
  warn: "text-warning",
  bad: "text-negative",
  neutral: "text-muted",
};
const toneBg: Record<Tone, string> = {
  ok: "bg-positive",
  warn: "bg-warning",
  bad: "bg-negative",
  neutral: "bg-accent",
};
const toneChip: Record<Tone, string> = {
  ok: "bg-positive/15 text-positive",
  warn: "bg-warning/15 text-warning",
  bad: "bg-negative/15 text-negative-text",
  neutral: "bg-elevated text-text",
};

/** Small status label. The text carries the meaning; colour only reinforces it. */
export function Chip({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap",
        toneChip[tone],
      )}
    >
      {children}
    </span>
  );
}

/** A labelled progress bar. `value` and `max` are plain numbers used only for the bar width. */
export function ProgressBar({
  label,
  value,
  max,
  tone = "neutral",
  valueText,
}: {
  label: string;
  value: number;
  max: number;
  tone?: Tone;
  valueText: string;
}) {
  const percent = max <= 0 ? 0 : Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      aria-valuetext={valueText}
      className="bg-border h-2 w-full overflow-hidden rounded-full"
    >
      <div
        className={cn("h-full rounded-full transition-[width] duration-500", toneBg[tone])}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

/** Ratio of two bigint amounts as a 0–100 number, for bar widths only (never for money maths). */
export function ratio(part: bigint, whole: bigint): number {
  if (whole <= 0n) return 0;
  return Number((part * 10_000n) / whole) / 100;
}

export function Notice({
  tone = "warn",
  title,
  children,
  className,
}: {
  tone?: Exclude<Tone, "neutral" | "ok">;
  title: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "bad" ? "alert" : "status"}
      className={cn(
        "rounded-card mb-6 flex items-start gap-3 border p-4 text-sm",
        tone === "bad" ? "border-negative/50 bg-negative/10" : "border-warning/40 bg-warning/10",
        className,
      )}
    >
      <TriangleAlert className={cn("mt-0.5 size-4 shrink-0", toneText[tone])} aria-hidden />
      <div>
        <p className="font-semibold">{title}</p>
        {children ? <div className="text-muted mt-1">{children}</div> : null}
      </div>
    </div>
  );
}

/** Gentle reminder that some limits or rates haven't been checked for over a year. */
export function StaleRulesBanner({ titles, link = true }: { titles: string[]; link?: boolean }) {
  if (titles.length === 0) return null;
  return (
    <Notice
      title={
        titles.length === 1
          ? "One rule hasn't been checked for over a year"
          : `${titles.length} rules haven't been checked for over a year`
      }
    >
      <p>
        {titles.join(" · ")}. Limits and rates change — check them against the official source, then
        mark them verified.
      </p>
      {link ? (
        <Link
          href="/f1/rules"
          className="text-accent-text mt-1 inline-block font-medium underline-offset-4 hover:underline"
        >
          Review rules
        </Link>
      ) : null}
    </Notice>
  );
}

export function Stat({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: React.ReactNode;
}) {
  return (
    <div>
      <p className="text-muted text-xs">{label}</p>
      <p className="mt-0.5 text-lg font-semibold">{children}</p>
      {hint ? <p className="text-muted mt-0.5 text-xs">{hint}</p> : null}
    </div>
  );
}

/** A real table that scrolls sideways on narrow screens instead of breaking the layout. */
export function DataTable({
  caption,
  columns,
  children,
}: {
  caption: string;
  columns: { label: string; numeric?: boolean; hidden?: boolean }[];
  children: React.ReactNode;
}) {
  return (
    <div
      className="rounded-card border-border bg-surface shadow-card overflow-x-auto border"
      // Keyboard users must be able to scroll a wide table.
      tabIndex={0}
      role="group"
      aria-label="Table"
    >
      <table className="w-full min-w-max text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-border text-muted border-b text-xs">
            {columns.map((c) => (
              <th
                key={c.label}
                scope="col"
                className={cn("px-3 py-2.5 font-medium", c.numeric ? "text-right" : "text-left")}
              >
                {c.hidden ? <span className="sr-only">{c.label}</span> : c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-border divide-y">{children}</tbody>
      </table>
    </div>
  );
}

export const cell = "px-3 py-2.5 align-top";
export const numCell = "px-3 py-2.5 align-top text-right";

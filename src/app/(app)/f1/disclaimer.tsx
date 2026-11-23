import { Info } from "lucide-react";
import { cn } from "@/lib/cn";

/** Shown on every F-1 page that touches visa or tax rules. */
export function Disclaimer({ className }: { className?: string }) {
  return (
    <p role="note" className={cn("text-muted mt-8 flex items-start gap-2 text-xs", className)}>
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>Informational only — verify with JHU OIS / a tax professional.</span>
    </p>
  );
}

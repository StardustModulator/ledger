import type { LucideIcon } from "lucide-react";

/** Friendly empty state: one icon, one sentence, one clear action. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-card border-border flex flex-col items-center border border-dashed px-6 py-12 text-center">
      <span className="bg-accent/15 text-accent-text grid size-14 place-items-center rounded-2xl">
        <Icon className="size-6" aria-hidden />
      </span>
      <h2 className="mt-4 text-lg font-semibold">{title}</h2>
      <p className="text-muted mt-1 max-w-xs text-sm">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

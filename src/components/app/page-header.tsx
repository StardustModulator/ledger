import { ChevronLeft } from "lucide-react";
import Link from "next/link";

export function PageHeader({
  title,
  description,
  back,
  action,
}: {
  title: string;
  description?: string;
  back?: { href: string; label: string };
  action?: React.ReactNode;
}) {
  return (
    <header className="mb-6">
      {back ? (
        <Link
          href={back.href}
          className="text-muted hover:text-text mb-2 -ml-1 inline-flex items-center gap-1 text-sm"
        >
          <ChevronLeft className="size-4" /> {back.label}
        </Link>
      ) : null}
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description ? <p className="text-muted mt-1 text-sm">{description}</p> : null}
        </div>
        {action}
      </div>
    </header>
  );
}

export function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-8">
      <h2 className="text-muted text-sm font-semibold tracking-wide uppercase">{title}</h2>
      {description ? <p className="text-muted mt-1 text-sm">{description}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

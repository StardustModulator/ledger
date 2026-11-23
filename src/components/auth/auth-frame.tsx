import { cn } from "@/lib/cn";

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={cn("size-12", className)}>
      <rect width="48" height="48" rx="12" fill="var(--accent-solid)" />
      <path
        d="M16 12v20a4 4 0 0 0 4 4h13"
        fill="none"
        stroke="#fff"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="33" cy="15" r="3" fill="#fff" opacity="0.7" />
    </svg>
  );
}

export function AuthFrame({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6 py-10">
      <Logo />
      <h1 className="mt-6 text-2xl font-semibold tracking-tight">{title}</h1>
      {subtitle ? <p className="text-muted mt-2 text-sm leading-relaxed">{subtitle}</p> : null}
      <div className="mt-8 flex flex-col gap-4">{children}</div>
    </main>
  );
}

export function FormError({ message }: { message: string | null }) {
  return (
    <p role="alert" aria-live="polite" className="text-negative min-h-5 text-sm">
      {message}
    </p>
  );
}

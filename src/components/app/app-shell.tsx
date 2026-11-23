"use client";

import {
  CalendarClock,
  ChartPie,
  Eye,
  EyeOff,
  GraduationCap,
  Home,
  Landmark,
  Lock,
  Menu,
  PiggyBank,
  Plus,
  Receipt,
  Settings,
  Target,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTransition } from "react";
import { setPreference } from "@/app/(app)/settings/security/actions";
import { Logo } from "@/components/auth/auth-frame";
import { cn } from "@/lib/cn";
import { useAddTransaction } from "@/components/tx/add-transaction";
import { lockNow } from "./auto-lock";

type NavItem = { href: string; label: string; icon: LucideIcon };

/** Desktop sidebar: everything. */
const NAV: NavItem[] = [
  { href: "/", label: "Today", icon: Home },
  { href: "/transactions", label: "Transactions", icon: Receipt },
  { href: "/budget", label: "Budget", icon: PiggyBank },
  { href: "/reports", label: "Reports", icon: ChartPie },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/recurring", label: "Recurring", icon: CalendarClock },
  { href: "/goals", label: "Goals", icon: Target },
  { href: "/f1", label: "F-1 Hub", icon: GraduationCap },
  { href: "/settings", label: "Settings", icon: Settings },
];

/** Phone tab bar: two tabs either side of the + button; the rest lives under "More". */
const TABS: (NavItem & { also?: string[] })[] = [
  { href: "/", label: "Today", icon: Home },
  { href: "/transactions", label: "Transactions", icon: Receipt },
  { href: "/budget", label: "Budget", icon: PiggyBank },
  {
    href: "/more",
    label: "More",
    icon: Menu,
    also: ["/reports", "/accounts", "/recurring", "/goals", "/f1", "/import", "/settings"],
  },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function ShellActions({ privacy, unlockPath }: { privacy: boolean; unlockPath: string }) {
  const [pending, startTransition] = useTransition();
  const iconButton =
    "grid size-11 place-items-center rounded-full text-muted transition-colors hover:bg-elevated hover:text-text";
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        className={iconButton}
        aria-pressed={privacy}
        aria-label={privacy ? "Show amounts" : "Hide amounts"}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            await setPreference("privacy", privacy ? "off" : "on");
          })
        }
      >
        {privacy ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
      </button>
      <button
        type="button"
        className={iconButton}
        aria-label="Lock now"
        onClick={() => lockNow(unlockPath)}
      >
        <Lock className="size-5" />
      </button>
    </div>
  );
}

export function AppShell({
  children,
  privacy,
  unlockPath,
}: {
  children: React.ReactNode;
  privacy: boolean;
  unlockPath: string;
}) {
  const pathname = usePathname();
  const openAdd = useAddTransaction();
  const tab = ({ href, label, icon: Icon, also }: (typeof TABS)[number]) => {
    const active = [href, ...(also ?? [])].some((h) => isActive(pathname, h));
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium",
          active ? "text-accent-text" : "text-muted",
        )}
      >
        <Icon className="size-5" /> {label}
      </Link>
    );
  };
  return (
    <div className="min-h-dvh lg:pl-60">
      <a
        href="#main"
        className="focus:bg-accent-solid sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:px-3 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="border-border bg-surface fixed inset-y-0 left-0 hidden w-60 flex-col border-r p-4 lg:flex print:hidden">
        <Link href="/" className="flex items-center gap-3 px-2 py-1">
          <Logo className="size-8" />
          <span className="text-lg font-semibold tracking-tight">Ledger</span>
        </Link>
        <nav aria-label="Main" className="mt-6 flex flex-1 flex-col gap-1">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
                  active ? "bg-elevated text-text" : "text-muted hover:bg-elevated hover:text-text",
                )}
              >
                <Icon className="size-4.5" /> {label}
              </Link>
            );
          })}
        </nav>
        <button
          type="button"
          onClick={() => openAdd()}
          className="bg-accent-solid mb-3 flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-medium text-white hover:brightness-110"
        >
          <Plus className="size-4" /> Add transaction
          <kbd className="rounded bg-white/20 px-1.5 text-[11px]">N</kbd>
        </button>
        <ShellActions privacy={privacy} unlockPath={unlockPath} />
      </aside>

      {/* Mobile top bar */}
      <header className="border-border bg-bg/85 sticky top-0 z-30 flex h-14 items-center justify-between border-b px-4 pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden">
        <Link href="/" className="flex items-center gap-2.5">
          <Logo className="size-7" />
          <span className="font-semibold tracking-tight">Ledger</span>
        </Link>
        <ShellActions privacy={privacy} unlockPath={unlockPath} />
      </header>

      <main id="main" className="mx-auto w-full max-w-3xl px-4 pt-6 pb-28 lg:px-8 lg:pb-12">
        {children}
      </main>

      {/* Mobile bottom tabs */}
      <nav
        aria-label="Main"
        className="border-border bg-surface/95 fixed inset-x-0 bottom-0 z-30 flex border-t pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden print:hidden"
      >
        {TABS.slice(0, 2).map(tab)}
        <div className="flex w-16 shrink-0 items-start justify-center">
          <button
            type="button"
            aria-label="Add transaction"
            onClick={() => openAdd()}
            className="bg-accent-solid shadow-card -mt-5 grid size-14 place-items-center rounded-full text-white transition-transform active:scale-95"
          >
            <Plus className="size-6" />
          </button>
        </div>
        {TABS.slice(2).map(tab)}
      </nav>
    </div>
  );
}

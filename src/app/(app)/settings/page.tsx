import {
  ArrowLeftRight,
  BellRing,
  ChevronRight,
  DatabaseBackup,
  Shapes,
  ShieldCheck,
  UserRound,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { requireSession } from "@/server/auth/session";

const SECTIONS: { href: string; label: string; description: string; icon: LucideIcon }[] = [
  {
    href: "/settings/profile",
    label: "Profile & currency",
    description: "Name, base currency, time zone",
    icon: UserRound,
  },
  {
    href: "/settings/currency",
    label: "Exchange rates",
    description: "Daily rates, manual rates, sync status",
    icon: ArrowLeftRight,
  },
  {
    href: "/settings/categories",
    label: "Categories",
    description: "Groups and categories for spending and income",
    icon: Shapes,
  },
  {
    href: "/settings/rules",
    label: "Rules",
    description: "Categorise automatically by payee, note or amount",
    icon: Wand2,
  },
  {
    href: "/settings/reminders",
    label: "Daily reminder",
    description: "An optional nudge to close the day",
    icon: BellRing,
  },
  {
    href: "/settings/data",
    label: "Data & backups",
    description: "Export CSV or JSON, backup status",
    icon: DatabaseBackup,
  },
  {
    href: "/settings/security",
    label: "Security",
    description: "Passkeys, authenticator app, recovery codes, sessions, activity",
    icon: ShieldCheck,
  },
];

export default async function SettingsPage() {
  await requireSession();
  return (
    <>
      <PageHeader title="Settings" back={{ href: "/more", label: "More" }} />
      <Card className="divide-border divide-y">
        {SECTIONS.map(({ href, label, description, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="first:rounded-t-card last:rounded-b-card hover:bg-elevated flex items-center gap-4 p-4 transition-colors"
          >
            <Icon className="text-accent-text size-5 shrink-0" />
            <span className="flex-1">
              <span className="block font-medium">{label}</span>
              <span className="text-muted block text-sm">{description}</span>
            </span>
            <ChevronRight className="text-muted size-4" />
          </Link>
        ))}
      </Card>
    </>
  );
}

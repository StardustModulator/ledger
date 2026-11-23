import {
  CalendarClock,
  ChartPie,
  ChevronRight,
  Landmark,
  Settings,
  Target,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { requireSession } from "@/server/auth/session";

const MORE_LINKS: { href: string; label: string; description: string; icon: LucideIcon }[] = [
  {
    href: "/reports",
    label: "Reports",
    description: "Spending, cash flow, net worth, runway",
    icon: ChartPie,
  },
  {
    href: "/accounts",
    label: "Accounts",
    description: "Balances, registers, reconcile",
    icon: Landmark,
  },
  {
    href: "/recurring",
    label: "Recurring & bills",
    description: "Rent, subscriptions, pay",
    icon: CalendarClock,
  },
  {
    href: "/goals",
    label: "Goals",
    description: "Sinking funds and savings targets",
    icon: Target,
  },
  {
    href: "/settings",
    label: "Settings",
    description: "Categories, rules, security",
    icon: Settings,
  },
];

export default async function MorePage() {
  await requireSession();
  return (
    <>
      <PageHeader title="More" />
      <Card className="divide-border divide-y">
        {MORE_LINKS.map(({ href, label, description, icon: Icon }) => (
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

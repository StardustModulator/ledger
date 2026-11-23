import {
  BadgeCheck,
  ChevronRight,
  Clock,
  CreditCard,
  FileText,
  GraduationCap,
  IdCard,
  Receipt,
  Scale,
  Send,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Money } from "@/components/money";
import { Card } from "@/components/ui/card";
import { todayIn } from "@/lib/dates";
import { docStatus } from "@/lib/f1/timeline";
import { totalOutstanding } from "@/lib/f1/tuition";
import { formatHours } from "@/lib/f1/work";
import { requireSession } from "@/server/auth/session";
import { listDocs } from "@/server/data/f1/documents";
import { staleRuleTitles } from "@/server/data/f1/rules";
import { listTuitionBills } from "@/server/data/f1/tuition";
import { loadWorkPage } from "@/server/data/f1/work";
import { Disclaimer } from "./disclaimer";
import { Chip, StaleRulesBanner, type Tone } from "./ui";

type Tile = {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
  status?: { tone: Tone; text: React.ReactNode };
};

export default async function F1HubPage() {
  const { user } = await requireSession();
  const today = todayIn(user.timezone);
  const [stale, work, bills, docs] = await Promise.all([
    staleRuleTitles(today),
    loadWorkPage(today),
    listTuitionBills(),
    listDocs(),
  ]);
  const outstanding = totalOutstanding(bills);
  const attention = docs.filter((d) => {
    const status = docStatus(d.expiryDate, d.remindDaysBefore, today);
    return status === "expired" || status === "due_soon";
  }).length;
  const week = work.thisWeek;

  const tiles: Tile[] = [
    {
      href: "/f1/remittances",
      label: "Remittances",
      description: "India → US transfers, LRS limit and TCS",
      icon: Send,
    },
    {
      href: "/f1/work",
      label: "Work hours",
      description: `On-campus hours against the ${work.limits.weeklyCap} h weekly cap`,
      icon: Clock,
      status:
        week.onCampusHours > 0
          ? {
              tone: week.status === "over" ? "bad" : week.status === "warn" ? "warn" : "ok",
              text: `${formatHours(week.onCampusHours)} h this week`,
            }
          : undefined,
    },
    {
      href: "/f1/paychecks",
      label: "Paychecks",
      description: "Paystubs, withholding and the FICA check",
      icon: Receipt,
    },
    {
      href: "/f1/tuition",
      label: "Tuition & fees",
      description: "Semester bills, payments and what is still due",
      icon: GraduationCap,
      status:
        outstanding > 0n
          ? {
              tone: "neutral",
              text: (
                <>
                  <Money minor={outstanding} currency="USD" trimZeros /> due
                </>
              ),
            }
          : undefined,
    },
    {
      href: "/f1/i20",
      label: "I-20 funds",
      description: "Funds available against what the I-20 requires",
      icon: BadgeCheck,
    },
    {
      href: "/f1/documents",
      label: "Documents & dates",
      description: "Passport, visa, I-20, travel signature, CPT and OPT",
      icon: IdCard,
      status: attention > 0 ? { tone: "warn", text: `${attention} need attention` } : undefined,
    },
    {
      href: "/f1/credit",
      label: "Credit builder",
      description: "Card utilisation, due dates and your score",
      icon: CreditCard,
    },
    {
      href: "/f1/tax",
      label: "Tax season",
      description: "Checklist, income by type, days in the US, export",
      icon: FileText,
    },
    {
      href: "/f1/rules",
      label: "Rules & rates",
      description: "Every limit the hub uses, and when it was last checked",
      icon: Scale,
      status: stale.length > 0 ? { tone: "warn", text: `${stale.length} to review` } : undefined,
    },
  ];

  return (
    <>
      <PageHeader
        title="F-1 Hub"
        description="Helpers for life on a student visa."
        back={{ href: "/more", label: "More" }}
      />
      <StaleRulesBanner titles={stale} />
      <nav aria-label="F-1 Hub sections">
        <ul className="grid gap-3 sm:grid-cols-2">
          {tiles.map(({ href, label, description, icon: Icon, status }) => (
            <li key={href}>
              <Link href={href} className="rounded-card block h-full">
                <Card className="hover:bg-elevated flex h-full items-center gap-4 p-4 transition-colors">
                  <span className="bg-accent/15 text-accent-text grid size-10 shrink-0 place-items-center rounded-xl">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{label}</span>
                      {status ? <Chip tone={status.tone}>{status.text}</Chip> : null}
                    </span>
                    <span className="text-muted mt-0.5 block text-sm">{description}</span>
                  </span>
                  <ChevronRight className="text-muted size-4 shrink-0" aria-hidden />
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Disclaimer />
    </>
  );
}

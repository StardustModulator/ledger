import { PageHeader } from "@/components/app/page-header";
import { todayIn } from "@/lib/dates";
import { isRuleStale, RULE_INFO } from "@/lib/f1/rules";
import { requireSession } from "@/server/auth/session";
import { loadRuleEntries } from "@/server/data/f1/rules";
import { Disclaimer } from "../disclaimer";
import { StaleRulesBanner } from "../ui";
import { RulesBoard } from "./rules-board";

export default async function F1RulesPage() {
  const { user } = await requireSession();
  const today = todayIn(user.timezone);
  const { entries } = await loadRuleEntries();
  const rules = entries.map((e) => ({ ...e, stale: isRuleStale(e.lastVerified, today) }));
  return (
    <>
      <PageHeader
        title="Rules & rates"
        description="Every limit and rate the F-1 Hub uses. Edit them when the rules change."
        back={{ href: "/f1", label: "F-1 Hub" }}
      />
      <StaleRulesBanner
        titles={rules.filter((r) => r.stale).map((r) => RULE_INFO[r.key].title)}
        link={false}
      />
      <RulesBoard rules={rules} />
      <Disclaimer />
    </>
  );
}

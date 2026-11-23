import { PageHeader } from "@/components/app/page-header";
import { requireSession } from "@/server/auth/session";
import { listRules, ruleSuggestions } from "@/server/data/rules";
import { RulesBoard } from "./rules-board";

export default async function RulesPage() {
  await requireSession();
  const [rules, suggestions] = await Promise.all([listRules(), ruleSuggestions()]);
  return (
    <>
      <PageHeader
        title="Rules"
        description="Categorise automatically by payee, note, account or amount."
        back={{ href: "/settings", label: "Settings" }}
      />
      <RulesBoard rules={rules} suggestions={suggestions} />
    </>
  );
}

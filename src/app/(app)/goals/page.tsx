import { PageHeader } from "@/components/app/page-header";
import { todayIn } from "@/lib/dates";
import { requireSession } from "@/server/auth/session";
import { listGoals } from "@/server/data/goals";
import { GoalsBoard } from "./goals-board";

export default async function GoalsPage() {
  const { user } = await requireSession();
  const goals = await listGoals(todayIn(user.timezone), user.baseCurrency);
  return (
    <>
      <PageHeader
        title="Goals"
        description="Sinking funds and savings targets."
        back={{ href: "/more", label: "More" }}
      />
      <GoalsBoard goals={goals} />
    </>
  );
}

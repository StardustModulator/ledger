import { PageHeader } from "@/components/app/page-header";
import { todayIn } from "@/lib/dates";
import { requireSession } from "@/server/auth/session";
import { listCards, listCreditScores } from "@/server/data/f1/credit";
import { CreditBoard } from "./credit-board";

export default async function CreditPage() {
  const { user } = await requireSession();
  const today = todayIn(user.timezone);
  const [cards, scores] = await Promise.all([listCards(today), listCreditScores()]);
  return (
    <>
      <PageHeader
        title="Credit builder"
        description="Keep utilisation low, pay in full, and watch the score grow."
        back={{ href: "/f1", label: "F-1 Hub" }}
      />
      <CreditBoard cards={cards} scores={scores} />
    </>
  );
}

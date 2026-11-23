import { PageHeader } from "@/components/app/page-header";
import { todayIn } from "@/lib/dates";
import { requireSession } from "@/server/auth/session";
import { loadRemittancePage } from "@/server/data/f1/remittances";
import { Disclaimer } from "../disclaimer";
import { RemittanceBoard } from "./remittance-board";

export default async function RemittancesPage() {
  const { user } = await requireSession();
  const page = await loadRemittancePage(todayIn(user.timezone));
  return (
    <>
      <PageHeader
        title="Remittances"
        description="Money sent from India, tracked per remitter and Indian financial year."
        back={{ href: "/f1", label: "F-1 Hub" }}
      />
      <RemittanceBoard page={page} />
      <Disclaimer />
    </>
  );
}

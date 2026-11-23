import { PageHeader } from "@/components/app/page-header";
import { todayIn } from "@/lib/dates";
import { requireSession } from "@/server/auth/session";
import { loadWorkPage } from "@/server/data/f1/work";
import { Disclaimer } from "../disclaimer";
import { WorkBoard } from "./work-board";

export default async function WorkPage() {
  const { user } = await requireSession();
  const page = await loadWorkPage(todayIn(user.timezone));
  return (
    <>
      <PageHeader
        title="Work hours"
        description="On-campus hours, counted Monday to Sunday."
        back={{ href: "/f1", label: "F-1 Hub" }}
      />
      <WorkBoard page={page} />
      <Disclaimer />
    </>
  );
}

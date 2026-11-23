import { PageHeader } from "@/components/app/page-header";
import { todayIn } from "@/lib/dates";
import { requireSession } from "@/server/auth/session";
import { loadI20Page } from "@/server/data/f1/i20";
import { Disclaimer } from "../disclaimer";
import { I20Board } from "./i20-board";

export default async function I20Page() {
  const { user } = await requireSession();
  const page = await loadI20Page(todayIn(user.timezone));
  return (
    <>
      <PageHeader
        title="I-20 funds"
        description="What your I-20 says you need, and what you can show."
        back={{ href: "/f1", label: "F-1 Hub" }}
      />
      <I20Board page={page} />
      <Disclaimer />
    </>
  );
}

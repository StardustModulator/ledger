import { PageHeader } from "@/components/app/page-header";
import { requireSession } from "@/server/auth/session";
import { getRules } from "@/server/data/f1/rules";
import { listTuitionBills } from "@/server/data/f1/tuition";
import { Disclaimer } from "../disclaimer";
import { TuitionBoard } from "./tuition-board";

export default async function TuitionPage() {
  await requireSession();
  const [bills, rules] = await Promise.all([listTuitionBills(), getRules()]);
  return (
    <>
      <PageHeader
        title="Tuition & fees"
        description="Semester bills, what you have paid and what is still due."
        back={{ href: "/f1", label: "F-1 Hub" }}
      />
      <TuitionBoard bills={bills} defaults={rules.tuition} />
      <Disclaimer />
    </>
  );
}

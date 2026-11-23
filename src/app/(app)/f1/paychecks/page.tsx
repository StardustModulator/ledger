import { PageHeader } from "@/components/app/page-header";
import { requireSession } from "@/server/auth/session";
import { listPaystubs } from "@/server/data/f1/paystubs";
import { Disclaimer } from "../disclaimer";
import { PaycheckBoard } from "./paycheck-board";

export default async function PaychecksPage() {
  await requireSession();
  const stubs = await listPaystubs();
  return (
    <>
      <PageHeader
        title="Paychecks"
        description="Log each paystub to check what was withheld."
        back={{ href: "/f1", label: "F-1 Hub" }}
      />
      <PaycheckBoard stubs={stubs} />
      <Disclaimer />
    </>
  );
}

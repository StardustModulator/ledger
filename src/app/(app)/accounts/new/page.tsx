import { PageHeader } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { todayIn } from "@/lib/dates";
import { requireSession } from "@/server/auth/session";
import { listInstitutions } from "@/server/data/accounts";
import { AccountForm } from "../account-form";

export default async function NewAccountPage() {
  const { user } = await requireSession();
  return (
    <>
      <PageHeader title="Add account" back={{ href: "/accounts", label: "Accounts" }} />
      <Card className="p-5">
        <AccountForm institutions={await listInstitutions()} today={todayIn(user.timezone)} />
      </Card>
    </>
  );
}

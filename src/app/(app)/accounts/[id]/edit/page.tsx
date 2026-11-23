import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { todayIn } from "@/lib/dates";
import { requireSession } from "@/server/auth/session";
import { accountHasTransactions, getAccount, listInstitutions } from "@/server/data/accounts";
import { AccountForm } from "../../account-form";

export default async function EditAccountPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireSession();
  const { id } = await params;
  const account = await getAccount(id);
  if (!account) notFound();
  const [institutions, hasTransactions] = await Promise.all([
    listInstitutions(),
    accountHasTransactions(id),
  ]);
  return (
    <>
      <PageHeader title="Edit account" back={{ href: `/accounts/${id}`, label: account.name }} />
      <Card className="p-5">
        <AccountForm
          account={account}
          institutions={institutions}
          today={todayIn(user.timezone)}
          hasTransactions={hasTransactions}
        />
      </Card>
    </>
  );
}

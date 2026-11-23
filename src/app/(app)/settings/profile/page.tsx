import { PageHeader } from "@/components/app/page-header";
import { requireSession } from "@/server/auth/session";
import { ProfileForm } from "./profile-form";

export default async function ProfilePage() {
  const { user } = await requireSession();
  return (
    <>
      <PageHeader title="Profile & currency" back={{ href: "/settings", label: "Settings" }} />
      <ProfileForm
        displayName={user.displayName}
        baseCurrency={user.baseCurrency}
        timezone={user.timezone}
      />
    </>
  );
}

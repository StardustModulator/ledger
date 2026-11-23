import { PageHeader } from "@/components/app/page-header";
import { requireSession } from "@/server/auth/session";
import { listSubscriptions, vapidPublicKey } from "@/server/data/reminders";
import { ReminderSettings } from "./reminder-settings";

export default async function RemindersPage() {
  const { user } = await requireSession();
  const devices = await listSubscriptions();
  return (
    <>
      <PageHeader title="Daily reminder" back={{ href: "/settings", label: "Settings" }} />
      <ReminderSettings
        reminderTime={user.reminderTime}
        vapidPublicKey={vapidPublicKey()}
        devices={devices.map((d) => ({ endpoint: d.endpoint, deviceName: d.deviceName }))}
      />
    </>
  );
}

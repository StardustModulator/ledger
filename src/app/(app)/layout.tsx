import { cookies } from "next/headers";
import { AppShell } from "@/components/app/app-shell";
import { AutoLock } from "@/components/app/auto-lock";
import { ReauthProvider } from "@/components/app/reauth";
import { requireSession } from "@/server/auth/session";
import { env } from "@/server/env";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireSession();
  const privacy = (await cookies()).get("privacy")?.value === "on";
  const unlockPath = env().UNLOCK_PATH;
  return (
    <ReauthProvider>
      <AutoLock idleMinutes={user.idleTimeoutMinutes} unlockPath={unlockPath} />
      <AppShell privacy={privacy} unlockPath={unlockPath}>
        {children}
      </AppShell>
    </ReauthProvider>
  );
}

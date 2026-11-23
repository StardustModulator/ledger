import { redirect } from "next/navigation";
import { SetupWizard } from "@/components/auth/setup-wizard";
import { UnlockScreen } from "@/components/auth/unlock-screen";
import { getSession, isSetupComplete } from "@/server/auth/session";

// Reached only through the secret unlock path (the proxy rewrites it here).
export default async function UnlockPage() {
  if (await getSession()) redirect("/");
  return (await isSetupComplete()) ? <UnlockScreen /> : <SetupWizard />;
}

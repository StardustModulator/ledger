import { count, isNotNull, isNull } from "drizzle-orm";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { getDb, schema } from "@/db";
import { requireSession } from "@/server/auth/session";

export default async function TodayPage() {
  const { user } = await requireSession();
  const db = await getDb();
  const [[passkeys], [totp], [codes]] = await Promise.all([
    db.select({ n: count() }).from(schema.passkey),
    db
      .select({ n: count() })
      .from(schema.totpSecret)
      .where(isNotNull(schema.totpSecret.confirmedAt)),
    db.select({ n: count() }).from(schema.recoveryCode).where(isNull(schema.recoveryCode.usedAt)),
  ]);
  const today = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: user.timezone,
  }).format(new Date());

  return (
    <>
      <PageHeader
        title={user.displayName ? `Hi, ${user.displayName}` : "Today"}
        description={today}
      />
      <Link href="/settings/security" className="rounded-card block">
        <Card className="hover:bg-elevated flex items-start gap-4 p-5 transition-colors">
          <ShieldCheck className="text-positive mt-0.5 size-5 shrink-0" />
          <div>
            <p className="font-medium">Your ledger is locked down</p>
            <p className="text-muted mt-1 text-sm">
              {passkeys.n} passkey{passkeys.n === 1 ? "" : "s"} ·{" "}
              {totp.n > 0 ? "authenticator app on" : "no authenticator app"} · {codes.n} recovery
              code{codes.n === 1 ? "" : "s"} left
            </p>
          </div>
        </Card>
      </Link>
    </>
  );
}

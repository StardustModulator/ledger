import { count, desc, isNotNull, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { PageHeader, Section } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { getDb, schema } from "@/db";
import { listActiveSessions, requireSession } from "@/server/auth/session";
import {
  PasskeysPanel,
  PreferencesPanel,
  RecoveryPanel,
  SessionsPanel,
  TotpPanel,
} from "./security-panels";

const ACTION_LABELS: Record<string, string> = {
  "auth.login": "Signed in",
  "auth.reauth": "Identity confirmed",
  "auth.failed": "Failed sign-in attempt",
  "auth.lockout": "Sign-in locked (too many attempts)",
  "auth.lock": "Locked",
  "setup.completed": "Setup completed",
  "passkey.added": "Passkey added",
  "passkey.renamed": "Passkey renamed",
  "passkey.removed": "Passkey removed",
  "totp.enabled": "Authenticator app set up",
  "totp.removed": "Authenticator app turned off",
  "recovery.generated": "Recovery codes generated",
  "recovery.used": "Recovery code used",
  "session.revoked": "Device signed out",
  "session.revoked_others": "Other devices signed out",
  "settings.changed": "Setting changed",
};

function describeDevice(ua: string): string {
  const os = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Mac OS X/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows"
            : /Linux/.test(ua)
              ? "Linux"
              : "Unknown device";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "";
  return browser ? `${os} · ${browser}` : os;
}

export default async function SecurityPage() {
  const { session, user } = await requireSession();
  const db = await getDb();
  const jar = await cookies();
  const [passkeys, [totp], [codes], sessions, log] = await Promise.all([
    db.select().from(schema.passkey).orderBy(schema.passkey.createdAt),
    db
      .select({ n: count() })
      .from(schema.totpSecret)
      .where(isNotNull(schema.totpSecret.confirmedAt)),
    db.select({ n: count() }).from(schema.recoveryCode).where(isNull(schema.recoveryCode.usedAt)),
    listActiveSessions(user.idleTimeoutMinutes),
    db.select().from(schema.auditLog).orderBy(desc(schema.auditLog.at)).limit(50),
  ]);
  const fmt = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: user.timezone,
  });

  return (
    <>
      <PageHeader title="Security" back={{ href: "/settings", label: "Settings" }} />

      <Section title="Passkeys" description="Unlock with Face ID, fingerprint or your device PIN.">
        <PasskeysPanel
          passkeys={passkeys.map((p) => ({
            id: p.id,
            name: p.deviceName,
            createdAt: p.createdAt.toISOString(),
            lastUsedAt: p.lastUsedAt?.toISOString() ?? null,
          }))}
        />
      </Section>

      <Section title="Backup sign-in">
        <div className="flex flex-col gap-3">
          <TotpPanel enabled={totp.n > 0} />
          <RecoveryPanel remaining={codes.n} />
        </div>
      </Section>

      <Section title="Devices signed in">
        <SessionsPanel
          sessions={sessions.map((s) => ({
            id: s.id,
            current: s.id === session.id,
            method: s.authMethod,
            device: describeDevice(s.userAgent),
            createdAt: s.createdAt.toISOString(),
            lastSeenAt: s.lastSeenAt.toISOString(),
          }))}
        />
      </Section>

      <Section title="Privacy & display">
        <PreferencesPanel
          theme={jar.get("theme")?.value === "light" ? "light" : "dark"}
          privacy={jar.get("privacy")?.value === "on"}
          idleMinutes={user.idleTimeoutMinutes}
        />
      </Section>

      <Section title="Recent activity" description="The last 50 security events.">
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-muted text-xs">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  When
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Event
                </th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {log.map((entry) => (
                <tr key={entry.id}>
                  <td className="num text-muted px-4 py-2.5 whitespace-nowrap">
                    {fmt.format(entry.at)}
                  </td>
                  <td className="px-4 py-2.5">
                    {ACTION_LABELS[entry.action] ?? entry.action}
                    {entry.meta && "method" in entry.meta ? (
                      <span className="text-muted"> · {String(entry.meta.method)}</span>
                    ) : null}
                    {entry.meta && "kind" in entry.meta ? (
                      <span className="text-muted"> · {String(entry.meta.kind)}</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </Section>
    </>
  );
}

import { desc, eq } from "drizzle-orm";
import { PageHeader, Section } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { getDb, schema } from "@/db";
import { requireSession } from "@/server/auth/session";
import { lastJobRun, olderThan } from "@/server/jobs";
import { ExportPanel } from "./export-panel";

function size(bytes: number) {
  return bytes >= 1_048_576
    ? `${(bytes / 1_048_576).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default async function DataPage() {
  const { user } = await requireSession();
  const db = await getDb();
  const [[backup], heartbeat] = await Promise.all([
    db
      .select()
      .from(schema.jobRun)
      .where(eq(schema.jobRun.job, "backup"))
      .orderBy(desc(schema.jobRun.startedAt))
      .limit(1),
    lastJobRun(),
  ]);
  const fmt = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: user.timezone,
  });
  const stale = backup ? olderThan(backup.startedAt, 36) : false;

  return (
    <>
      <PageHeader title="Data & backups" back={{ href: "/settings", label: "Settings" }} />

      <Section title="Automatic backups">
        <Card className="p-5 text-sm">
          {backup ? (
            <>
              <p
                className={`font-medium ${backup.ok && !stale ? "text-positive" : "text-warning"}`}
              >
                {backup.ok
                  ? stale
                    ? "Last backup is more than a day old"
                    : "Backups are running"
                  : "The last backup failed"}
              </p>
              <p className="text-muted mt-1">
                Last run {fmt.format(backup.startedAt)}
                {typeof backup.detail?.bytes === "number" ? ` · ${size(backup.detail.bytes)}` : ""}
                {backup.detail?.name ? ` · ${String(backup.detail.name)}` : ""}
              </p>
            </>
          ) : (
            <>
              <p className="text-warning font-medium">No nightly backup has reported in yet</p>
              <p className="text-muted mt-1">
                The nightly encrypted backup starts once the deploy guide&apos;s step 15 is done.
                Until then, download a copy below from time to time.
              </p>
            </>
          )}
          <p className="text-muted mt-3">
            {heartbeat
              ? `Daily jobs last ran ${fmt.format(heartbeat.startedAt)}.`
              : "Daily jobs have not run yet."}{" "}
            To restore, follow “Restore drill” in{" "}
            <code className="font-mono text-xs">docs/RUNBOOK.md</code>.
          </p>
        </Card>
      </Section>

      <Section
        title="Download your data"
        description="Every download asks you to confirm it's you first."
      >
        <ExportPanel hasBackupKey={Boolean(process.env.AGE_PUBLIC_KEY)} />
      </Section>
    </>
  );
}

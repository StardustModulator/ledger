import "server-only";
import { and, desc, eq, gte } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { syncRates } from "./data/fx";
import { postDueRecurring } from "./data/recurring";
import { sendDueReminders } from "./data/reminders";
import { seedDefaults } from "./data/seed";
import { pruneUndoSnapshots } from "./data/transactions";

export type JobTrigger = "scheduler" | "lazy";
export type JobReport = { ok: boolean; trigger: JobTrigger; ran: string[]; errors: string[] };

type Job = { name: string; run: () => Promise<unknown> };

/** Idempotent daily work. Every job must be safe to run any number of times. */
const JOBS: Job[] = [
  { name: "seed-defaults", run: seedDefaults },
  { name: "fx-rates", run: () => syncRates() },
  { name: "recurring", run: () => postDueRecurring() },
  { name: "prune-undo", run: pruneUndoSnapshots },
  { name: "reminders", run: () => sendDueReminders() },
];

const HEARTBEAT = "daily";

/** Runs every job and records a heartbeat row (shown in Settings). Never throws. */
export async function runJobs(trigger: JobTrigger): Promise<JobReport> {
  const db = await getDb();
  const [beat] = await db
    .insert(schema.jobRun)
    .values({ job: HEARTBEAT, detail: { trigger } })
    .returning({ id: schema.jobRun.id });
  const report: JobReport = { ok: true, trigger, ran: [], errors: [] };
  for (const job of JOBS) {
    try {
      await job.run();
      report.ran.push(job.name);
    } catch {
      report.ok = false;
      report.errors.push(job.name);
    }
  }
  await db
    .update(schema.jobRun)
    .set({
      finishedAt: new Date(),
      ok: report.ok,
      detail: { trigger, ran: report.ran.join(","), errors: report.errors.join(",") },
    })
    .where(eq(schema.jobRun.id, beat.id));
  return report;
}

/**
 * Lazy fallback: if the scheduler hasn't run in the last 20 hours, do the daily work now
 * (called when the app is opened), so nothing depends on the scheduler being on time.
 */
export async function ensureDailyJobs(): Promise<void> {
  const db = await getDb();
  const [recent] = await db
    .select({ id: schema.jobRun.id })
    .from(schema.jobRun)
    .where(
      and(
        eq(schema.jobRun.job, HEARTBEAT),
        gte(schema.jobRun.startedAt, new Date(Date.now() - 20 * 3_600_000)),
      ),
    )
    .limit(1);
  if (!recent) await runJobs("lazy");
}

export async function lastJobRun() {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(schema.jobRun)
    .where(eq(schema.jobRun.job, HEARTBEAT))
    .orderBy(desc(schema.jobRun.startedAt))
    .limit(1);
  return row ?? null;
}

/** True when `date` is more than `hours` hours in the past. */
export const olderThan = (date: Date, hours: number) =>
  Date.now() - date.getTime() > hours * 3_600_000;

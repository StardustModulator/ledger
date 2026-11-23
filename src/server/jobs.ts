import "server-only";
import { seedDefaults } from "./data/seed";
import { pruneUndoSnapshots } from "./data/transactions";

export type JobTrigger = "scheduler" | "lazy";
export type JobReport = { ok: boolean; trigger: JobTrigger; ran: string[]; errors: string[] };

type Job = { name: string; run: () => Promise<void> };

/** Idempotent daily work. Jobs are registered here as features land (FX rates, recurring, …). */
const JOBS: Job[] = [
  { name: "seed-defaults", run: seedDefaults },
  { name: "prune-undo", run: pruneUndoSnapshots },
];

export async function runJobs(trigger: JobTrigger): Promise<JobReport> {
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
  return report;
}

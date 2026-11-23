import { z } from "zod";
import { getDb, schema } from "@/db";
import { safeEqual } from "@/server/crypto";
import { env } from "@/server/env";
import { notFoundResponse } from "@/server/not-found-response";

export const dynamic = "force-dynamic";

const report = z.object({
  ok: z.boolean(),
  name: z.string().max(120).optional(),
  bytes: z.number().int().nonnegative().optional(),
});

/** Called by the nightly backup workflow so Settings can show when the last backup ran. */
export async function POST(request: Request) {
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!bearer || !safeEqual(bearer, env().CRON_SECRET)) return notFoundResponse();
  const parsed = report.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad_request" }, { status: 400 });
  const db = await getDb();
  await db.insert(schema.jobRun).values({
    job: "backup",
    finishedAt: new Date(),
    ok: parsed.data.ok,
    detail: { name: parsed.data.name ?? null, bytes: parsed.data.bytes ?? null },
  });
  return Response.json({ ok: true });
}

export const GET = notFoundResponse;

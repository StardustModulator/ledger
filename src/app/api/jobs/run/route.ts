import { safeEqual } from "@/server/crypto";
import { env } from "@/server/env";
import { runJobs } from "@/server/jobs";
import { notFoundResponse } from "@/server/not-found-response";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Hourly scheduler entry point (GitHub Actions). Bearer CRON_SECRET or 404. */
export async function POST(request: Request) {
  // The proxy already checked this; checked again here so the route is safe on its own.
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!bearer || !safeEqual(bearer, env().CRON_SECRET)) return notFoundResponse();
  const result = await runJobs("scheduler");
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}

export const GET = notFoundResponse;

import { runAuthAction } from "@/server/auth/handlers";
import { notFoundResponse } from "@/server/not-found-response";

export const dynamic = "force-dynamic";

export async function POST(request: Request, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params;
  let input: unknown = {};
  try {
    const text = await request.text();
    if (text.length > 20_000) return notFoundResponse();
    input = text ? JSON.parse(text) : {};
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  const result = await runAuthAction(action, input);
  if (result.status === 404) return notFoundResponse();
  return Response.json(result.body ?? {}, {
    status: result.status,
    headers: { "Cache-Control": "no-store" },
  });
}

export const GET = notFoundResponse;

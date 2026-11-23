import { todayIn } from "@/lib/dates";
import { audit } from "@/server/auth/audit";
import { getSession } from "@/server/auth/session";
import { isTaxYear, taxPackCsv } from "@/server/data/f1/tax";
import { notFoundResponse } from "@/server/not-found-response";

export const dynamic = "force-dynamic";

/** `/api/f1/tax?year=2026` — the tax-season pack for one calendar year as a CSV download. */
export async function GET(request: Request) {
  const current = await getSession();
  if (!current) return notFoundResponse();
  const year = Number(new URL(request.url).searchParams.get("year"));
  if (!isTaxYear(year)) return notFoundResponse();
  const csv = await taxPackCsv(year, todayIn(current.user.timezone));
  await audit("f1.tax.exported", { meta: { year } });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="ledger-tax-pack-${year}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

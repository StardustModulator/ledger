import { Encrypter } from "age-encryption";
import { audit } from "@/server/auth/audit";
import { getSession, isFreshAuth } from "@/server/auth/session";
import { CSV_TABLES, exportCsv, exportEverything, type CsvTable } from "@/server/data/export";
import { notFoundResponse } from "@/server/not-found-response";

export const dynamic = "force-dynamic";

function download(body: BodyInit, type: string, filename: string) {
  return new Response(body, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Data export. Needs a session that re-authenticated in the last 5 minutes.
 *   /api/export/json          everything as JSON
 *   /api/export/backup        the same JSON, encrypted with your age public key
 *   /api/export/<table>.csv   one table as CSV
 */
export async function GET(_request: Request, ctx: { params: Promise<{ kind: string }> }) {
  const current = await getSession();
  if (!current) return notFoundResponse();
  if (!isFreshAuth(current.session))
    return Response.json({ error: "reauth_required" }, { status: 403 });
  const { kind } = await ctx.params;
  const stamp = new Date().toISOString().slice(0, 10);

  if (kind === "json" || kind === "backup") {
    const json = JSON.stringify(await exportEverything(), null, kind === "json" ? 2 : 0);
    if (kind === "json") {
      await audit("export.json");
      return download(json, "application/json", `ledger-${stamp}.json`);
    }
    const recipient = process.env.AGE_PUBLIC_KEY;
    if (!recipient) return Response.json({ error: "no_backup_key" }, { status: 409 });
    const encrypter = new Encrypter();
    encrypter.addRecipient(recipient);
    const encrypted = await encrypter.encrypt(json);
    await audit("export.backup");
    return download(
      new Uint8Array(encrypted),
      "application/octet-stream",
      `ledger-${stamp}.json.age`,
    );
  }

  const table = kind.replace(/\.csv$/, "");
  if (kind.endsWith(".csv") && (CSV_TABLES as readonly string[]).includes(table)) {
    await audit("export.csv", { meta: { table } });
    return download(
      await exportCsv(table as CsvTable),
      "text/csv; charset=utf-8",
      `ledger-${table}-${stamp}.csv`,
    );
  }
  return notFoundResponse();
}

import "server-only";
import { getDb, schema, type DbOrTx } from "@/db";

type Meta = Record<string, string | number | boolean | null>;

/** Append an audit entry. Never put amounts, notes, codes or tokens in `meta`. */
export async function audit(
  action: string,
  details: { entity?: string; entityId?: string; meta?: Meta; actor?: string } = {},
  tx?: DbOrTx,
) {
  const db = tx ?? (await getDb());
  await db.insert(schema.auditLog).values({
    action,
    actor: details.actor ?? "user",
    entity: details.entity,
    entityId: details.entityId,
    meta: details.meta,
  });
}

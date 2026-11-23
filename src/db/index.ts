import "server-only";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
/** A database handle or an open transaction — pass this around so helpers work inside transactions. */
export type DbOrTx = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

const store = globalThis as { __ledgerDb?: Promise<Db> };

/**
 * Production: Neon over WebSockets (`postgres://` URL). Otherwise: embedded PGlite
 * (folder in `.data/` for dev, in-memory for unit tests) with migrations applied automatically.
 */
export function getDb(): Promise<Db> {
  return (store.__ledgerDb ??= connect());
}

/** Unit tests only: forget the current database so the next call starts with a fresh one. */
export async function resetDbForTests() {
  if (process.env.NODE_ENV !== "test") throw new Error("resetDbForTests is test-only");
  store.__ledgerDb = undefined;
}

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url && /^postgres(ql)?:\/\//.test(url)) {
    const { Pool, neonConfig } = await import("@neondatabase/serverless");
    if (typeof WebSocket === "undefined") {
      neonConfig.webSocketConstructor = (await import("ws")).default;
    }
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    return drizzle(new Pool({ connectionString: url }), { schema }) as unknown as Db;
  }
  if (process.env.VERCEL) {
    throw new Error("DATABASE_URL is not configured for this deployment");
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dir = process.env.PGLITE_DIR ?? ".data/dev";
  const inMemory = dir.startsWith("memory");
  if (!inMemory) mkdirSync(dirname(dir), { recursive: true });
  const db = drizzle(inMemory ? new PGlite() : new PGlite(dir), { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  return db as unknown as Db;
}

export { schema };

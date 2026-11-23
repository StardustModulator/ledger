/**
 * Applies pending migrations to a real Postgres database (Neon).
 *   DATABASE_URL_UNPOOLED=postgres://… pnpm db:migrate
 * Local PGlite databases migrate themselves on startup; this script is for production,
 * where migrations are always a deliberate, manual step (take a Neon snapshot first).
 */
import { Pool, neonConfig } from "@neondatabase/serverless";
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";
import ws from "ws";

config({ path: ".env.local", quiet: true });

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!url || !/^postgres(ql)?:\/\//.test(url)) {
    console.error("Set DATABASE_URL_UNPOOLED to the direct (unpooled) Neon connection string.");
    process.exit(1);
  }
  neonConfig.webSocketConstructor = ws;
  const pool = new Pool({ connectionString: url });
  console.log(`Migrating database on host ${new URL(url).host} …`);
  await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
  await pool.end();
  console.log("Migrations are up to date.");
}

main().catch((e) => {
  console.error("Migration failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});

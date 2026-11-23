import { defineConfig } from "drizzle-kit";

// Only used to GENERATE migration SQL (`pnpm db:generate`), which needs no database.
// Applying migrations is done by scripts/migrate.ts.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});

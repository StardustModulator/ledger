/**
 * BREAK-GLASS: wipes every sign-in method and re-opens first-run setup with a new token.
 * Financial data is not touched. Use only when passkey, authenticator AND recovery codes are lost.
 *
 *   vercel env pull .env.production.local --environment=production
 *   DATABASE_URL="$(grep ^DATABASE_URL_UNPOOLED .env.production.local | cut -d= -f2- | tr -d '"')" \
 *     pnpm admin:reset-auth --yes
 *   rm .env.production.local
 */
import { createHash, randomInt } from "node:crypto";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import ws from "ws";
import * as schema from "../src/db/schema";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url || !/^postgres(ql)?:\/\//.test(url)) {
    console.error("Set DATABASE_URL to the Postgres connection string of the database to reset.");
    process.exit(1);
  }
  if (!process.argv.includes("--yes")) {
    console.error(
      `This removes all passkeys, the authenticator secret, recovery codes and sessions on ${new URL(url).host}.\nRe-run with --yes to confirm.`,
    );
    process.exit(1);
  }
  neonConfig.webSocketConstructor = ws;
  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool, { schema });

  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const token = Array.from({ length: 24 }, () => chars[randomInt(chars.length)]).join("");
  const tokenHash = createHash("sha256").update(token).digest("hex");

  await db.transaction(async (tx) => {
    await tx.delete(schema.passkey);
    await tx.delete(schema.totpSecret);
    await tx.delete(schema.recoveryCode);
    await tx.delete(schema.session);
    await tx.delete(schema.authAttempt);
    const users = await tx.select({ id: schema.user.id }).from(schema.user);
    if (users.length === 0) await tx.insert(schema.user).values({ setupTokenHash: tokenHash });
    else await tx.update(schema.user).set({ setupCompletedAt: null, setupTokenHash: tokenHash });
    await tx.insert(schema.auditLog).values({ actor: "admin-script", action: "auth.reset" });
  });
  await pool.end();

  console.log("Sign-in methods cleared. Open your unlock URL and enter this one-time setup token:");
  console.log(`\n    ${token}\n`);
  console.log("It is shown only here. Your profile settings and all financial data are unchanged.");
}

main().catch((e) => {
  console.error("Reset failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});

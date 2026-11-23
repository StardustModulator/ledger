/**
 * Verifies the security headers of a running instance.
 *   pnpm check:headers http://localhost:3000/<UNLOCK_PATH>
 * For production, pass the Vercel protection-bypass secret:
 *   VERCEL_BYPASS=… pnpm check:headers https://<secret-host>/<UNLOCK_PATH>
 */
import { checkSecurityHeaders } from "../src/lib/header-check";

async function main() {
  const url = process.argv[2];
  if (!url) {
    console.error("Usage: pnpm check:headers <unlock-url>");
    process.exit(1);
  }
  const headers: Record<string, string> = {};
  if (process.env.VERCEL_BYPASS) headers["x-vercel-protection-bypass"] = process.env.VERCEL_BYPASS;
  const res = await fetch(url, { headers, redirect: "manual" });
  const problems = checkSecurityHeaders(res.headers, { https: url.startsWith("https://") });
  console.log(`HTTP ${res.status}`);
  if (res.status !== 200)
    problems.push(`expected status 200 from the unlock page, got ${res.status}`);
  if (problems.length === 0) {
    console.log("✓ All security headers look right.");
    return;
  }
  for (const p of problems) console.error(`✗ ${p}`);
  process.exit(1);
}

void main();

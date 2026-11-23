/**
 * Prints a complete set of fresh random secrets in .env format.
 *   pnpm secrets                 → local development values (localhost)
 *   pnpm secrets > .env.local    → write them straight to the git-ignored file
 *   pnpm secrets --production <host>   → production values for that host (never commit or paste in chat)
 */
import { randomBytes, randomInt } from "node:crypto";
import { generateVAPIDKeys } from "web-push";

const b64 = (n = 32) => randomBytes(n).toString("base64");
const alnum = (n: number) => {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from({ length: n }, () => chars[randomInt(chars.length)]).join("");
};

const prodIndex = process.argv.indexOf("--production");
const host = prodIndex > -1 ? process.argv[prodIndex + 1] : undefined;
if (prodIndex > -1 && !host) {
  console.error("Usage: pnpm secrets --production <secret-host>.chakradharishiva.xyz");
  process.exit(1);
}
const rpId = host ? host.split(".").slice(-2).join(".") : "localhost";

const vapid = generateVAPIDKeys();

const lines = [
  host
    ? "# Production values — paste into Vercel as Sensitive, Production-only variables."
    : "# Local development values.",
  ...(host ? [] : ["DATABASE_URL="]),
  `APP_ENCRYPTION_KEY=${b64()}`,
  `SESSION_SECRET=${b64()}`,
  `SETUP_TOKEN=${alnum(24)}`,
  `ALLOWED_HOST=${host ?? "localhost:3000"}`,
  `UNLOCK_PATH=${alnum(20)}`,
  `WEBAUTHN_RP_ID=${rpId}`,
  `WEBAUTHN_ORIGIN=${host ? `https://${host}` : "http://localhost:3000"}`,
  `CRON_SECRET=${b64()}`,
  `VAPID_PUBLIC_KEY=${vapid.publicKey}`,
  `VAPID_PRIVATE_KEY=${vapid.privateKey}`,
];
console.log(lines.join("\n"));

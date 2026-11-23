// Deterministic, fake configuration for unit tests. None of these are real secrets.
const b64 = (byte: number) => Buffer.alloc(32, byte).toString("base64");
Object.assign(process.env, {
  NODE_ENV: "test",
  DATABASE_URL: "",
  PGLITE_DIR: "memory://",
  APP_ENCRYPTION_KEY: b64(1),
  SESSION_SECRET: b64(2),
  SETUP_TOKEN: "unit-test-setup-token",
  ALLOWED_HOST: "ledger.test",
  UNLOCK_PATH: "unlock-path-for-tests",
  WEBAUTHN_RP_ID: "ledger.test",
  WEBAUTHN_ORIGIN: "https://ledger.test",
  CRON_SECRET: "unit-test-cron-secret",
});

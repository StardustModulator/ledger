// Fake configuration for end-to-end tests. None of these are real secrets.
export const E2E_PORT = 3100;
/** Signed-in browser state saved by auth.spec.ts for the specs that run after it. */
export const E2E_STATE_FILE = ".data/e2e-state.json";
export const E2E_UNLOCK_PATH = "e2e-unlock-path-0000";
export const E2E_SETUP_TOKEN = "e2e-setup-token";
export const E2E_CRON_SECRET = "e2e-cron-secret-0000000000";

const b64 = (byte: number) => Buffer.alloc(32, byte).toString("base64");

export const E2E_ENV: Record<string, string> = {
  DATABASE_URL: "",
  PGLITE_DIR: ".data/e2e",
  APP_ENCRYPTION_KEY: b64(7),
  SESSION_SECRET: b64(8),
  SETUP_TOKEN: E2E_SETUP_TOKEN,
  ALLOWED_HOST: `localhost:${E2E_PORT}`,
  UNLOCK_PATH: E2E_UNLOCK_PATH,
  WEBAUTHN_RP_ID: "localhost",
  WEBAUTHN_ORIGIN: `http://localhost:${E2E_PORT}`,
  CRON_SECRET: E2E_CRON_SECRET,
  FX_SYNC: "off",
  LOCAL_BLOB_DIR: ".data/e2e-blobs",
};

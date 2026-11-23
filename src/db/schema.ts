import {
  bigint,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { ulid } from "ulid";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => ulid());
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (value) => new Uint8Array(value),
});

// ── Identity & auth ─────────────────────────────────────────────────────────

/** Exactly one row once first-run setup has completed. */
export const user = pgTable("user", {
  id: id(),
  displayName: text("display_name").notNull().default(""),
  baseCurrency: text("base_currency").notNull().default("USD"),
  locale: text("locale").notNull().default("en-US"),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  budgetMode: text("budget_mode", { enum: ["zero_based", "limits"] })
    .notNull()
    .default("zero_based"),
  idleTimeoutMinutes: integer("idle_timeout_minutes").notNull().default(30),
  /** Set once; setup is permanently locked afterwards. */
  setupCompletedAt: ts("setup_completed_at"),
  /** Break-glass: hash of a setup token issued by `pnpm admin:reset-auth`. */
  setupTokenHash: text("setup_token_hash"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const passkey = pgTable("passkey", {
  id: id(),
  credentialId: text("credential_id").notNull().unique(),
  publicKey: bytea("public_key").notNull(),
  counter: bigint("counter", { mode: "number" }).notNull().default(0),
  transports: text("transports").array().notNull().default([]),
  deviceName: text("device_name").notNull().default("Passkey"),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastUsedAt: ts("last_used_at"),
});

export const totpSecret = pgTable("totp_secret", {
  id: id(),
  secretEnc: text("secret_enc").notNull(),
  confirmedAt: ts("confirmed_at"),
  lastUsedStep: bigint("last_used_step", { mode: "number" }).notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const recoveryCode = pgTable("recovery_code", {
  id: id(),
  codeHash: text("code_hash").notNull(),
  usedAt: ts("used_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: id(),
    tokenHash: text("token_hash").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    ipHash: text("ip_hash").notNull().default(""),
    userAgent: text("user_agent").notNull().default(""),
    authMethod: text("auth_method", { enum: ["passkey", "totp", "recovery", "setup"] }).notNull(),
    reauthAt: ts("reauth_at").notNull().defaultNow(),
    revokedAt: ts("revoked_at"),
  },
  (t) => [uniqueIndex("session_token_hash_idx").on(t.tokenHash)],
);

export const authAttempt = pgTable(
  "auth_attempt",
  {
    id: id(),
    ipHash: text("ip_hash").notNull(),
    kind: text("kind").notNull(),
    success: boolean("success").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("auth_attempt_ip_idx").on(t.ipHash, t.createdAt),
    index("auth_attempt_created_idx").on(t.createdAt),
  ],
);

/** Append-only. `meta` must never contain amounts, notes or tokens. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    at: ts("at").notNull().defaultNow(),
    actor: text("actor").notNull().default("user"),
    action: text("action").notNull(),
    entity: text("entity"),
    entityId: text("entity_id"),
    meta: jsonb("meta").$type<Record<string, string | number | boolean | null>>(),
  },
  (t) => [index("audit_log_at_idx").on(t.at)],
);

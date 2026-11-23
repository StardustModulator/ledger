import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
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
/** Money: integer minor units (paise/cents) of the row's currency. */
const money = (name: string) => bigint(name, { mode: "bigint" });
/** Calendar date as `YYYY-MM-DD`. */
const day = (name: string) => date(name, { mode: "string" });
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
  /** Local time ("HH:MM") for the optional daily reminder; null = off. */
  reminderTime: text("reminder_time"),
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

// ── Accounts ────────────────────────────────────────────────────────────────

export const accountType = pgEnum("account_type", [
  "checking",
  "savings",
  "credit_card",
  "cash",
  "wallet",
  "forex_card",
  "investment",
  "loan",
  "asset",
  "liability",
]);

export const institution = pgTable("institution", {
  id: id(),
  name: text("name").notNull().unique(),
  country: char("country", { length: 2 }).notNull(),
  logo: text("logo"),
});

export const account = pgTable("account", {
  id: id(),
  /** Encrypted nickname. */
  nameEnc: text("name_enc").notNull(),
  type: accountType("type").notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  institutionId: text("institution_id").references(() => institution.id, { onDelete: "restrict" }),
  /** Encrypted last four digits — never a full account or card number. */
  last4Enc: text("last4_enc"),
  openingBalance: money("opening_balance")
    .notNull()
    .default(sql`0`),
  openingDate: day("opening_date").notNull(),
  creditLimit: money("credit_limit"),
  statementDay: integer("statement_day"),
  dueDay: integer("due_day"),
  interestRateBps: integer("interest_rate_bps"),
  /** On budget: its money can be budgeted. Off: tracked for net worth only. */
  onBudget: boolean("on_budget").notNull().default(true),
  isArchived: boolean("is_archived").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  color: text("color"),
  icon: text("icon"),
  /** Short lowercase words that select this account in quick-add text ("visa", "hdfc"). */
  aliases: text("aliases").array().notNull().default([]),
  createdAt: ts("created_at").notNull().defaultNow(),
});

// ── Categories, payees, tags ────────────────────────────────────────────────

export const categoryGroup = pgTable("category_group", {
  id: id(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isIncome: boolean("is_income").notNull().default(false),
});

export const category = pgTable(
  "category",
  {
    id: id(),
    groupId: text("group_id")
      .notNull()
      .references(() => categoryGroup.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    icon: text("icon"),
    color: text("color"),
    sortOrder: integer("sort_order").notNull().default(0),
    isArchived: boolean("is_archived").notNull().default(false),
    /** Unused or overspent budget carries into the next month. */
    rollover: boolean("rollover").notNull().default(true),
    /** Counted as neither spending nor income (e.g. recoverable TCS). */
    isTransferLike: boolean("is_transfer_like").notNull().default(false),
    /** For tax reports: `us_wages`, `in_interest`, `family_support`, `scholarship`, … */
    taxTag: text("tax_tag"),
  },
  (t) => [index("category_group_idx").on(t.groupId)],
);

export const payee = pgTable(
  "payee",
  {
    id: id(),
    name: text("name").notNull(),
    defaultCategoryId: text("default_category_id").references(() => category.id, {
      onDelete: "set null",
    }),
    lastUsedAt: ts("last_used_at"),
    useCount: integer("use_count").notNull().default(0),
    /** How often a transaction of this payee was re-categorised by hand (drives rule suggestions). */
    recategorizedCount: integer("recategorized_count").notNull().default(0),
  },
  (t) => [uniqueIndex("payee_name_lower_idx").on(sql`lower(${t.name})`)],
);

export const tag = pgTable("tag", { id: id(), name: text("name").notNull() }, (t) => [
  uniqueIndex("tag_name_lower_idx").on(sql`lower(${t.name})`),
]);

// ── Transactions ────────────────────────────────────────────────────────────

export const txStatus = pgEnum("tx_status", ["pending", "cleared", "reconciled"]);

export const transaction = pgTable(
  "transaction",
  {
    id: id(),
    accountId: text("account_id")
      .notNull()
      .references(() => account.id, { onDelete: "restrict" }),
    date: day("date").notNull(),
    /** Signed, in the account's currency: negative = money out, positive = money in. */
    amount: money("amount").notNull(),
    payeeId: text("payee_id").references(() => payee.id, { onDelete: "restrict" }),
    notesEnc: text("notes_enc"),
    status: txStatus("status").notNull().default("cleared"),
    isTransfer: boolean("is_transfer").notNull().default(false),
    /** Both sides of a transfer share this id. */
    transferGroupId: text("transfer_group_id"),
    /** Original foreign amount (e.g. a USD swipe on an INR card), unsigned minor units. */
    origAmount: money("orig_amount"),
    origCurrency: char("orig_currency", { length: 3 }),
    /**
     * Manual exchange rate for this transaction: units of `fx_quote` per 1 unit of the account
     * currency. Used instead of the daily rate whenever amounts are shown in `fx_quote`.
     */
    fxRate: numeric("fx_rate", { precision: 20, scale: 10 }),
    fxQuote: char("fx_quote", { length: 3 }),
    importBatchId: text("import_batch_id"),
    importHash: text("import_hash"),
    recurringId: text("recurring_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    deletedAt: ts("deleted_at"),
  },
  (t) => [
    index("transaction_account_date_idx").on(t.accountId, t.date),
    index("transaction_date_idx").on(t.date),
    index("transaction_payee_idx").on(t.payeeId),
    index("transaction_import_hash_idx").on(t.importHash),
    index("transaction_transfer_group_idx").on(t.transferGroupId),
  ],
);

/**
 * Every non-transfer transaction has one or more splits whose amounts add up to the
 * transaction amount (enforced in `server/data/transactions.ts` inside a DB transaction).
 * A single-category transaction is simply one split; `category_id` NULL = uncategorised.
 */
export const transactionSplit = pgTable(
  "transaction_split",
  {
    id: id(),
    transactionId: text("transaction_id")
      .notNull()
      .references(() => transaction.id, { onDelete: "cascade" }),
    categoryId: text("category_id").references(() => category.id, { onDelete: "restrict" }),
    amount: money("amount").notNull(),
    memo: text("memo"),
  },
  (t) => [
    index("split_transaction_idx").on(t.transactionId),
    index("split_category_idx").on(t.categoryId),
  ],
);

export const transactionTag = pgTable(
  "transaction_tag",
  {
    transactionId: text("transaction_id")
      .notNull()
      .references(() => transaction.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => tag.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.transactionId, t.tagId] })],
);

/** Snapshot of rows before an edit, so the "Undo" toast can put them back. Pruned after a day. */
export const undoSnapshot = pgTable("undo_snapshot", {
  id: id(),
  createdAt: ts("created_at").notNull().defaultNow(),
  kind: text("kind").notNull(),
  payload: jsonb("payload").notNull(),
  usedAt: ts("used_at"),
});

export const savedFilter = pgTable("saved_filter", {
  id: id(),
  name: text("name").notNull(),
  query: text("query").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const reconciliation = pgTable("reconciliation", {
  id: id(),
  accountId: text("account_id")
    .notNull()
    .references(() => account.id, { onDelete: "restrict" }),
  statementDate: day("statement_date").notNull(),
  statementBalance: money("statement_balance").notNull(),
  clearedBalance: money("cleared_balance").notNull(),
  completedAt: ts("completed_at"),
});

/** Heartbeat and result of scheduled / lazy jobs (shown in Settings). */
export const jobRun = pgTable(
  "job_run",
  {
    id: id(),
    job: text("job").notNull(),
    startedAt: ts("started_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
    ok: boolean("ok"),
    detail: jsonb("detail").$type<Record<string, string | number | boolean | null>>(),
  },
  (t) => [index("job_run_job_idx").on(t.job, t.startedAt)],
);

// ── Exchange rates, check-ins, push ─────────────────────────────────────────

/** Daily reference rates: units of `quote` per 1 `base`. Frankfurter (ECB) or entered by hand. */
export const fxRate = pgTable(
  "fx_rate",
  {
    date: day("date").notNull(),
    base: char("base", { length: 3 }).notNull(),
    quote: char("quote", { length: 3 }).notNull(),
    rate: numeric("rate", { precision: 20, scale: 10 }).notNull(),
    source: text("source", { enum: ["frankfurter", "manual"] })
      .notNull()
      .default("frankfurter"),
  },
  (t) => [primaryKey({ columns: [t.date, t.base, t.quote] })],
);

/** One row per day the daily check-in was completed. */
export const checkin = pgTable("checkin", {
  date: day("date").primaryKey(),
  completedAt: ts("completed_at").notNull().defaultNow(),
  streak: integer("streak").notNull(),
});

export const pushSubscription = pgTable("push_subscription", {
  id: id(),
  endpoint: text("endpoint").notNull().unique(),
  keys: jsonb("keys").$type<{ p256dh: string; auth: string }>().notNull(),
  deviceName: text("device_name").notNull().default(""),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastSentOn: day("last_sent_on"),
});

// ── Budgets, recurring, rules, goals ────────────────────────────────────────

export const budgetMonth = pgTable(
  "budget_month",
  {
    id: id(),
    /** First day of the month. */
    month: day("month").notNull(),
    categoryId: text("category_id")
      .notNull()
      .references(() => category.id, { onDelete: "restrict" }),
    /** Amount assigned (zero-based) or the spending limit, in `currency`. */
    assigned: money("assigned").notNull(),
    currency: char("currency", { length: 3 }).notNull(),
  },
  (t) => [uniqueIndex("budget_month_unique_idx").on(t.month, t.categoryId)],
);

export const recurring = pgTable("recurring", {
  id: id(),
  name: text("name").notNull(),
  accountId: text("account_id")
    .notNull()
    .references(() => account.id, { onDelete: "restrict" }),
  payeeId: text("payee_id").references(() => payee.id, { onDelete: "set null" }),
  categoryId: text("category_id").references(() => category.id, { onDelete: "set null" }),
  /** Signed, in the account currency: negative = bill, positive = income. */
  amount: money("amount").notNull(),
  isEstimate: boolean("is_estimate").notNull().default(false),
  /** RFC 5545 subset, e.g. `FREQ=MONTHLY;BYMONTHDAY=1`. */
  scheduleRrule: text("schedule_rrule").notNull(),
  nextDate: day("next_date").notNull(),
  remindDaysBefore: integer("remind_days_before").notNull().default(3),
  active: boolean("active").notNull().default(true),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export type RuleCondition = {
  field: "payee" | "notes" | "amount" | "account";
  op: "contains" | "equals" | "starts_with" | "gt" | "lt";
  value: string;
};
export type RuleActions = { categoryId?: string; payee?: string; tag?: string };

export const rule = pgTable("rule", {
  id: id(),
  /** Lower runs first. */
  priority: integer("priority").notNull().default(100),
  match: jsonb("match").$type<RuleCondition[]>().notNull(),
  actions: jsonb("actions").$type<RuleActions>().notNull(),
  enabled: boolean("enabled").notNull().default(true),
  hitCount: integer("hit_count").notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const goal = pgTable("goal", {
  id: id(),
  name: text("name").notNull(),
  targetAmount: money("target_amount").notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  targetDate: day("target_date"),
  /** Progress follows this account's balance… */
  linkedAccountId: text("linked_account_id").references(() => account.id, { onDelete: "set null" }),
  /** …or this category's available budget… */
  categoryId: text("category_id").references(() => category.id, { onDelete: "set null" }),
  /** …or is tracked by hand. */
  savedAmount: money("saved_amount")
    .notNull()
    .default(sql`0`),
  createdAt: ts("created_at").notNull().defaultNow(),
  achievedAt: ts("achieved_at"),
});

// ── Imports and attachments ─────────────────────────────────────────────────

export const importBatch = pgTable("import_batch", {
  id: id(),
  accountId: text("account_id")
    .notNull()
    .references(() => account.id, { onDelete: "restrict" }),
  source: text("source", { enum: ["csv", "pdf", "ofx"] }).notNull(),
  profileId: text("profile_id"),
  fileSha256: text("file_sha256").notNull(),
  rowCount: integer("row_count").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  undoneAt: ts("undone_at"),
});

/** A saved column mapping for a bank whose layout isn't built in. */
export const importProfile = pgTable("import_profile", {
  id: id(),
  bankName: text("bank_name").notNull(),
  mapping: jsonb("mapping").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/** A receipt or document. The file itself is encrypted before it leaves the server. */
export const attachment = pgTable(
  "attachment",
  {
    id: id(),
    transactionId: text("transaction_id").references(() => transaction.id, {
      onDelete: "set null",
    }),
    documentKind: text("document_kind").notNull().default("receipt"),
    /** Random path in the private store; never derived from the original file name. */
    blobPathname: text("blob_pathname").notNull(),
    thumbPathname: text("thumb_pathname"),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    sha256: text("sha256").notNull(),
    encKeyVersion: integer("enc_key_version").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("attachment_transaction_idx").on(t.transactionId)],
);

// ── F-1 Hub ─────────────────────────────────────────────────────────────────
// Informational helpers only. Limits and rates live in `rules_config`, never in code paths.

/** A configurable limit or rate with the date it was last checked against its source. */
export const rulesConfig = pgTable("rules_config", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  sourceNote: text("source_note").notNull().default(""),
  lastVerified: day("last_verified").notNull(),
});

/** Money sent from India to the US. Both sides are stored exactly as the banks reported them. */
export const remittance = pgTable(
  "remittance",
  {
    id: id(),
    date: day("date").notNull(),
    /** TCS and the LRS limit go by the remitter's PAN, so the remitter is recorded per transfer. */
    remitterName: text("remitter_name").notNull(),
    /** Encrypted last four characters of the PAN — never the full PAN. */
    remitterPanLast4Enc: text("remitter_pan_last4_enc"),
    purpose: text("purpose", { enum: ["education", "maintenance", "medical", "other"] }).notNull(),
    sourceOfFunds: text("source_of_funds", { enum: ["loan", "self"] }).notNull(),
    /** Paise converted (excluding fees, GST and TCS, which have their own columns). */
    inrAmount: money("inr_amount").notNull(),
    /** Cents that arrived. */
    usdAmount: money("usd_amount").notNull(),
    provider: text("provider").notNull().default(""),
    feesInr: money("fees_inr")
      .notNull()
      .default(sql`0`),
    gstInr: money("gst_inr")
      .notNull()
      .default(sql`0`),
    tcsInr: money("tcs_inr")
      .notNull()
      .default(sql`0`),
    /** INR per 1 USD on the date (mid-market); null when unknown. */
    midMarketRate: numeric("mid_market_rate", { precision: 20, scale: 10 }),
    /** USD received per 1 INR debited. */
    effectiveRate: numeric("effective_rate", { precision: 20, scale: 10 }).notNull(),
    fromAccountId: text("from_account_id").references(() => account.id, { onDelete: "set null" }),
    toAccountId: text("to_account_id").references(() => account.id, { onDelete: "set null" }),
    transferGroupId: text("transfer_group_id"),
    /** Indian financial year label, e.g. "2026-27". */
    indianFy: text("indian_fy").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("remittance_fy_idx").on(t.indianFy), index("remittance_date_idx").on(t.date)],
);

export const tuitionBill = pgTable(
  "tuition_bill",
  {
    id: id(),
    term: text("term").notNull(),
    item: text("item").notNull(),
    amount: money("amount").notNull(),
    dueDate: day("due_date"),
    paidAmount: money("paid_amount")
      .notNull()
      .default(sql`0`),
    paidDate: day("paid_date"),
    method: text("method", { enum: ["wire", "flywire", "card", "other"] }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("tuition_bill_due_idx").on(t.dueDate)],
);

/** One funding source listed on an I-20. Rows that share an issue date belong to the same I-20. */
export const i20Funding = pgTable("i20_funding", {
  id: id(),
  i20IssueDate: day("i20_issue_date").notNull(),
  /** The I-20's estimated total expenses (same on every row of one I-20). */
  estTotal: money("est_total").notNull(),
  sourceKind: text("source_kind", {
    enum: ["personal", "family", "loan", "scholarship"],
  }).notNull(),
  sourceAmount: money("source_amount").notNull(),
  /** Date on the supporting document (bank letter, loan sanction, award letter). */
  documentDate: day("document_date"),
  note: text("note").notNull().default(""),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const workShift = pgTable(
  "work_shift",
  {
    id: id(),
    date: day("date").notNull(),
    employer: text("employer").notNull(),
    hours: numeric("hours", { precision: 4, scale: 2 }).notNull(),
    isOnCampus: boolean("is_on_campus").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("work_shift_date_idx").on(t.date)],
);

/** The academic calendar: when school is in session and when it is on an official break. */
export const academicTerm = pgTable("academic_term", {
  id: id(),
  name: text("name").notNull(),
  start: day("start").notNull(),
  end: day("end").notNull(),
  kind: text("kind", { enum: ["in_session", "break"] }).notNull(),
});

export const workAuthorization = pgTable("work_authorization", {
  id: id(),
  type: text("type", { enum: ["on_campus", "CPT", "OPT", "STEM_OPT"] }).notNull(),
  employer: text("employer").notNull().default(""),
  start: day("start").notNull(),
  end: day("end"),
  notes: text("notes").notNull().default(""),
});

/** One paystub; every amount is US cents. */
export const paystub = pgTable(
  "paystub",
  {
    id: id(),
    payDate: day("pay_date").notNull(),
    employer: text("employer").notNull(),
    gross: money("gross").notNull(),
    federalWh: money("federal_wh")
      .notNull()
      .default(sql`0`),
    stateWh: money("state_wh")
      .notNull()
      .default(sql`0`),
    localWh: money("local_wh")
      .notNull()
      .default(sql`0`),
    ficaSs: money("fica_ss")
      .notNull()
      .default(sql`0`),
    ficaMedicare: money("fica_medicare")
      .notNull()
      .default(sql`0`),
    net: money("net").notNull(),
  },
  (t) => [index("paystub_pay_date_idx").on(t.payDate)],
);

/** One stay in the US: the day of arrival and the day of departure (null = still there). */
export const travelDay = pgTable("travel_day", {
  id: id(),
  dateIn: day("date_in").notNull(),
  dateOut: day("date_out"),
});

export const immigrationDoc = pgTable("immigration_doc", {
  id: id(),
  kind: text("kind", {
    enum: ["passport", "visa", "i20", "travel_signature", "ead", "ssn_card", "other"],
  }).notNull(),
  /** Encrypted last four characters of the document number — never the full number. */
  numberLast4Enc: text("number_last4_enc"),
  issueDate: day("issue_date"),
  expiryDate: day("expiry_date"),
  remindDaysBefore: integer("remind_days_before").notNull().default(90),
});

export const creditScore = pgTable(
  "credit_score",
  {
    id: id(),
    date: day("date").notNull(),
    score: integer("score").notNull(),
    source: text("source").notNull().default(""),
  },
  (t) => [index("credit_score_date_idx").on(t.date)],
);

/** Single row (`id = 'me'`): the programme dates the timeline helpers are computed from. */
export const f1Profile = pgTable("f1_profile", {
  id: text("id").primaryKey(),
  programStart: day("program_start"),
  programEnd: day("program_end"),
  firstUsEntry: day("first_us_entry"),
});

/** Ticked items of the tax-season checklist, one row per calendar year. */
export const taxChecklist = pgTable("tax_checklist", {
  year: integer("year").primaryKey(),
  checked: jsonb("checked").$type<string[]>().notNull(),
});

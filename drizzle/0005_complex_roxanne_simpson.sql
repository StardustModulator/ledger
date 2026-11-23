CREATE TABLE "academic_term" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"start" date NOT NULL,
	"end" date NOT NULL,
	"kind" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "credit_score" (
	"id" text PRIMARY KEY NOT NULL,
	"date" date NOT NULL,
	"score" integer NOT NULL,
	"source" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "f1_profile" (
	"id" text PRIMARY KEY NOT NULL,
	"program_start" date,
	"program_end" date,
	"first_us_entry" date
);
--> statement-breakpoint
CREATE TABLE "i20_funding" (
	"id" text PRIMARY KEY NOT NULL,
	"i20_issue_date" date NOT NULL,
	"est_total" bigint NOT NULL,
	"source_kind" text NOT NULL,
	"source_amount" bigint NOT NULL,
	"document_date" date,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "immigration_doc" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"number_last4_enc" text,
	"issue_date" date,
	"expiry_date" date,
	"remind_days_before" integer DEFAULT 90 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "paystub" (
	"id" text PRIMARY KEY NOT NULL,
	"pay_date" date NOT NULL,
	"employer" text NOT NULL,
	"gross" bigint NOT NULL,
	"federal_wh" bigint DEFAULT 0 NOT NULL,
	"state_wh" bigint DEFAULT 0 NOT NULL,
	"local_wh" bigint DEFAULT 0 NOT NULL,
	"fica_ss" bigint DEFAULT 0 NOT NULL,
	"fica_medicare" bigint DEFAULT 0 NOT NULL,
	"net" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "remittance" (
	"id" text PRIMARY KEY NOT NULL,
	"date" date NOT NULL,
	"remitter_name" text NOT NULL,
	"remitter_pan_last4_enc" text,
	"purpose" text NOT NULL,
	"source_of_funds" text NOT NULL,
	"inr_amount" bigint NOT NULL,
	"usd_amount" bigint NOT NULL,
	"provider" text DEFAULT '' NOT NULL,
	"fees_inr" bigint DEFAULT 0 NOT NULL,
	"gst_inr" bigint DEFAULT 0 NOT NULL,
	"tcs_inr" bigint DEFAULT 0 NOT NULL,
	"mid_market_rate" numeric(20, 10),
	"effective_rate" numeric(20, 10) NOT NULL,
	"from_account_id" text,
	"to_account_id" text,
	"transfer_group_id" text,
	"indian_fy" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rules_config" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"source_note" text DEFAULT '' NOT NULL,
	"last_verified" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tax_checklist" (
	"year" integer PRIMARY KEY NOT NULL,
	"checked" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "travel_day" (
	"id" text PRIMARY KEY NOT NULL,
	"date_in" date NOT NULL,
	"date_out" date
);
--> statement-breakpoint
CREATE TABLE "tuition_bill" (
	"id" text PRIMARY KEY NOT NULL,
	"term" text NOT NULL,
	"item" text NOT NULL,
	"amount" bigint NOT NULL,
	"due_date" date,
	"paid_amount" bigint DEFAULT 0 NOT NULL,
	"paid_date" date,
	"method" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_authorization" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"employer" text DEFAULT '' NOT NULL,
	"start" date NOT NULL,
	"end" date,
	"notes" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_shift" (
	"id" text PRIMARY KEY NOT NULL,
	"date" date NOT NULL,
	"employer" text NOT NULL,
	"hours" numeric(4, 2) NOT NULL,
	"is_on_campus" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "remittance" ADD CONSTRAINT "remittance_from_account_id_account_id_fk" FOREIGN KEY ("from_account_id") REFERENCES "public"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remittance" ADD CONSTRAINT "remittance_to_account_id_account_id_fk" FOREIGN KEY ("to_account_id") REFERENCES "public"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "credit_score_date_idx" ON "credit_score" USING btree ("date");--> statement-breakpoint
CREATE INDEX "paystub_pay_date_idx" ON "paystub" USING btree ("pay_date");--> statement-breakpoint
CREATE INDEX "remittance_fy_idx" ON "remittance" USING btree ("indian_fy");--> statement-breakpoint
CREATE INDEX "remittance_date_idx" ON "remittance" USING btree ("date");--> statement-breakpoint
CREATE INDEX "tuition_bill_due_idx" ON "tuition_bill" USING btree ("due_date");--> statement-breakpoint
CREATE INDEX "work_shift_date_idx" ON "work_shift" USING btree ("date");
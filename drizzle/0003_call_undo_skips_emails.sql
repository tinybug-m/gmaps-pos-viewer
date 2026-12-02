CREATE TYPE "public"."call_void_kind" AS ENUM('void', 'undo', 'correction');--> statement-breakpoint
CREATE TYPE "public"."email_status" AS ENUM('sending', 'sent', 'failed');--> statement-breakpoint
CREATE TYPE "public"."skip_reason" AS ENUM('closed_now', 'no_phone', 'already_contacted', 'duplicate', 'not_a_fit', 'other');--> statement-breakpoint
CREATE TABLE "lead_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid NOT NULL,
	"sent_by" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"template_id" text NOT NULL,
	"from_address" text NOT NULL,
	"to_address" text NOT NULL,
	"subject" text NOT NULL,
	"body_text" text NOT NULL,
	"body_html" text NOT NULL,
	"status" "email_status" DEFAULT 'sending' NOT NULL,
	"provider_message_id" text,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "lead_emails_request_id_unique" UNIQUE("request_id"),
	CONSTRAINT "lead_emails_subject_length" CHECK (char_length("lead_emails"."subject") between 1 and 300),
	CONSTRAINT "lead_emails_text_length" CHECK (char_length("lead_emails"."body_text") <= 50000),
	CONSTRAINT "lead_emails_html_length" CHECK (char_length("lead_emails"."body_html") <= 200000),
	CONSTRAINT "lead_emails_settled" CHECK (("lead_emails"."status" = 'sending') = ("lead_emails"."completed_at" is null)),
	CONSTRAINT "lead_emails_failed_code" CHECK ("lead_emails"."status" <> 'failed' or "lead_emails"."error_code" is not null)
);
--> statement-breakpoint
CREATE TABLE "lead_skips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"reason" "skip_reason" NOT NULL,
	"note" text,
	"skipped_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version_after" integer NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	CONSTRAINT "lead_skips_note_length" CHECK ("lead_skips"."note" is null or char_length("lead_skips"."note") <= 500),
	CONSTRAINT "lead_skips_other_needs_note" CHECK ("lead_skips"."reason" <> 'other' or "lead_skips"."note" is not null),
	CONSTRAINT "lead_skips_void_complete" CHECK (("lead_skips"."voided_at" is null and "lead_skips"."voided_by" is null and "lead_skips"."void_reason" is null) or ("lead_skips"."voided_at" is not null and "lead_skips"."voided_by" is not null and "lead_skips"."void_reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "call_logs" ADD COLUMN "version_after" integer;--> statement-breakpoint
ALTER TABLE "call_logs" ADD COLUMN "review_before" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "call_logs" ADD COLUMN "corrects_call_id" uuid;--> statement-breakpoint
ALTER TABLE "call_logs" ADD COLUMN "void_kind" "call_void_kind";--> statement-breakpoint
ALTER TABLE "follow_ups" ADD COLUMN "created_by_call_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "last_skipped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "lead_emails" ADD CONSTRAINT "lead_emails_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_emails" ADD CONSTRAINT "lead_emails_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_skips" ADD CONSTRAINT "lead_skips_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_skips" ADD CONSTRAINT "lead_skips_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_skips" ADD CONSTRAINT "lead_skips_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lead_emails_lead_idx" ON "lead_emails" USING btree ("lead_id","created_at");--> statement-breakpoint
CREATE INDEX "lead_emails_sender_idx" ON "lead_emails" USING btree ("sent_by","created_at");--> statement-breakpoint
CREATE INDEX "lead_skips_lead_idx" ON "lead_skips" USING btree ("lead_id","skipped_at");--> statement-breakpoint
CREATE INDEX "lead_skips_user_idx" ON "lead_skips" USING btree ("user_id","skipped_at");--> statement-breakpoint
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_corrects_call_id_call_logs_id_fk" FOREIGN KEY ("corrects_call_id") REFERENCES "public"."call_logs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_created_by_call_id_call_logs_id_fk" FOREIGN KEY ("created_by_call_id") REFERENCES "public"."call_logs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "call_logs_corrects_idx" ON "call_logs" USING btree ("corrects_call_id") WHERE "call_logs"."corrects_call_id" is not null;--> statement-breakpoint
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_void_kind_only_voided" CHECK ("call_logs"."void_kind" is null or "call_logs"."voided_at" is not null);
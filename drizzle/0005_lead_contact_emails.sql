CREATE TABLE "lead_contact_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid NOT NULL,
	"address" text NOT NULL,
	"added_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lead_contact_emails_lowercase" CHECK ("lead_contact_emails"."address" = lower("lead_contact_emails"."address")),
	CONSTRAINT "lead_contact_emails_length" CHECK (char_length("lead_contact_emails"."address") between 3 and 254)
);
--> statement-breakpoint
ALTER TABLE "lead_contact_emails" ADD CONSTRAINT "lead_contact_emails_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_contact_emails" ADD CONSTRAINT "lead_contact_emails_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lead_contact_emails_lead_address_unique" ON "lead_contact_emails" USING btree ("lead_id","address");
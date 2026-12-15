CREATE TYPE "public"."abuse_report_status" AS ENUM('open', 'resolved');--> statement-breakpoint
ALTER TYPE "public"."mail_kind" ADD VALUE 'abuse_report';--> statement-breakpoint
CREATE TABLE "abuse_reports" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"link_id" uuid,
	"code" text NOT NULL,
	"category" "link_block_reason" NOT NULL,
	"description" text,
	"status" "abuse_report_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	CONSTRAINT "abuse_reports_description_length" CHECK (char_length("abuse_reports"."description") <= 1000),
	CONSTRAINT "abuse_reports_resolved_at_when_resolved" CHECK (("abuse_reports"."status" = 'resolved') = ("abuse_reports"."resolved_at" IS NOT NULL)),
	CONSTRAINT "abuse_reports_resolved_by_only_when_resolved" CHECK ("abuse_reports"."status" = 'resolved' OR "abuse_reports"."resolved_by" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "mail_outbox" DROP CONSTRAINT "mail_outbox_no_account_only_for_account_deleted";--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD COLUMN "abuse_report_id" uuid;--> statement-breakpoint
ALTER TABLE "abuse_reports" ADD CONSTRAINT "abuse_reports_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "abuse_reports" ADD CONSTRAINT "abuse_reports_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "abuse_reports_status_created_at_idx" ON "abuse_reports" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "abuse_reports_link_id_idx" ON "abuse_reports" USING btree ("link_id");--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD CONSTRAINT "mail_outbox_abuse_report_id_abuse_reports_id_fk" FOREIGN KEY ("abuse_report_id") REFERENCES "public"."abuse_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mail_outbox_abuse_report_id_idx" ON "mail_outbox" USING btree ("abuse_report_id");--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD CONSTRAINT "mail_outbox_no_account_only_for_accountless_mails" CHECK (("mail_outbox"."kind"::text IN ('account_deleted', 'abuse_report')) = ("mail_outbox"."user_id" IS NULL));--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD CONSTRAINT "mail_outbox_abuse_report_only_for_abuse_report_mails" CHECK (("mail_outbox"."kind"::text = 'abuse_report') = ("mail_outbox"."abuse_report_id" IS NOT NULL));
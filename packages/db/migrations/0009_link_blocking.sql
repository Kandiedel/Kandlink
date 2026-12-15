CREATE TYPE "public"."link_block_reason" AS ENUM('phishing', 'malware', 'spam', 'illegal', 'other');--> statement-breakpoint
CREATE TYPE "public"."link_moderation_action" AS ENUM('block', 'unblock');--> statement-breakpoint
ALTER TYPE "public"."mail_kind" ADD VALUE 'link_blocked';--> statement-breakpoint
ALTER TYPE "public"."mail_kind" ADD VALUE 'link_unblocked';--> statement-breakpoint
CREATE TABLE "link_moderation_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"link_id" uuid,
	"code" text NOT NULL,
	"admin_id" uuid,
	"action" "link_moderation_action" NOT NULL,
	"reason" "link_block_reason",
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "link_moderation_events_reason_only_for_block" CHECK (("link_moderation_events"."action" = 'block') = ("link_moderation_events"."reason" IS NOT NULL)),
	CONSTRAINT "link_moderation_events_note_length" CHECK (char_length("link_moderation_events"."note") <= 1000)
);
--> statement-breakpoint
ALTER TABLE "links" ADD COLUMN "blocked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "links" ADD COLUMN "block_reason" "link_block_reason";--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD COLUMN "link_id" uuid;--> statement-breakpoint
ALTER TABLE "link_moderation_events" ADD CONSTRAINT "link_moderation_events_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_moderation_events" ADD CONSTRAINT "link_moderation_events_admin_id_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "link_moderation_events_link_id_created_at_idx" ON "link_moderation_events" USING btree ("link_id","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD CONSTRAINT "mail_outbox_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mail_outbox_link_id_idx" ON "mail_outbox" USING btree ("link_id");--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_block_reason_with_blocked_at" CHECK (("links"."blocked_at" IS NULL) = ("links"."block_reason" IS NULL));--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD CONSTRAINT "mail_outbox_link_only_for_link_mails" CHECK (("mail_outbox"."kind"::text IN ('link_blocked', 'link_unblocked')) = ("mail_outbox"."link_id" IS NOT NULL));
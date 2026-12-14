CREATE TYPE "public"."email_change_stage" AS ENUM('confirm_old', 'confirm_new');--> statement-breakpoint
ALTER TYPE "public"."mail_kind" ADD VALUE 'email_change_old';--> statement-breakpoint
ALTER TYPE "public"."mail_kind" ADD VALUE 'email_change_new';--> statement-breakpoint
ALTER TYPE "public"."mail_kind" ADD VALUE 'email_change_taken';--> statement-breakpoint
ALTER TYPE "public"."mail_kind" ADD VALUE 'email_changed';--> statement-breakpoint
CREATE TABLE "pending_email_changes" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"new_email" "citext" NOT NULL,
	"stage" "email_change_stage" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "pending_email_changes_new_email_format" CHECK (char_length("pending_email_changes"."new_email") <= 254 AND "pending_email_changes"."new_email" LIKE '%_@_%')
);
--> statement-breakpoint
ALTER TABLE "user_tokens" DROP CONSTRAINT "user_tokens_new_email_only_for_email_change";--> statement-breakpoint
ALTER TABLE "user_tokens" ALTER COLUMN "purpose" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."user_token_purpose";--> statement-breakpoint
CREATE TYPE "public"."user_token_purpose" AS ENUM('email_verification', 'password_reset', 'email_change_old', 'email_change_new');--> statement-breakpoint
ALTER TABLE "user_tokens" ALTER COLUMN "purpose" SET DATA TYPE "public"."user_token_purpose" USING "purpose"::"public"."user_token_purpose";--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD COLUMN "recipient" "citext";--> statement-breakpoint
ALTER TABLE "pending_email_changes" ADD CONSTRAINT "pending_email_changes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pending_email_changes_expires_at_idx" ON "pending_email_changes" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD CONSTRAINT "mail_outbox_recipient_only_for_email_changed" CHECK (("mail_outbox"."kind"::text = 'email_changed') = ("mail_outbox"."recipient" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_new_email_only_for_email_change" CHECK (("user_tokens"."purpose" IN ('email_change_old', 'email_change_new')) = ("user_tokens"."new_email" IS NOT NULL));
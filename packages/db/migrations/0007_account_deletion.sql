ALTER TYPE "public"."mail_kind" ADD VALUE 'account_deleted';--> statement-breakpoint
ALTER TABLE "mail_outbox" DROP CONSTRAINT "mail_outbox_recipient_only_for_email_changed";--> statement-breakpoint
ALTER TABLE "mail_outbox" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD CONSTRAINT "mail_outbox_recipient_only_without_account_address" CHECK (("mail_outbox"."kind"::text IN ('email_changed', 'account_deleted')) = ("mail_outbox"."recipient" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD CONSTRAINT "mail_outbox_no_account_only_for_account_deleted" CHECK (("mail_outbox"."kind"::text = 'account_deleted') = ("mail_outbox"."user_id" IS NULL));
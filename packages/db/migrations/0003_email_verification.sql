ALTER TYPE "public"."mail_kind" ADD VALUE 'email_verification';--> statement-breakpoint
ALTER TABLE "user_tokens" ADD COLUMN "mail_id" uuid;
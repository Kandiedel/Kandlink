CREATE TYPE "public"."api_key_scope" AS ENUM('read', 'write');--> statement-breakpoint
CREATE TYPE "public"."device_type" AS ENUM('desktop', 'mobile', 'tablet', 'other');--> statement-breakpoint
CREATE TYPE "public"."link_status" AS ENUM('active', 'disabled');--> statement-breakpoint
CREATE TYPE "public"."stat_dimension" AS ENUM('referrer', 'country', 'device_type', 'browser', 'os');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('user', 'admin');--> statement-breakpoint
CREATE TYPE "public"."user_token_purpose" AS ENUM('email_verification', 'password_reset', 'email_change');--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"key_hash" "bytea" NOT NULL,
	"scopes" "api_key_scope"[] NOT NULL,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "api_keys_prefix_unique" UNIQUE("prefix"),
	CONSTRAINT "api_keys_key_hash_unique" UNIQUE("key_hash"),
	CONSTRAINT "api_keys_key_hash_sha256" CHECK (octet_length(key_hash) = 32),
	CONSTRAINT "api_keys_name_length" CHECK (char_length("api_keys"."name") BETWEEN 1 AND 100),
	CONSTRAINT "api_keys_scopes_not_empty" CHECK (cardinality("api_keys"."scopes") > 0)
);
--> statement-breakpoint
CREATE TABLE "clicks" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "clicks_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"link_id" uuid NOT NULL,
	"clicked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"referrer_host" text,
	"country" char(2),
	"device_type" "device_type" NOT NULL,
	"browser" text,
	"os" text,
	"visitor_hash" "bytea" NOT NULL,
	CONSTRAINT "clicks_visitor_hash_sha256" CHECK (octet_length(visitor_hash) = 32),
	CONSTRAINT "clicks_referrer_host_length" CHECK (char_length("clicks"."referrer_host") <= 253),
	CONSTRAINT "clicks_country_format" CHECK ("clicks"."country" ~ '^[A-Z]{2}$'),
	CONSTRAINT "clicks_browser_length" CHECK (char_length("clicks"."browser") <= 50),
	CONSTRAINT "clicks_os_length" CHECK (char_length("clicks"."os") <= 50)
);
--> statement-breakpoint
CREATE TABLE "link_daily_breakdowns" (
	"link_id" uuid NOT NULL,
	"day" date NOT NULL,
	"dimension" "stat_dimension" NOT NULL,
	"value" text NOT NULL,
	"clicks" integer NOT NULL,
	CONSTRAINT "link_daily_breakdowns_link_id_day_dimension_value_pk" PRIMARY KEY("link_id","day","dimension","value"),
	CONSTRAINT "link_daily_breakdowns_clicks" CHECK ("link_daily_breakdowns"."clicks" >= 0)
);
--> statement-breakpoint
CREATE TABLE "link_daily_stats" (
	"link_id" uuid NOT NULL,
	"day" date NOT NULL,
	"clicks" integer NOT NULL,
	"unique_visitors" integer NOT NULL,
	CONSTRAINT "link_daily_stats_link_id_day_pk" PRIMARY KEY("link_id","day"),
	CONSTRAINT "link_daily_stats_counts" CHECK ("link_daily_stats"."clicks" >= 0 AND "link_daily_stats"."unique_visitors" >= 0)
);
--> statement-breakpoint
CREATE TABLE "links" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"code" text NOT NULL,
	"is_alias" boolean DEFAULT false NOT NULL,
	"target_url" text NOT NULL,
	"title" text,
	"status" "link_status" DEFAULT 'active' NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "links_code_unique" UNIQUE("code"),
	CONSTRAINT "links_code_format" CHECK (CASE WHEN "links"."is_alias" THEN "links"."code" ~ '^[a-z0-9]([a-z0-9-]{1,48})[a-z0-9]$' ELSE "links"."code" ~ '^[2-9A-HJ-NP-Za-km-z]{7}$' END),
	CONSTRAINT "links_target_url_format" CHECK (char_length("links"."target_url") <= 2048 AND "links"."target_url" ~* '^https?://'),
	CONSTRAINT "links_title_length" CHECK (char_length("links"."title") <= 200)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" "bytea" PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"user_agent_label" text,
	CONSTRAINT "sessions_id_sha256" CHECK (octet_length(id) = 32),
	CONSTRAINT "sessions_user_agent_label_length" CHECK (char_length("sessions"."user_agent_label") <= 100)
);
--> statement-breakpoint
CREATE TABLE "user_tokens" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" "user_token_purpose" NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"new_email" "citext",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "user_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "user_tokens_token_hash_sha256" CHECK (octet_length(token_hash) = 32),
	CONSTRAINT "user_tokens_new_email_only_for_email_change" CHECK (("user_tokens"."purpose" = 'email_change') = ("user_tokens"."new_email" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"email" "citext" NOT NULL,
	"email_verified_at" timestamp with time zone,
	"username" "citext" NOT NULL,
	"password_hash" text NOT NULL,
	"role" "user_role" DEFAULT 'user' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "users_email_format" CHECK (char_length("users"."email") <= 254 AND "users"."email" LIKE '%_@_%'),
	CONSTRAINT "users_username_format" CHECK ("users"."username"::text ~ '^[a-z0-9_-]{3,30}$')
);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clicks" ADD CONSTRAINT "clicks_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_daily_breakdowns" ADD CONSTRAINT "link_daily_breakdowns_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_daily_stats" ADD CONSTRAINT "link_daily_stats_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_keys_user_id_idx" ON "api_keys" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "clicks_link_id_clicked_at_idx" ON "clicks" USING btree ("link_id","clicked_at");--> statement-breakpoint
CREATE INDEX "clicks_clicked_at_idx" ON "clicks" USING btree ("clicked_at");--> statement-breakpoint
CREATE INDEX "links_user_id_created_at_idx" ON "links" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "user_tokens_user_id_purpose_idx" ON "user_tokens" USING btree ("user_id","purpose");--> statement-breakpoint
CREATE INDEX "user_tokens_expires_at_idx" ON "user_tokens" USING btree ("expires_at");
CREATE TABLE "app_rate_limit" (
	"key" text PRIMARY KEY NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "calendar_feed" (
	"user_id" text PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rotated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_accessed_at" timestamp with time zone,
	CONSTRAINT "calendar_feed_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "cron_state" (
	"key" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dispatch_claim" (
	"household_id" uuid NOT NULL,
	"slot" text NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "dispatch_claim_household_id_slot_pk" PRIMARY KEY("household_id","slot")
);
--> statement-breakpoint
CREATE TABLE "email_suppression" (
	"email" text PRIMARY KEY NOT NULL,
	"reason" text NOT NULL,
	"detail" text,
	"provider_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "family_card" (
	"household_id" uuid PRIMARY KEY NOT NULL,
	"assembly_area" text,
	"meeting_point" text,
	"out_of_area_name" text,
	"out_of_area_phone" text,
	"contacts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"gas_valve" text,
	"water_valve" text,
	"fuse_box" text,
	"important_numbers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text,
	"checks" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limit" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "household" ADD COLUMN "stove_valve_type" text;--> statement-breakpoint
ALTER TABLE "household" ADD COLUMN "health_consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "household" ADD COLUMN "health_consent_by" text;--> statement-breakpoint
ALTER TABLE "household" ADD COLUMN "rotation_autopilot" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "household" ADD COLUMN "rotation_applied_month" text;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "diet_note" text;--> statement-breakpoint
ALTER TABLE "product" ADD COLUMN "valve_type" text;--> statement-breakpoint
ALTER TABLE "calendar_feed" ADD CONSTRAINT "calendar_feed_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispatch_claim" ADD CONSTRAINT "dispatch_claim_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family_card" ADD CONSTRAINT "family_card_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dispatch_claim_claimed_idx" ON "dispatch_claim" USING btree ("claimed_at");--> statement-breakpoint
CREATE INDEX "rate_limit_last_request_idx" ON "rate_limit" USING btree ("last_request");--> statement-breakpoint
ALTER TABLE "household" ADD CONSTRAINT "household_health_consent_by_user_id_fk" FOREIGN KEY ("health_consent_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_log_provider_idx" ON "email_log" USING btree ("provider_id");--> statement-breakpoint
CREATE INDEX "invite_invited_by_idx" ON "invite" USING btree ("invited_by","created_at");--> statement-breakpoint
CREATE INDEX "invite_email_idx" ON "invite" USING btree ("email");
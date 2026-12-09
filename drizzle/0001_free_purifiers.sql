ALTER TABLE "household" ADD COLUMN "health_consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "household" ADD COLUMN "health_consent_by" text;--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "diet_note" text;--> statement-breakpoint
ALTER TABLE "household" ADD CONSTRAINT "household_health_consent_by_user_id_fk" FOREIGN KEY ("health_consent_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
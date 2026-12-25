ALTER TABLE "household" ADD COLUMN "country" text DEFAULT 'TR' NOT NULL;--> statement-breakpoint
ALTER TABLE "household" ADD COLUMN "district" text;--> statement-breakpoint
ALTER TABLE "plan" ADD COLUMN "risks" jsonb;
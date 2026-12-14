CREATE TABLE "drill" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"scenario" text DEFAULT 'deprem' NOT NULL,
	"done_on" date NOT NULL,
	"duration_sec" integer NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"participants" integer,
	"note" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "household" ADD COLUMN "setup_dismissed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "household" ADD COLUMN "labels_printed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "drill" ADD CONSTRAINT "drill_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drill" ADD CONSTRAINT "drill_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "drill_household_idx" ON "drill" USING btree ("household_id","done_on");--> statement-breakpoint
-- Var olan hanelere aile tatbikatı hatırlatması (yılda iki kez; ilki bir ay sonra). Yeni haneler: lib/services/household.ts
INSERT INTO "check" ("household_id", "kind", "interval_days", "next_due_on")
SELECT "id", 'drill', 182, (current_date + 30) FROM "household";

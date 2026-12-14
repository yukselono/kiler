CREATE TABLE "quake" (
	"id" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"lat" double precision NOT NULL,
	"lon" double precision NOT NULL,
	"depth_km" double precision,
	"magnitude" double precision NOT NULL,
	"mag_type" text,
	"place" text DEFAULT '' NOT NULL,
	"province" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quake_checkin" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"quake_id" text NOT NULL,
	"user_id" text NOT NULL,
	"status" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quake_checkin_uq" UNIQUE("household_id","quake_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "quake_checkin" ADD CONSTRAINT "quake_checkin_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quake_checkin" ADD CONSTRAINT "quake_checkin_quake_id_quake_id_fk" FOREIGN KEY ("quake_id") REFERENCES "public"."quake"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quake_checkin" ADD CONSTRAINT "quake_checkin_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quake_time_idx" ON "quake" USING btree ("occurred_at");
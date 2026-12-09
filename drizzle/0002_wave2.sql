CREATE TABLE "push_subscription" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"household_id" uuid,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"user_agent_label" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_success_at" timestamp with time zone,
	"failure_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "push_subscription_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
CREATE TABLE "weather_cache" (
	"lat" double precision NOT NULL,
	"lon" double precision NOT NULL,
	"fetched_on" date NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"timezone" text,
	"days" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "weather_cache_lat_lon_fetched_on_pk" PRIMARY KEY("lat","lon","fetched_on")
);
--> statement-breakpoint
ALTER TABLE "catalog_pref" ADD COLUMN "price_estimate" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "household" ADD COLUMN "monthly_budget" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "push_subscription" ADD CONSTRAINT "push_subscription_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscription" ADD CONSTRAINT "push_subscription_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_subscription_user_idx" ON "push_subscription" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "weather_cache_fetched_idx" ON "weather_cache" USING btree ("fetched_on");
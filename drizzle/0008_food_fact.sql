CREATE TABLE "food_fact" (
	"household_id" uuid NOT NULL,
	"food_key" text NOT NULL,
	"pieces" double precision,
	"pack_g" double precision,
	"kcal_per_100" double precision,
	"shelf_stable" boolean NOT NULL,
	"model" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "food_fact_household_id_food_key_pk" PRIMARY KEY("household_id","food_key")
);
--> statement-breakpoint
ALTER TABLE "food_fact" ADD CONSTRAINT "food_fact_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;
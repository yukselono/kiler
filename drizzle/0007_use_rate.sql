CREATE TABLE "use_rate" (
	"household_id" uuid NOT NULL,
	"product_key" text NOT NULL,
	"per_month" double precision NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "use_rate_household_id_product_key_pk" PRIMARY KEY("household_id","product_key")
);
--> statement-breakpoint
ALTER TABLE "use_rate" ADD CONSTRAINT "use_rate_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;
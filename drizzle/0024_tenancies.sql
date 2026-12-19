CREATE TYPE "public"."tenancy_status" AS ENUM('active', 'renewed', 'ended');--> statement-breakpoint
CREATE SEQUENCE "public"."tenancy_ref_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1001 CACHE 1;--> statement-breakpoint
CREATE TABLE "tenancies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text DEFAULT 'TEN-' || lpad(nextval('tenancy_ref_seq')::text, 6, '0') NOT NULL,
	"property_id" uuid NOT NULL,
	"deal_id" uuid,
	"tenant_name" text NOT NULL,
	"tenant_phone" text DEFAULT '' NOT NULL,
	"tenant_email" text DEFAULT '' NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"rent_minor" bigint NOT NULL,
	"currency" "currency" NOT NULL,
	"rent_period" "rent_period" NOT NULL,
	"advance_months" integer DEFAULT 0 NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"status" "tenancy_status" DEFAULT 'active' NOT NULL,
	"ended_on" date,
	"end_reason" text,
	"renewed_from" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenancies_reference_unique" UNIQUE("reference"),
	CONSTRAINT "tenancies_dates" CHECK ("tenancies"."end_date" > "tenancies"."start_date"),
	CONSTRAINT "tenancies_rent_positive" CHECK ("tenancies"."rent_minor" > 0),
	CONSTRAINT "tenancies_advance_range" CHECK ("tenancies"."advance_months" BETWEEN 0 AND 60),
	CONSTRAINT "tenancies_name_len" CHECK (char_length(btrim("tenancies"."tenant_name")) BETWEEN 1 AND 100),
	CONSTRAINT "tenancies_end_recorded" CHECK (("tenancies"."status" = 'active') = ("tenancies"."ended_on" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tenancies_property_idx" ON "tenancies" USING btree ("property_id");--> statement-breakpoint
CREATE INDEX "tenancies_end_idx" ON "tenancies" USING btree ("status","end_date");--> statement-breakpoint
CREATE FUNCTION tenancy_no_delete() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'tenancies are kept as a record: end the tenancy instead of deleting it'; END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER tenancies_no_delete BEFORE DELETE ON tenancies FOR EACH ROW EXECUTE FUNCTION tenancy_no_delete();

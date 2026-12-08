CREATE TYPE "public"."currency" AS ENUM('GHS', 'USD');--> statement-breakpoint
CREATE TYPE "public"."furnishing" AS ENUM('unfurnished', 'semi_furnished', 'furnished');--> statement-breakpoint
CREATE TYPE "public"."listing_type" AS ENUM('sale', 'rent', 'lease');--> statement-breakpoint
CREATE TYPE "public"."property_category" AS ENUM('residential', 'land', 'commercial');--> statement-breakpoint
CREATE TYPE "public"."property_status" AS ENUM('draft', 'pending_approval', 'available', 'reserved', 'under_negotiation', 'sold', 'rented', 'leased', 'withdrawn', 'expired', 'archived');--> statement-breakpoint
CREATE TYPE "public"."rent_period" AS ENUM('month', 'quarter', 'year');--> statement-breakpoint
CREATE SEQUENCE "public"."property_ref_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1001 CACHE 1;--> statement-breakpoint
CREATE TABLE "properties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text DEFAULT 'WG-' || lpad(nextval('property_ref_seq')::text, 6, '0') NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"category" "property_category" NOT NULL,
	"property_type" text NOT NULL,
	"listing_type" "listing_type" NOT NULL,
	"status" "property_status" DEFAULT 'draft' NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"price_minor" bigint,
	"currency" "currency" DEFAULT 'GHS' NOT NULL,
	"rent_period" "rent_period",
	"region" text DEFAULT '' NOT NULL,
	"city" text DEFAULT '' NOT NULL,
	"neighbourhood" text DEFAULT '' NOT NULL,
	"address_line" text DEFAULT '' NOT NULL,
	"bedrooms" integer,
	"bathrooms" integer,
	"parking_spaces" integer,
	"building_size_sqm" integer,
	"land_size_sqm" integer,
	"furnishing" "furnishing",
	"features" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"land_details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"agent_user_id" uuid,
	"created_by" uuid NOT NULL,
	"transaction_date" date,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "properties_reference_unique" UNIQUE("reference"),
	CONSTRAINT "properties_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "property_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"from_status" "property_status",
	"to_status" "property_status" NOT NULL,
	"changed_by" uuid NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"transaction_date" date,
	"agent_user_id" uuid
);
--> statement-breakpoint
ALTER TABLE "properties" ADD CONSTRAINT "properties_agent_user_id_users_id_fk" FOREIGN KEY ("agent_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "properties" ADD CONSTRAINT "properties_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_status_history" ADD CONSTRAINT "property_status_history_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_status_history" ADD CONSTRAINT "property_status_history_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "property_status_history" ADD CONSTRAINT "property_status_history_agent_user_id_users_id_fk" FOREIGN KEY ("agent_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "properties_status_idx" ON "properties" USING btree ("status");--> statement-breakpoint
CREATE INDEX "properties_listing_status_idx" ON "properties" USING btree ("listing_type","status");--> statement-breakpoint
CREATE INDEX "properties_location_idx" ON "properties" USING btree ("region","city");--> statement-breakpoint
CREATE INDEX "properties_agent_idx" ON "properties" USING btree ("agent_user_id");--> statement-breakpoint
CREATE INDEX "property_status_history_property_idx" ON "property_status_history" USING btree ("property_id","changed_at");
CREATE TYPE "public"."checker_type" AS ENUM('lawyer', 'surveyor', 'lands_commission', 'other_registry');--> statement-breakpoint
CREATE TYPE "public"."owner_relationship" AS ENUM('owner', 'family_member', 'caretaker_or_agent', 'developer', 'other');--> statement-breakpoint
CREATE TYPE "public"."submission_status" AS ENUM('new', 'contacted', 'in_review', 'accepted', 'declined');--> statement-breakpoint
CREATE TYPE "public"."verification_result" AS ENUM('completed', 'issue_found', 'reset', 'approved', 'rejected', 'more_work');--> statement-breakpoint
CREATE TYPE "public"."verification_step" AS ENUM('documents_received', 'documents_reviewed', 'inspected', 'independent_check', 'decision');--> statement-breakpoint
CREATE SEQUENCE "public"."submission_ref_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1001 CACHE 1;--> statement-breakpoint
CREATE TABLE "owner_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text DEFAULT 'SUB-' || lpad(nextval('submission_ref_seq')::text, 6, '0') NOT NULL,
	"access_code_hash" text NOT NULL,
	"owner_name" text NOT NULL,
	"owner_phone" text NOT NULL,
	"owner_email" text,
	"relationship" "owner_relationship" NOT NULL,
	"listing_type" "listing_type" NOT NULL,
	"category" "property_category" NOT NULL,
	"property_type" text DEFAULT '' NOT NULL,
	"region" text NOT NULL,
	"city" text NOT NULL,
	"neighbourhood" text DEFAULT '' NOT NULL,
	"expected_price_minor" bigint,
	"currency" "currency" DEFAULT 'GHS' NOT NULL,
	"rent_period" "rent_period",
	"description" text DEFAULT '' NOT NULL,
	"consent_at" timestamp with time zone NOT NULL,
	"consent_version" text NOT NULL,
	"ip_hash" text,
	"status" "submission_status" DEFAULT 'new' NOT NULL,
	"assigned_to" uuid,
	"decline_reason" text,
	"converted_property_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "owner_submissions_reference_unique" UNIQUE("reference"),
	CONSTRAINT "owner_submissions_converted_property_id_unique" UNIQUE("converted_property_id")
);
--> statement-breakpoint
CREATE TABLE "rate_limit_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "submission_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"from_status" "submission_status",
	"to_status" "submission_status",
	"note" text DEFAULT '' NOT NULL,
	"actor_user_id" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "submission_events_kind" CHECK ("submission_events"."kind" IN ('created','status','note','converted'))
);
--> statement-breakpoint
CREATE TABLE "verification_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL,
	"step" "verification_step" NOT NULL,
	"result" "verification_result" NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"event_date" date,
	"checker_type" "checker_type",
	"checker_name" text,
	"checker_ref" text,
	"self_approved" boolean DEFAULT false NOT NULL,
	"performed_by" uuid NOT NULL,
	"performed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "owner_submissions" ADD CONSTRAINT "owner_submissions_assigned_to_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "owner_submissions" ADD CONSTRAINT "owner_submissions_converted_property_id_properties_id_fk" FOREIGN KEY ("converted_property_id") REFERENCES "public"."properties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission_events" ADD CONSTRAINT "submission_events_submission_id_owner_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."owner_submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission_events" ADD CONSTRAINT "submission_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_records" ADD CONSTRAINT "verification_records_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verification_records" ADD CONSTRAINT "verification_records_performed_by_users_id_fk" FOREIGN KEY ("performed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "owner_submissions_status_idx" ON "owner_submissions" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "rate_limit_events_idx" ON "rate_limit_events" USING btree ("key","at");--> statement-breakpoint
CREATE INDEX "submission_events_idx" ON "submission_events" USING btree ("submission_id","at");--> statement-breakpoint
CREATE INDEX "verification_records_property_idx" ON "verification_records" USING btree ("property_id","step","performed_at");
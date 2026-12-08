CREATE TYPE "public"."commission_basis" AS ENUM('percent', 'fixed');--> statement-breakpoint
CREATE TYPE "public"."expense_category" AS ENUM('marketing', 'photography', 'transport', 'office', 'staff_costs', 'software', 'legal', 'utilities', 'other');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('cash', 'bank_transfer', 'mobile_money', 'cheque', 'card');--> statement-breakpoint
CREATE SEQUENCE "public"."deal_ref_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1001 CACHE 1;--> statement-breakpoint
CREATE TABLE "commission_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"amount_minor" bigint NOT NULL,
	"received_on" date NOT NULL,
	"method" "payment_method" NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	CONSTRAINT "commission_payments_positive" CHECK ("commission_payments"."amount_minor" > 0),
	CONSTRAINT "commission_payments_void_complete" CHECK (("commission_payments"."voided_at" IS NULL AND "commission_payments"."voided_by" IS NULL AND "commission_payments"."void_reason" IS NULL) OR ("commission_payments"."voided_at" IS NOT NULL AND "commission_payments"."voided_by" IS NOT NULL AND coalesce(btrim("commission_payments"."void_reason"), '') <> ''))
);
--> statement-breakpoint
CREATE TABLE "commission_payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"amount_minor" bigint NOT NULL,
	"paid_on" date NOT NULL,
	"method" "payment_method" NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	CONSTRAINT "commission_payouts_positive" CHECK ("commission_payouts"."amount_minor" > 0),
	CONSTRAINT "commission_payouts_void_complete" CHECK (("commission_payouts"."voided_at" IS NULL AND "commission_payouts"."voided_by" IS NULL AND "commission_payouts"."void_reason" IS NULL) OR ("commission_payouts"."voided_at" IS NOT NULL AND "commission_payouts"."voided_by" IS NOT NULL AND coalesce(btrim("commission_payouts"."void_reason"), '') <> ''))
);
--> statement-breakpoint
CREATE TABLE "deal_splits" (
	"deal_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"share_bp" integer NOT NULL,
	CONSTRAINT "deal_splits_deal_id_user_id_pk" PRIMARY KEY("deal_id","user_id"),
	CONSTRAINT "deal_splits_share_range" CHECK ("deal_splits"."share_bp" BETWEEN 1 AND 10000)
);
--> statement-breakpoint
CREATE TABLE "deals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text DEFAULT 'DEAL-' || lpad(nextval('deal_ref_seq')::text, 6, '0') NOT NULL,
	"property_id" uuid NOT NULL,
	"enquiry_id" uuid,
	"kind" "listing_type" NOT NULL,
	"client_name" text NOT NULL,
	"value_minor" bigint NOT NULL,
	"currency" "currency" NOT NULL,
	"deal_date" date NOT NULL,
	"basis" "commission_basis" NOT NULL,
	"rate_bp" integer,
	"commission_minor" bigint NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	CONSTRAINT "deals_reference_unique" UNIQUE("reference"),
	CONSTRAINT "deals_value_positive" CHECK ("deals"."value_minor" > 0),
	CONSTRAINT "deals_commission_not_negative" CHECK ("deals"."commission_minor" >= 0),
	CONSTRAINT "deals_percent_has_rate" CHECK (coalesce(("deals"."basis" = 'percent' AND "deals"."rate_bp" BETWEEN 1 AND 10000) OR ("deals"."basis" = 'fixed' AND "deals"."rate_bp" IS NULL), false)),
	CONSTRAINT "deals_void_complete" CHECK (("deals"."voided_at" IS NULL AND "deals"."voided_by" IS NULL AND "deals"."void_reason" IS NULL) OR ("deals"."voided_at" IS NOT NULL AND "deals"."voided_by" IS NOT NULL AND coalesce(btrim("deals"."void_reason"), '') <> ''))
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" "expense_category" NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" "currency" DEFAULT 'GHS' NOT NULL,
	"spent_on" date NOT NULL,
	"description" text NOT NULL,
	"property_id" uuid,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	CONSTRAINT "expenses_positive" CHECK ("expenses"."amount_minor" > 0),
	CONSTRAINT "expenses_described" CHECK (btrim("expenses"."description") <> ''),
	CONSTRAINT "expenses_void_complete" CHECK (("expenses"."voided_at" IS NULL AND "expenses"."voided_by" IS NULL AND "expenses"."void_reason" IS NULL) OR ("expenses"."voided_at" IS NOT NULL AND "expenses"."voided_by" IS NOT NULL AND coalesce(btrim("expenses"."void_reason"), '') <> ''))
);
--> statement-breakpoint
ALTER TABLE "commission_payments" ADD CONSTRAINT "commission_payments_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payments" ADD CONSTRAINT "commission_payments_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payments" ADD CONSTRAINT "commission_payments_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_splits" ADD CONSTRAINT "deal_splits_deal_id_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal_splits" ADD CONSTRAINT "deal_splits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_property_id_properties_id_fk" FOREIGN KEY ("property_id") REFERENCES "public"."properties"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commission_payments_deal_idx" ON "commission_payments" USING btree ("deal_id");--> statement-breakpoint
CREATE INDEX "commission_payments_date_idx" ON "commission_payments" USING btree ("received_on");--> statement-breakpoint
CREATE INDEX "commission_payouts_deal_idx" ON "commission_payouts" USING btree ("deal_id","user_id");--> statement-breakpoint
CREATE INDEX "commission_payouts_date_idx" ON "commission_payouts" USING btree ("paid_on");--> statement-breakpoint
CREATE UNIQUE INDEX "deals_one_active_per_property" ON "deals" USING btree ("property_id") WHERE "deals"."voided_at" IS NULL;--> statement-breakpoint
CREATE INDEX "deals_date_idx" ON "deals" USING btree ("deal_date");--> statement-breakpoint
CREATE INDEX "expenses_date_idx" ON "expenses" USING btree ("spent_on");
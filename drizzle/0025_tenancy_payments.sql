CREATE TABLE "tenancy_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenancy_id" uuid NOT NULL,
	"amount_minor" bigint NOT NULL,
	"months_covered" integer NOT NULL,
	"received_on" date NOT NULL,
	"method" "payment_method" NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	CONSTRAINT "tenancy_payments_positive" CHECK ("tenancy_payments"."amount_minor" > 0),
	CONSTRAINT "tenancy_payments_months" CHECK ("tenancy_payments"."months_covered" BETWEEN 1 AND 60),
	CONSTRAINT "tenancy_payments_void_complete" CHECK (("tenancy_payments"."voided_at" IS NULL AND "tenancy_payments"."voided_by" IS NULL AND "tenancy_payments"."void_reason" IS NULL) OR ("tenancy_payments"."voided_at" IS NOT NULL AND "tenancy_payments"."voided_by" IS NOT NULL AND coalesce(btrim("tenancy_payments"."void_reason"), '') <> ''))
);
--> statement-breakpoint
ALTER TABLE "tenancy_payments" ADD CONSTRAINT "tenancy_payments_tenancy_id_tenancies_id_fk" FOREIGN KEY ("tenancy_id") REFERENCES "public"."tenancies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancy_payments" ADD CONSTRAINT "tenancy_payments_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancy_payments" ADD CONSTRAINT "tenancy_payments_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tenancy_payments_tenancy_idx" ON "tenancy_payments" USING btree ("tenancy_id");--> statement-breakpoint
CREATE TRIGGER tenancy_payments_no_delete BEFORE DELETE ON tenancy_payments FOR EACH ROW EXECUTE FUNCTION money_no_delete();--> statement-breakpoint
CREATE TRIGGER tenancy_payments_only_void BEFORE UPDATE ON tenancy_payments FOR EACH ROW EXECUTE FUNCTION money_only_void();

CREATE SEQUENCE "public"."receipt_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1001 CACHE 1;--> statement-breakpoint
ALTER TABLE "commission_payments" ADD COLUMN "receipt_number" text DEFAULT 'RCT-' || lpad(nextval('receipt_number_seq')::text, 6, '0') NOT NULL;--> statement-breakpoint
ALTER TABLE "commission_payments" ADD CONSTRAINT "commission_payments_receipt_number_unique" UNIQUE("receipt_number");

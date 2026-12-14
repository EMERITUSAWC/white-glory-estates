CREATE TABLE "email_verification_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_verification_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "email_verification_tokens" ADD CONSTRAINT "email_verification_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_verification_tokens_user_idx" ON "email_verification_tokens" USING btree ("user_id");--> statement-breakpoint
-- Same rules as reset links: used once, never changed, never deleted.
CREATE TRIGGER email_verification_tokens_fixed BEFORE UPDATE ON email_verification_tokens FOR EACH ROW EXECUTE FUNCTION reset_token_fixed();--> statement-breakpoint
CREATE TRIGGER email_verification_tokens_no_delete BEFORE DELETE ON email_verification_tokens FOR EACH ROW EXECUTE FUNCTION reset_token_no_delete();

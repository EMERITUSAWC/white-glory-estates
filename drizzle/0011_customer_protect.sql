-- A customer enquiry's link to the account that sent it is set once, when the enquiry is made, and never moved.
CREATE OR REPLACE FUNCTION enquiry_identity_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.reference IS DISTINCT FROM OLD.reference OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.consent_at IS DISTINCT FROM OLD.consent_at OR NEW.consent_version IS DISTINCT FROM OLD.consent_version
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.property_id IS DISTINCT FROM OLD.property_id
     OR NEW.customer_user_id IS DISTINCT FROM OLD.customer_user_id THEN
    RAISE EXCEPTION 'an enquiry''s reference, source, property, customer and consent record can never change';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
-- A customer's consent record cannot be rewritten.
CREATE FUNCTION customer_identity_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.consent_at IS DISTINCT FROM OLD.consent_at
     OR NEW.consent_version IS DISTINCT FROM OLD.consent_version OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a customer''s consent record can never change';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER customers_identity_fixed BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION customer_identity_fixed();
--> statement-breakpoint
CREATE FUNCTION customer_no_delete() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% on % is not allowed: a closed account is erased in place so its history stays consistent', TG_OP, TG_TABLE_NAME; END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER customers_no_delete BEFORE DELETE ON customers FOR EACH ROW EXECUTE FUNCTION customer_no_delete();

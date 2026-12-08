CREATE FUNCTION crm_block_change() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% on % is not allowed: these records are kept permanently', TG_OP, TG_TABLE_NAME; END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER enquiries_no_delete BEFORE DELETE ON enquiries FOR EACH ROW EXECUTE FUNCTION crm_block_change();
--> statement-breakpoint
CREATE TRIGGER enquiries_no_truncate BEFORE TRUNCATE ON enquiries FOR EACH STATEMENT EXECUTE FUNCTION crm_block_change();
--> statement-breakpoint
CREATE TRIGGER enquiry_events_no_change BEFORE UPDATE OR DELETE ON enquiry_events FOR EACH ROW EXECUTE FUNCTION crm_block_change();
--> statement-breakpoint
CREATE TRIGGER enquiry_events_no_truncate BEFORE TRUNCATE ON enquiry_events FOR EACH STATEMENT EXECUTE FUNCTION crm_block_change();
--> statement-breakpoint
CREATE TRIGGER appointments_no_delete BEFORE DELETE ON appointments FOR EACH ROW EXECUTE FUNCTION crm_block_change();
--> statement-breakpoint
CREATE TRIGGER appointments_no_truncate BEFORE TRUNCATE ON appointments FOR EACH STATEMENT EXECUTE FUNCTION crm_block_change();
--> statement-breakpoint
CREATE FUNCTION enquiry_identity_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.reference IS DISTINCT FROM OLD.reference OR NEW.source IS DISTINCT FROM OLD.source
     OR NEW.consent_at IS DISTINCT FROM OLD.consent_at OR NEW.consent_version IS DISTINCT FROM OLD.consent_version
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.property_id IS DISTINCT FROM OLD.property_id THEN
    RAISE EXCEPTION 'an enquiry''s reference, source, property and consent record can never change';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER enquiries_identity_fixed BEFORE UPDATE ON enquiries FOR EACH ROW EXECUTE FUNCTION enquiry_identity_fixed();
--> statement-breakpoint
CREATE FUNCTION appointment_identity_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.enquiry_id IS DISTINCT FROM OLD.enquiry_id OR NEW.property_id IS DISTINCT FROM OLD.property_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'an appointment''s enquiry, property and creator can never change';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER appointments_identity_fixed BEFORE UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION appointment_identity_fixed();

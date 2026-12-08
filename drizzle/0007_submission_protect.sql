CREATE FUNCTION submission_block_change() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% on % is not allowed: these records are kept permanently', TG_OP, TG_TABLE_NAME; END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER submissions_no_delete BEFORE DELETE ON owner_submissions FOR EACH ROW EXECUTE FUNCTION submission_block_change();
--> statement-breakpoint
CREATE TRIGGER submissions_no_truncate BEFORE TRUNCATE ON owner_submissions FOR EACH STATEMENT EXECUTE FUNCTION submission_block_change();
--> statement-breakpoint
CREATE TRIGGER submission_events_no_change BEFORE UPDATE OR DELETE ON submission_events FOR EACH ROW EXECUTE FUNCTION submission_block_change();
--> statement-breakpoint
CREATE TRIGGER submission_events_no_truncate BEFORE TRUNCATE ON submission_events FOR EACH STATEMENT EXECUTE FUNCTION submission_block_change();
--> statement-breakpoint
CREATE TRIGGER verification_no_change BEFORE UPDATE OR DELETE ON verification_records FOR EACH ROW EXECUTE FUNCTION submission_block_change();
--> statement-breakpoint
CREATE TRIGGER verification_no_truncate BEFORE TRUNCATE ON verification_records FOR EACH STATEMENT EXECUTE FUNCTION submission_block_change();
--> statement-breakpoint
CREATE FUNCTION submission_identity_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.reference IS DISTINCT FROM OLD.reference OR NEW.access_code_hash IS DISTINCT FROM OLD.access_code_hash
     OR NEW.consent_at IS DISTINCT FROM OLD.consent_at OR NEW.consent_version IS DISTINCT FROM OLD.consent_version OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a submission''s reference, tracking code and consent record can never change';
  END IF;
  IF OLD.converted_property_id IS NOT NULL AND NEW.converted_property_id IS DISTINCT FROM OLD.converted_property_id THEN
    RAISE EXCEPTION 'a submission that has become a property cannot be linked to another one';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER submissions_identity_fixed BEFORE UPDATE ON owner_submissions FOR EACH ROW EXECUTE FUNCTION submission_identity_fixed();
--> statement-breakpoint
ALTER TABLE verification_records ADD CONSTRAINT verification_step_result CHECK (
  (step = 'decision' AND result IN ('approved','rejected','more_work')) OR (step <> 'decision' AND result IN ('completed','issue_found','reset'))
);
--> statement-breakpoint
ALTER TABLE verification_records ADD CONSTRAINT verification_inspected_has_date CHECK (step <> 'inspected' OR result <> 'completed' OR event_date IS NOT NULL);
--> statement-breakpoint
ALTER TABLE verification_records ADD CONSTRAINT verification_independent_has_checker CHECK (
  step <> 'independent_check' OR result <> 'completed' OR (event_date IS NOT NULL AND checker_type IS NOT NULL AND coalesce(btrim(checker_name), '') <> '')
);
--> statement-breakpoint
ALTER TABLE owner_submissions ADD CONSTRAINT submissions_decline_has_reason CHECK (status <> 'declined' OR coalesce(btrim(decline_reason), '') <> '');
--> statement-breakpoint
ALTER TABLE owner_submissions ADD CONSTRAINT submissions_accepted_has_property CHECK (status <> 'accepted' OR converted_property_id IS NOT NULL);

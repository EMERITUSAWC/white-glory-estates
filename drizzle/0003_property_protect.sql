CREATE FUNCTION property_block_change() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% on % is not allowed: property records are kept permanently', TG_OP, TG_TABLE_NAME; END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER properties_no_delete BEFORE DELETE ON properties FOR EACH ROW EXECUTE FUNCTION property_block_change();
--> statement-breakpoint
CREATE TRIGGER properties_no_truncate BEFORE TRUNCATE ON properties FOR EACH STATEMENT EXECUTE FUNCTION property_block_change();
--> statement-breakpoint
CREATE TRIGGER property_history_no_change BEFORE UPDATE OR DELETE ON property_status_history FOR EACH ROW EXECUTE FUNCTION property_block_change();
--> statement-breakpoint
CREATE TRIGGER property_history_no_truncate BEFORE TRUNCATE ON property_status_history FOR EACH STATEMENT EXECUTE FUNCTION property_block_change();
--> statement-breakpoint
CREATE FUNCTION property_reference_immutable() RETURNS trigger AS $$
BEGIN
  IF NEW.reference IS DISTINCT FROM OLD.reference OR NEW.slug IS DISTINCT FROM OLD.slug OR NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'a property id, reference number and web address (slug) can never change';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER properties_identity_fixed BEFORE UPDATE ON properties FOR EACH ROW EXECUTE FUNCTION property_reference_immutable();

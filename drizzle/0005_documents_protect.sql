CREATE FUNCTION property_document_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'property documents are kept permanently. Mark a document as removed instead';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.property_id IS DISTINCT FROM OLD.property_id OR NEW.storage_key IS DISTINCT FROM OLD.storage_key
     OR NEW.sha256 IS DISTINCT FROM OLD.sha256 OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by OR NEW.uploaded_at IS DISTINCT FROM OLD.uploaded_at THEN
    RAISE EXCEPTION 'a stored document cannot be swapped for another file or moved to another property';
  END IF;
  IF OLD.removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'a removed document cannot be changed again';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER property_documents_guard BEFORE UPDATE OR DELETE ON property_documents FOR EACH ROW EXECUTE FUNCTION property_document_guard();
--> statement-breakpoint
CREATE TRIGGER property_documents_no_truncate BEFORE TRUNCATE ON property_documents FOR EACH STATEMENT EXECUTE FUNCTION property_document_guard();

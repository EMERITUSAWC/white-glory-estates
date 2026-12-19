-- Outbox rows are a record of what was sent to whom. They are never deleted, and who, what and when never change.
-- The body may change only to the removal notice, for messages that held a one-time link or code.
CREATE FUNCTION notification_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.channel IS DISTINCT FROM OLD.channel OR NEW.to_address IS DISTINCT FROM OLD.to_address
     OR NEW.template IS DISTINCT FROM OLD.template OR NEW.subject IS DISTINCT FROM OLD.subject OR NEW.sensitive IS DISTINCT FROM OLD.sensitive
     OR NEW.entity_type IS DISTINCT FROM OLD.entity_type OR NEW.entity_id IS DISTINCT FROM OLD.entity_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a notification''s recipient, wording and record links can never change';
  END IF;
  IF NEW.body IS DISTINCT FROM OLD.body AND NEW.body <> '[Removed after sending, because it held a one-time link or code.]' THEN
    RAISE EXCEPTION 'a notification''s body can only be removed, never rewritten';
  END IF;
  IF OLD.status IN ('sent', 'failed', 'skipped', 'cancelled') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'a finished notification cannot change status';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER notifications_fixed BEFORE UPDATE ON notifications FOR EACH ROW EXECUTE FUNCTION notification_fixed();
--> statement-breakpoint
CREATE FUNCTION notification_no_delete() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% on % is not allowed: sent messages are kept as a record', TG_OP, TG_TABLE_NAME; END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER notifications_no_delete BEFORE DELETE ON notifications FOR EACH ROW EXECUTE FUNCTION notification_no_delete();
--> statement-breakpoint
CREATE TRIGGER notifications_no_truncate BEFORE TRUNCATE ON notifications FOR EACH STATEMENT EXECUTE FUNCTION notification_no_delete();
--> statement-breakpoint
-- A reset token is used once. Its owner, hash and expiry never change, and it is never deleted.
CREATE FUNCTION reset_token_fixed() RETURNS trigger AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.token_hash IS DISTINCT FROM OLD.token_hash
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a reset token can never change';
  END IF;
  IF OLD.used_at IS NOT NULL AND NEW.used_at IS DISTINCT FROM OLD.used_at THEN
    RAISE EXCEPTION 'a used reset token cannot be used again';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER password_reset_tokens_fixed BEFORE UPDATE ON password_reset_tokens FOR EACH ROW EXECUTE FUNCTION reset_token_fixed();
--> statement-breakpoint
CREATE FUNCTION reset_token_no_delete() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% on % is not allowed', TG_OP, TG_TABLE_NAME; END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER password_reset_tokens_no_delete BEFORE DELETE ON password_reset_tokens FOR EACH ROW EXECUTE FUNCTION reset_token_no_delete();

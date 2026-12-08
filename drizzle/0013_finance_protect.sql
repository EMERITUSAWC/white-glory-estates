-- Money records are permanent. They are never deleted and never edited. The only change allowed is to void a record once, with a reason.
CREATE FUNCTION money_no_delete() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% on % is not allowed: money records are permanent. Void the record with a reason instead.', TG_OP, TG_TABLE_NAME; END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE FUNCTION money_only_void() RETURNS trigger AS $$
BEGIN
  IF OLD.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'this % record is already voided and cannot change', TG_TABLE_NAME;
  END IF;
  IF (to_jsonb(NEW) - 'voided_at' - 'voided_by' - 'void_reason') IS DISTINCT FROM (to_jsonb(OLD) - 'voided_at' - 'voided_by' - 'void_reason') THEN
    RAISE EXCEPTION 'a % record cannot be edited. Void it with a reason and record it again.', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE FUNCTION deal_splits_fixed() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% on deal_splits is not allowed: void the deal and record it again', TG_OP; END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER deals_no_delete BEFORE DELETE ON deals FOR EACH ROW EXECUTE FUNCTION money_no_delete();
--> statement-breakpoint
CREATE TRIGGER deals_only_void BEFORE UPDATE ON deals FOR EACH ROW EXECUTE FUNCTION money_only_void();
--> statement-breakpoint
CREATE TRIGGER commission_payments_no_delete BEFORE DELETE ON commission_payments FOR EACH ROW EXECUTE FUNCTION money_no_delete();
--> statement-breakpoint
CREATE TRIGGER commission_payments_only_void BEFORE UPDATE ON commission_payments FOR EACH ROW EXECUTE FUNCTION money_only_void();
--> statement-breakpoint
CREATE TRIGGER commission_payouts_no_delete BEFORE DELETE ON commission_payouts FOR EACH ROW EXECUTE FUNCTION money_no_delete();
--> statement-breakpoint
CREATE TRIGGER commission_payouts_only_void BEFORE UPDATE ON commission_payouts FOR EACH ROW EXECUTE FUNCTION money_only_void();
--> statement-breakpoint
CREATE TRIGGER expenses_no_delete BEFORE DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION money_no_delete();
--> statement-breakpoint
CREATE TRIGGER expenses_only_void BEFORE UPDATE ON expenses FOR EACH ROW EXECUTE FUNCTION money_only_void();
--> statement-breakpoint
CREATE TRIGGER deal_splits_no_update BEFORE UPDATE ON deal_splits FOR EACH ROW EXECUTE FUNCTION deal_splits_fixed();
--> statement-breakpoint
CREATE TRIGGER deal_splits_no_delete BEFORE DELETE ON deal_splits FOR EACH ROW EXECUTE FUNCTION deal_splits_fixed();

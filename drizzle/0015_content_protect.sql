-- Website page records are permanent. Pages, saved versions and publish history are never edited or deleted.
-- A mistake is fixed by saving a new version and putting it live.
CREATE FUNCTION content_append_only() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION '% on % is not allowed: website page records are permanent. Save a new version instead.', TG_OP, TG_TABLE_NAME; END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER site_pages_fixed BEFORE UPDATE OR DELETE ON site_pages FOR EACH ROW EXECUTE FUNCTION content_append_only();
--> statement-breakpoint
CREATE TRIGGER site_page_versions_fixed BEFORE UPDATE OR DELETE ON site_page_versions FOR EACH ROW EXECUTE FUNCTION content_append_only();
--> statement-breakpoint
CREATE TRIGGER site_page_publications_fixed BEFORE UPDATE OR DELETE ON site_page_publications FOR EACH ROW EXECUTE FUNCTION content_append_only();

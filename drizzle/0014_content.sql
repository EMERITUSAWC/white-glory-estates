CREATE TYPE "public"."page_kind" AS ENUM('info', 'legal');--> statement-breakpoint
CREATE TYPE "public"."publish_action" AS ENUM('publish', 'unpublish');--> statement-breakpoint
CREATE TABLE "site_page_publications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"version_id" uuid,
	"action" "publish_action" NOT NULL,
	"reviewed_by" text,
	"acted_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_page_publications_shape" CHECK (("site_page_publications"."action" = 'publish' AND "site_page_publications"."version_id" IS NOT NULL) OR ("site_page_publications"."action" = 'unpublish' AND "site_page_publications"."version_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "site_page_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"body" text NOT NULL,
	"change_note" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_page_versions_no" UNIQUE("page_id","version_no"),
	CONSTRAINT "site_page_versions_id_page" UNIQUE("id","page_id"),
	CONSTRAINT "site_page_versions_title" CHECK (btrim("site_page_versions"."title") <> ''),
	CONSTRAINT "site_page_versions_body" CHECK (btrim("site_page_versions"."body") <> '')
);
--> statement-breakpoint
CREATE TABLE "site_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"kind" "page_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_pages_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "site_page_publications" ADD CONSTRAINT "site_page_publications_acted_by_users_id_fk" FOREIGN KEY ("acted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_page_publications" ADD CONSTRAINT "site_page_publications_version_fk" FOREIGN KEY ("version_id","page_id") REFERENCES "public"."site_page_versions"("id","page_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_page_publications" ADD CONSTRAINT "site_page_publications_page_fk" FOREIGN KEY ("page_id") REFERENCES "public"."site_pages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_page_versions" ADD CONSTRAINT "site_page_versions_page_id_site_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."site_pages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_page_versions" ADD CONSTRAINT "site_page_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_page_publications_page_idx" ON "site_page_publications" USING btree ("page_id","created_at");
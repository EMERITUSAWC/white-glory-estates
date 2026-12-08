import { foreignKey, index, integer, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { check } from "drizzle-orm/pg-core";
import { users } from "./identity";
import { PAGE_KINDS, publishActions } from "@/lib/content/constants";

export const pageKind = pgEnum("page_kind", PAGE_KINDS);
export const publishAction = pgEnum("publish_action", publishActions);

/** One row per editable page. Never changed or deleted. */
export const sitePages = pgTable("site_pages", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  kind: pageKind("kind").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Every save is a new version. Old versions are kept for good, so any of them can be put live again. */
export const sitePageVersions = pgTable(
  "site_page_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pageId: uuid("page_id").notNull().references(() => sitePages.id),
    versionNo: integer("version_no").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    body: text("body").notNull(),
    changeNote: text("change_note").notNull().default(""),
    /** Empty for the starter text that came with the system. */
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("site_page_versions_no").on(t.pageId, t.versionNo),
    unique("site_page_versions_id_page").on(t.id, t.pageId),
    check("site_page_versions_title", sql`btrim(${t.title}) <> ''`),
    check("site_page_versions_body", sql`btrim(${t.body}) <> ''`),
  ],
);

/** The live state of a page is its newest row here. "publish" puts a version live, "unpublish" takes the page down. */
export const sitePagePublications = pgTable(
  "site_page_publications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pageId: uuid("page_id").notNull(),
    versionId: uuid("version_id"),
    action: publishAction("action").notNull(),
    /** Who checked the wording, for legal pages. Free text, because the reviewer is often outside the team. */
    reviewedBy: text("reviewed_by"),
    actedBy: uuid("acted_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.versionId, t.pageId], foreignColumns: [sitePageVersions.id, sitePageVersions.pageId], name: "site_page_publications_version_fk" }),
    foreignKey({ columns: [t.pageId], foreignColumns: [sitePages.id], name: "site_page_publications_page_fk" }),
    index("site_page_publications_page_idx").on(t.pageId, t.createdAt),
    check("site_page_publications_shape", sql`(${t.action} = 'publish' AND ${t.versionId} IS NOT NULL) OR (${t.action} = 'unpublish' AND ${t.versionId} IS NULL)`),
  ],
);

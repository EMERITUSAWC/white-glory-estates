import { boolean, check, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./identity";
import { properties } from "./property";
import { DOCUMENT_TYPES } from "@/lib/documents/constants";

export const mediaKind = pgEnum("media_kind", ["photo", "video"]);
export const documentType = pgEnum("document_type", DOCUMENT_TYPES);

/** Public marketing media for a property: photos kept in three web sizes, and links to YouTube or Vimeo videos. */
export const propertyMedia = pgTable(
  "property_media",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id").notNull().references(() => properties.id),
    kind: mediaKind("kind").notNull(),
    /** Photos: folder in public storage that holds thumb.webp, medium.webp and large.webp. */
    baseKey: text("base_key"),
    width: integer("width"),
    height: integer("height"),
    bytes: integer("bytes"),
    /** Videos: the clean watch address and the player's own id. */
    externalUrl: text("external_url"),
    provider: text("provider"),
    videoId: text("video_id"),
    altText: text("alt_text").notNull().default(""),
    caption: text("caption").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    isCover: boolean("is_cover").notNull().default(false),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("property_media_property_idx").on(t.propertyId, t.sortOrder),
    // At most one cover photo per property.
    uniqueIndex("property_media_one_cover").on(t.propertyId).where(sql`${t.isCover}`),
    check("property_media_shape", sql`(${t.kind} = 'photo' AND ${t.baseKey} IS NOT NULL) OR (${t.kind} = 'video' AND ${t.externalUrl} IS NOT NULL)`),
    check("property_media_cover_is_photo", sql`NOT ${t.isCover} OR ${t.kind} = 'photo'`),
  ],
);

/**
 * Private files for a property: title deeds, IDs, plans and so on. They live in private storage with no public address.
 * Rows are never deleted. A removed document is hidden and the reason is kept (a database trigger refuses deletion).
 */
export const propertyDocuments = pgTable(
  "property_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id").notNull().references(() => properties.id),
    docType: documentType("doc_type").notNull(),
    originalName: text("original_name").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    contentType: text("content_type").notNull(),
    bytes: integer("bytes").notNull(),
    sha256: text("sha256").notNull(),
    note: text("note").notNull().default(""),
    uploadedBy: uuid("uploaded_by").notNull().references(() => users.id),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedBy: uuid("removed_by").references(() => users.id),
    removeReason: text("remove_reason"),
  },
  (t) => [index("property_documents_property_idx").on(t.propertyId, t.uploadedAt)],
);

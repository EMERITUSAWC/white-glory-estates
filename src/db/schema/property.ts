import { bigint, boolean, check, doublePrecision, index, integer, jsonb, pgEnum, pgSequence, pgTable, text, timestamp, uuid, date } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./identity";
import { LISTING_TYPES, PROPERTY_STATUSES } from "@/lib/property/lifecycle";
import { CATEGORIES, CURRENCIES, FURNISHING, RENT_PERIODS } from "@/lib/property/constants";

export const propertyRefSeq = pgSequence("property_ref_seq", { startWith: 1001, increment: 1 });

export const propertyStatus = pgEnum("property_status", PROPERTY_STATUSES);
export const listingType = pgEnum("listing_type", LISTING_TYPES);
export const propertyCategory = pgEnum("property_category", CATEGORIES);
export const furnishing = pgEnum("furnishing", FURNISHING);
export const currency = pgEnum("currency", CURRENCIES);
export const rentPeriod = pgEnum("rent_period", RENT_PERIODS);

/** One row per property for its whole life. Rows are never deleted (a database trigger refuses it). */
export const properties = pgTable(
  "properties",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique().default(sql`'WG-' || lpad(nextval('property_ref_seq')::text, 6, '0')`),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    category: propertyCategory("category").notNull(),
    propertyType: text("property_type").notNull(),
    listingType: listingType("listing_type").notNull(),
    status: propertyStatus("status").notNull().default("draft"),
    featured: boolean("featured").notNull().default(false),
    priceMinor: bigint("price_minor", { mode: "number" }),
    currency: currency("currency").notNull().default("GHS"),
    rentPeriod: rentPeriod("rent_period"),
    region: text("region").notNull().default(""),
    city: text("city").notNull().default(""),
    neighbourhood: text("neighbourhood").notNull().default(""),
    addressLine: text("address_line").notNull().default(""),
    /** Exact spot, for staff. The public page only ever shows it rounded to about 1 km. */
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    bedrooms: integer("bedrooms"),
    bathrooms: integer("bathrooms"),
    parkingSpaces: integer("parking_spaces"),
    buildingSizeSqm: integer("building_size_sqm"),
    landSizeSqm: integer("land_size_sqm"),
    furnishing: furnishing("furnishing"),
    features: jsonb("features").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    landDetails: jsonb("land_details").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
    agentUserId: uuid("agent_user_id").references(() => users.id),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    transactionDate: date("transaction_date"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("properties_status_idx").on(t.status),
    index("properties_listing_status_idx").on(t.listingType, t.status),
    index("properties_location_idx").on(t.region, t.city),
    index("properties_agent_idx").on(t.agentUserId),
    check("properties_latitude_range", sql`${t.latitude} IS NULL OR (${t.latitude} BETWEEN -90 AND 90)`),
    check("properties_longitude_range", sql`${t.longitude} IS NULL OR (${t.longitude} BETWEEN -180 AND 180)`),
    check("properties_lat_lng_together", sql`(${t.latitude} IS NULL) = (${t.longitude} IS NULL)`),
  ],
);

/** Every status change, kept forever. Append-only (a database trigger refuses edits and deletes). */
export const propertyStatusHistory = pgTable(
  "property_status_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id").notNull().references(() => properties.id),
    fromStatus: propertyStatus("from_status"),
    toStatus: propertyStatus("to_status").notNull(),
    changedBy: uuid("changed_by").notNull().references(() => users.id),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
    reason: text("reason").notNull().default(""),
    transactionDate: date("transaction_date"),
    agentUserId: uuid("agent_user_id").references(() => users.id),
  },
  (t) => [index("property_status_history_property_idx").on(t.propertyId, t.changedAt)],
);

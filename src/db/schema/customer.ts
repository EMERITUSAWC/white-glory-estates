import { check, index, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./identity";
import { properties } from "./property";

/** The profile of a person who has made an account on the website. Staff accounts live in `employees`. */
export const customers = pgTable(
  "customers",
  {
    userId: uuid("user_id").primaryKey().references(() => users.id),
    fullName: text("full_name").notNull(),
    phone: text("phone"),
    consentAt: timestamp("consent_at", { withTimezone: true }).notNull(),
    consentVersion: text("consent_version").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Set when the person closed the account. Their name, phone and email are erased at the same moment. */
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [check("customers_name_len", sql`char_length(${t.fullName}) BETWEEN 1 AND 100`)],
);

export const savedProperties = pgTable(
  "saved_properties",
  {
    userId: uuid("user_id").notNull().references(() => users.id),
    propertyId: uuid("property_id").notNull().references(() => properties.id),
    savedAt: timestamp("saved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.propertyId] }), index("saved_properties_user_idx").on(t.userId, t.savedAt)],
);

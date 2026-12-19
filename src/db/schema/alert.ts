import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./identity";

/**
 * A search a signed-in customer asked to be emailed about. Once a day, new live listings that match are sent as one email.
 * The filter holds only the public search fields (never page or sort). Stopping keeps the row, with stoppedAt set.
 */
export const savedSearches = pgTable(
  "saved_searches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id),
    filter: jsonb("filter").$type<Record<string, string | number>>().notNull(),
    label: text("label").notNull(),
    /** Random, used only in the one-click stop link in each email. */
    stopToken: text("stop_token").notNull().unique(),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    stoppedAt: timestamp("stopped_at", { withTimezone: true }),
  },
  (t) => [index("saved_searches_due_idx").on(t.lastCheckedAt).where(sql`${t.stoppedAt} IS NULL`), index("saved_searches_user_idx").on(t.userId)],
);

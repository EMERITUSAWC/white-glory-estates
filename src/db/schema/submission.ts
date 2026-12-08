import { bigint, bigserial, boolean, check, date, index, pgEnum, pgSequence, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./identity";
import { currency, listingType, properties, propertyCategory, rentPeriod } from "./property";
import { RELATIONSHIPS, SUBMISSION_STATUSES } from "@/lib/submission/constants";
import { CHECKER_TYPES, VERIFICATION_RESULTS, VERIFICATION_STEPS } from "@/lib/verification/constants";

export const submissionRefSeq = pgSequence("submission_ref_seq", { startWith: 1001, increment: 1 });

export const relationship = pgEnum("owner_relationship", RELATIONSHIPS);
export const submissionStatus = pgEnum("submission_status", SUBMISSION_STATUSES);
export const verificationStep = pgEnum("verification_step", VERIFICATION_STEPS);
export const verificationResult = pgEnum("verification_result", VERIFICATION_RESULTS);
export const checkerType = pgEnum("checker_type", CHECKER_TYPES);

/** A property an owner has told us about through the public form. Rows are kept permanently. */
export const ownerSubmissions = pgTable(
  "owner_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique().default(sql`'SUB-' || lpad(nextval('submission_ref_seq')::text, 6, '0')`),
    /** The owner's tracking code is shown once. Only its hash is stored. */
    accessCodeHash: text("access_code_hash").notNull(),
    ownerName: text("owner_name").notNull(),
    ownerPhone: text("owner_phone").notNull(),
    ownerEmail: text("owner_email"),
    relationship: relationship("relationship").notNull(),
    listingType: listingType("listing_type").notNull(),
    category: propertyCategory("category").notNull(),
    propertyType: text("property_type").notNull().default(""),
    region: text("region").notNull(),
    city: text("city").notNull(),
    neighbourhood: text("neighbourhood").notNull().default(""),
    expectedPriceMinor: bigint("expected_price_minor", { mode: "number" }),
    currency: currency("currency").notNull().default("GHS"),
    rentPeriod: rentPeriod("rent_period"),
    description: text("description").notNull().default(""),
    consentAt: timestamp("consent_at", { withTimezone: true }).notNull(),
    consentVersion: text("consent_version").notNull(),
    /** A salted hash of the sender's address, used only to limit abuse. */
    ipHash: text("ip_hash"),
    status: submissionStatus("status").notNull().default("new"),
    assignedTo: uuid("assigned_to").references(() => users.id),
    declineReason: text("decline_reason"),
    convertedPropertyId: uuid("converted_property_id").unique().references(() => properties.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("owner_submissions_status_idx").on(t.status, t.createdAt)],
);

/** Every status change and staff note on a submission. Append-only. */
export const submissionEvents = pgTable(
  "submission_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    submissionId: uuid("submission_id").notNull().references(() => ownerSubmissions.id),
    kind: text("kind").notNull(),
    fromStatus: submissionStatus("from_status"),
    toStatus: submissionStatus("to_status"),
    note: text("note").notNull().default(""),
    actorUserId: uuid("actor_user_id").references(() => users.id),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("submission_events_idx").on(t.submissionId, t.at), check("submission_events_kind", sql`${t.kind} IN ('created','status','note','converted')`)],
);

/**
 * What our team has actually done to check a property. One row per thing done, kept forever (a database trigger
 * refuses edits and deletes). The current state of a step is its newest row.
 */
export const verificationRecords = pgTable(
  "verification_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id").notNull().references(() => properties.id),
    step: verificationStep("step").notNull(),
    result: verificationResult("result").notNull(),
    note: text("note").notNull().default(""),
    /** Inspection date, or the date the independent check was done. */
    eventDate: date("event_date"),
    checkerType: checkerType("checker_type"),
    /** Name of the lawyer, surveyor or registry office, and their reference. Internal only. */
    checkerName: text("checker_name"),
    checkerRef: text("checker_ref"),
    /** True when a decision was made by the person who also did the review, allowed only for a Super Administrator. */
    selfApproved: boolean("self_approved").notNull().default(false),
    performedBy: uuid("performed_by").notNull().references(() => users.id),
    performedAt: timestamp("performed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("verification_records_property_idx").on(t.propertyId, t.step, t.performedAt)],
);

/** A simple counter used to limit how often one address can use public forms. Old rows are swept away. */
export const rateLimitEvents = pgTable(
  "rate_limit_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    key: text("key").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("rate_limit_events_idx").on(t.key, t.at)],
);

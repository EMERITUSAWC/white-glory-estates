import { check, index, integer, pgEnum, pgSequence, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./identity";
import { properties } from "./property";
import { APPOINTMENT_STATUSES, CONTACT_METHODS, ENQUIRY_SOURCES, ENQUIRY_STATUSES } from "@/lib/enquiry/constants";

export const enquiryRefSeq = pgSequence("enquiry_ref_seq", { startWith: 1001, increment: 1 });

export const enquiryStatus = pgEnum("enquiry_status", ENQUIRY_STATUSES);
export const enquirySource = pgEnum("enquiry_source", ENQUIRY_SOURCES);
export const contactMethod = pgEnum("contact_method", CONTACT_METHODS);
export const appointmentStatus = pgEnum("appointment_status", APPOINTMENT_STATUSES);

/** A person who has asked about a property (or about us in general). Rows are kept permanently. */
export const enquiries = pgTable(
  "enquiries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique().default(sql`'ENQ-' || lpad(nextval('enquiry_ref_seq')::text, 6, '0')`),
    propertyId: uuid("property_id").references(() => properties.id),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    email: text("email"),
    message: text("message").notNull().default(""),
    preferredContact: contactMethod("preferred_contact").notNull().default("phone"),
    source: enquirySource("source").notNull().default("website"),
    /** Set for website enquiries only. Staff-recorded enquiries come from a conversation, so they carry no tick-box. */
    consentAt: timestamp("consent_at", { withTimezone: true }),
    consentVersion: text("consent_version"),
    ipHash: text("ip_hash"),
    status: enquiryStatus("status").notNull().default("new"),
    assignedTo: uuid("assigned_to").references(() => users.id),
    lostReason: text("lost_reason"),
    createdBy: uuid("created_by").references(() => users.id),
    /** The signed-in customer who sent a website enquiry, if there was one. Never guessed from a phone number or email. */
    customerUserId: uuid("customer_user_id").references(() => users.id),
    /** When someone first moved this enquiry past "new". Used to measure how fast we reply. */
    firstResponseAt: timestamp("first_response_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("enquiries_status_idx").on(t.status, t.createdAt),
    index("enquiries_assigned_idx").on(t.assignedTo, t.status),
    index("enquiries_property_idx").on(t.propertyId),
    index("enquiries_customer_idx").on(t.customerUserId),
    index("enquiries_phone_idx").on(t.phone),
    check("enquiries_website_has_consent", sql`${t.source} <> 'website' OR (${t.consentAt} IS NOT NULL AND ${t.consentVersion} IS NOT NULL)`),
    check("enquiries_lost_has_reason", sql`${t.status} <> 'lost' OR coalesce(btrim(${t.lostReason}), '') <> ''`),
  ],
);

/** Every change and note on an enquiry. Append-only. */
export const enquiryEvents = pgTable(
  "enquiry_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    enquiryId: uuid("enquiry_id").notNull().references(() => enquiries.id),
    kind: text("kind").notNull(),
    fromStatus: enquiryStatus("from_status"),
    toStatus: enquiryStatus("to_status"),
    note: text("note").notNull().default(""),
    actorUserId: uuid("actor_user_id").references(() => users.id),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("enquiry_events_idx").on(t.enquiryId, t.at),
    check("enquiry_events_kind", sql`${t.kind} IN ('created','repeat','status','note','assigned','appointment')`),
  ],
);

/** A viewing of a property for one enquirer, with one member of staff. Rows are kept permanently. */
export const appointments = pgTable(
  "appointments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    enquiryId: uuid("enquiry_id").notNull().references(() => enquiries.id),
    propertyId: uuid("property_id").notNull().references(() => properties.id),
    agentUserId: uuid("agent_user_id").notNull().references(() => users.id),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    durationMinutes: integer("duration_minutes").notNull().default(45),
    status: appointmentStatus("status").notNull().default("scheduled"),
    note: text("note").notNull().default(""),
    cancelReason: text("cancel_reason"),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("appointments_agent_idx").on(t.agentUserId, t.scheduledAt),
    index("appointments_enquiry_idx").on(t.enquiryId),
    check("appointments_duration", sql`${t.durationMinutes} BETWEEN 15 AND 240`),
    check("appointments_cancel_has_reason", sql`${t.status} <> 'cancelled' OR coalesce(btrim(${t.cancelReason}), '') <> ''`),
  ],
);

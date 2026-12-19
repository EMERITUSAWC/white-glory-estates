import { bigint, check, date, index, integer, pgEnum, pgSequence, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./identity";
import { currency, properties, rentPeriod } from "./property";
import { deals, paymentMethod } from "./finance";
import { TENANCY_STATUSES } from "@/lib/tenancy/constants";

export const tenancyRefSeq = pgSequence("tenancy_ref_seq", { startWith: 1001, increment: 1 });
export const tenancyStatus = pgEnum("tenancy_status", TENANCY_STATUSES);

/**
 * A tenant's agreed stay in a property the agency let or leased. Kept so the team sees renewals coming and can offer
 * a renewal or re-let before the property falls empty. Never deleted: a tenancy ends, or is renewed into a new one.
 */
export const tenancies = pgTable(
  "tenancies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique().default(sql`'TEN-' || lpad(nextval('tenancy_ref_seq')::text, 6, '0')`),
    propertyId: uuid("property_id").notNull().references(() => properties.id),
    dealId: uuid("deal_id").references(() => deals.id),
    tenantName: text("tenant_name").notNull(),
    tenantPhone: text("tenant_phone").notNull().default(""),
    tenantEmail: text("tenant_email").notNull().default(""),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    rentMinor: bigint("rent_minor", { mode: "number" }).notNull(),
    currency: currency("currency").notNull(),
    rentPeriod: rentPeriod("rent_period").notNull(),
    /** How many months of rent the tenant paid up front, as recorded by staff. */
    advanceMonths: integer("advance_months").notNull().default(0),
    notes: text("notes").notNull().default(""),
    status: tenancyStatus("status").notNull().default("active"),
    endedOn: date("ended_on"),
    endReason: text("end_reason"),
    renewedFrom: uuid("renewed_from"),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("tenancies_property_idx").on(t.propertyId),
    index("tenancies_end_idx").on(t.status, t.endDate),
    check("tenancies_dates", sql`${t.endDate} > ${t.startDate}`),
    check("tenancies_rent_positive", sql`${t.rentMinor} > 0`),
    check("tenancies_advance_range", sql`${t.advanceMonths} BETWEEN 0 AND 60`),
    check("tenancies_name_len", sql`char_length(btrim(${t.tenantName})) BETWEEN 1 AND 100`),
    check("tenancies_end_recorded", sql`(${t.status} = 'active') = (${t.endedOn} IS NULL)`),
  ],
);

/**
 * Rent received for a tenancy, if the agency collects it for the landlord. Each payment says how many months it covers,
 * so the page can show the month the rent is paid up to. Money records are never edited or deleted: a mistake is voided with a reason.
 */
export const tenancyPayments = pgTable(
  "tenancy_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenancyId: uuid("tenancy_id").notNull().references(() => tenancies.id),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    monthsCovered: integer("months_covered").notNull(),
    receivedOn: date("received_on").notNull(),
    method: paymentMethod("method").notNull(),
    reference: text("reference").notNull().default(""),
    recordedBy: uuid("recorded_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by").references(() => users.id),
    voidReason: text("void_reason"),
  },
  (t) => [
    index("tenancy_payments_tenancy_idx").on(t.tenancyId),
    check("tenancy_payments_positive", sql`${t.amountMinor} > 0`),
    check("tenancy_payments_months", sql`${t.monthsCovered} BETWEEN 1 AND 60`),
    check("tenancy_payments_void_complete", sql`(${t.voidedAt} IS NULL AND ${t.voidedBy} IS NULL AND ${t.voidReason} IS NULL) OR (${t.voidedAt} IS NOT NULL AND ${t.voidedBy} IS NOT NULL AND coalesce(btrim(${t.voidReason}), '') <> '')`),
  ],
);

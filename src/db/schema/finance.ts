import { bigint, check, date, index, integer, pgEnum, pgSequence, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./identity";
import { currency, listingType, properties } from "./property";
import { enquiries } from "./enquiry";
import { COMMISSION_BASES, EXPENSE_CATEGORIES, PAYMENT_METHODS } from "@/lib/finance/constants";

export const dealRefSeq = pgSequence("deal_ref_seq", { startWith: 1001, increment: 1 });
export const receiptNumberSeq = pgSequence("receipt_number_seq", { startWith: 1001, increment: 1 });
export const paymentMethod = pgEnum("payment_method", PAYMENT_METHODS);
export const commissionBasis = pgEnum("commission_basis", COMMISSION_BASES);
export const expenseCategory = pgEnum("expense_category", EXPENSE_CATEGORIES);

const voidColumns = {
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  voidedBy: uuid("voided_by").references(() => users.id),
  voidReason: text("void_reason"),
};
const voidCheck = (name: string, t: { voidedAt: unknown; voidedBy: unknown; voidReason: unknown }) =>
  check(name, sql`(${t.voidedAt} IS NULL AND ${t.voidedBy} IS NULL AND ${t.voidReason} IS NULL) OR (${t.voidedAt} IS NOT NULL AND ${t.voidedBy} IS NOT NULL AND coalesce(btrim(${t.voidReason}), '') <> '')`);

/** A closed sale, rental or lease that earned the agency a commission. Never deleted. A mistake is voided with a reason and re-recorded. */
export const deals = pgTable(
  "deals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: text("reference").notNull().unique().default(sql`'DEAL-' || lpad(nextval('deal_ref_seq')::text, 6, '0')`),
    propertyId: uuid("property_id").notNull().references(() => properties.id),
    enquiryId: uuid("enquiry_id").references(() => enquiries.id),
    kind: listingType("kind").notNull(),
    clientName: text("client_name").notNull(),
    /** The value the commission is worked out from: the sale price, or the rent agreed for the period. */
    valueMinor: bigint("value_minor", { mode: "number" }).notNull(),
    currency: currency("currency").notNull(),
    dealDate: date("deal_date").notNull(),
    basis: commissionBasis("basis").notNull(),
    rateBp: integer("rate_bp"),
    commissionMinor: bigint("commission_minor", { mode: "number" }).notNull(),
    notes: text("notes").notNull().default(""),
    recordedBy: uuid("recorded_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    ...voidColumns,
  },
  (t) => [
    uniqueIndex("deals_one_active_per_property").on(t.propertyId).where(sql`${t.voidedAt} IS NULL`),
    index("deals_date_idx").on(t.dealDate),
    check("deals_value_positive", sql`${t.valueMinor} > 0`),
    check("deals_commission_not_negative", sql`${t.commissionMinor} >= 0`),
    check("deals_percent_has_rate", sql`coalesce((${t.basis} = 'percent' AND ${t.rateBp} BETWEEN 1 AND 10000) OR (${t.basis} = 'fixed' AND ${t.rateBp} IS NULL), false)`),
    voidCheck("deals_void_complete", t),
  ],
);

/** Who shares the commission, in basis points. A deal's shares add up to exactly 10000 (checked when recorded). */
export const dealSplits = pgTable(
  "deal_splits",
  {
    dealId: uuid("deal_id").notNull().references(() => deals.id),
    userId: uuid("user_id").notNull().references(() => users.id),
    shareBp: integer("share_bp").notNull(),
  },
  (t) => [primaryKey({ columns: [t.dealId, t.userId] }), check("deal_splits_share_range", sql`${t.shareBp} BETWEEN 1 AND 10000`)],
);

/** Commission money received from the client. */
export const commissionPayments = pgTable(
  "commission_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dealId: uuid("deal_id").notNull().references(() => deals.id),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    receivedOn: date("received_on").notNull(),
    method: paymentMethod("method").notNull(),
    reference: text("reference").notNull().default(""),
    /** The number printed on the client's receipt. Given once, never reused, never changed. */
    receiptNumber: text("receipt_number").notNull().unique().default(sql`'RCT-' || lpad(nextval('receipt_number_seq')::text, 6, '0')`),
    recordedBy: uuid("recorded_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    ...voidColumns,
  },
  (t) => [index("commission_payments_deal_idx").on(t.dealId), index("commission_payments_date_idx").on(t.receivedOn), check("commission_payments_positive", sql`${t.amountMinor} > 0`), voidCheck("commission_payments_void_complete", t)],
);

/** An agent's share paid out to them. */
export const commissionPayouts = pgTable(
  "commission_payouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dealId: uuid("deal_id").notNull().references(() => deals.id),
    userId: uuid("user_id").notNull().references(() => users.id),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    paidOn: date("paid_on").notNull(),
    method: paymentMethod("method").notNull(),
    reference: text("reference").notNull().default(""),
    recordedBy: uuid("recorded_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    ...voidColumns,
  },
  (t) => [index("commission_payouts_deal_idx").on(t.dealId, t.userId), index("commission_payouts_date_idx").on(t.paidOn), check("commission_payouts_positive", sql`${t.amountMinor} > 0`), voidCheck("commission_payouts_void_complete", t)],
);

/** Money the agency spent. */
export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    category: expenseCategory("category").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currency: currency("currency").notNull().default("GHS"),
    spentOn: date("spent_on").notNull(),
    description: text("description").notNull(),
    propertyId: uuid("property_id").references(() => properties.id),
    recordedBy: uuid("recorded_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    ...voidColumns,
  },
  (t) => [index("expenses_date_idx").on(t.spentOn), check("expenses_positive", sql`${t.amountMinor} > 0`), check("expenses_described", sql`btrim(${t.description}) <> ''`), voidCheck("expenses_void_complete", t)],
);

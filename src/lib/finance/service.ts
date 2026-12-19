import { and, asc, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { commissionPayments, commissionPayouts, dealSplits, deals, employees, enquiries, expenses, properties, users } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/rbac/access";
import { COMMISSION_BASES, EXPENSE_CATEGORIES, MAX_MINOR, MONTH_RE, PAYMENT_METHODS, formatMoney } from "./constants";
import { CURRENCIES } from "@/lib/locale";

export class FinanceError extends Error {}
export type Actor = { userId: string };

const CLOSED_KIND: Record<string, "sale" | "rent" | "lease"> = { sold: "sale", rented: "rent", leased: "lease" };
const today = () => new Date().toISOString().slice(0, 10);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date.").refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), "Enter a valid date.");
const pastDate = isoDate.refine((d) => d <= today(), "The date cannot be in the future.");
const money = z.number().int("Enter a valid amount.").positive("Enter an amount above zero.").max(MAX_MINOR, "That amount is too large.");
const reason = z.string().trim().min(3, "Give a reason.").max(500);

const dealInput = z.object({
  propertyId: z.string().uuid(),
  enquiryId: z.string().uuid().nullish(),
  clientName: z.string().trim().min(2, "Enter the client's name.").max(100),
  valueMinor: money,
  dealDate: pastDate,
  basis: z.enum(COMMISSION_BASES),
  rateBp: z.number().int().min(1).max(10000).nullish(),
  fixedMinor: money.nullish(),
  splits: z.array(z.object({ userId: z.string().uuid(), shareBp: z.number().int().min(1).max(10000) })).min(1, "Choose who shares this commission.").max(10),
  notes: z.string().trim().max(1000).default(""),
});
export type DealInput = z.input<typeof dealInput>;

/** Commission in minor units. A percentage is rounded to the nearest pesewa. */
export function commissionFor(basis: "percent" | "fixed", valueMinor: number, rateBp?: number | null, fixedMinor?: number | null): number {
  if (basis === "percent") return Math.round((valueMinor * (rateBp ?? 0)) / 10000);
  return fixedMinor ?? 0;
}
/** What a person is entitled to out of money actually received. Rounded down, so shares never add up to more than was received. */
export const shareOf = (receivedMinor: number, shareBp: number) => Math.floor((receivedMinor * shareBp) / 10000);

async function activeEmployee(db: Pick<Db, "select">, userId: string) {
  const [u] = await db.select({ id: users.id }).from(users).innerJoin(employees, eq(employees.userId, users.id)).where(and(eq(users.id, userId), eq(users.status, "active")));
  return !!u;
}

export async function recordDeal(db: Db, actor: Actor, raw: DealInput) {
  await requirePermission(db, actor, "finance.manage", "finance");
  const p = dealInput.safeParse(raw);
  if (!p.success) throw new FinanceError(p.error.issues[0]?.message ?? "Some details are not valid.");
  const d = p.data;
  if (d.basis === "percent" && !d.rateBp) throw new FinanceError("Enter the commission rate.");
  if (d.basis === "fixed" && !d.fixedMinor) throw new FinanceError("Enter the commission amount.");
  const commission = commissionFor(d.basis, d.valueMinor, d.rateBp, d.fixedMinor);
  if (commission <= 0) throw new FinanceError("The commission works out to nothing. Check the rate and the value.");
  if (commission > d.valueMinor) throw new FinanceError("The commission cannot be more than the value of the deal.");
  if (new Set(d.splits.map((s) => s.userId)).size !== d.splits.length) throw new FinanceError("Each person can appear only once in the split.");
  if (d.splits.reduce((a, s) => a + s.shareBp, 0) !== 10000) throw new FinanceError("The shares must add up to exactly 100%.");

  const row = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"deal:" + d.propertyId}))`);
    const [prop] = await tx.select({ id: properties.id, status: properties.status, currency: properties.currency, reference: properties.reference }).from(properties).where(eq(properties.id, d.propertyId));
    if (!prop) throw new FinanceError("That property was not found.");
    const kind = CLOSED_KIND[prop.status];
    if (!kind) throw new FinanceError("A deal can only be recorded for a property that is marked sold, rented or leased.");
    const [dup] = await tx.select({ ref: deals.reference }).from(deals).where(and(eq(deals.propertyId, d.propertyId), isNull(deals.voidedAt)));
    if (dup) throw new FinanceError(`This property already has a deal (${dup.ref}). Void it first if it was recorded wrongly.`);
    if (d.enquiryId) {
      const [e] = await tx.select({ propertyId: enquiries.propertyId }).from(enquiries).where(eq(enquiries.id, d.enquiryId));
      if (!e) throw new FinanceError("That enquiry was not found.");
      if (e.propertyId && e.propertyId !== d.propertyId) throw new FinanceError("That enquiry is about a different property.");
    }
    for (const s of d.splits) if (!(await activeEmployee(tx, s.userId))) throw new FinanceError("Everyone in the split must be an active member of staff.");
    const [deal] = await tx
      .insert(deals)
      .values({ propertyId: d.propertyId, enquiryId: d.enquiryId ?? null, kind, clientName: d.clientName, valueMinor: d.valueMinor, currency: prop.currency, dealDate: d.dealDate, basis: d.basis, rateBp: d.basis === "percent" ? d.rateBp! : null, commissionMinor: commission, notes: d.notes, recordedBy: actor.userId })
      .returning({ id: deals.id, reference: deals.reference, currency: deals.currency });
    await tx.insert(dealSplits).values(d.splits.map((s) => ({ dealId: deal.id, userId: s.userId, shareBp: s.shareBp })));
    return { ...deal, property: prop.reference };
  });
  await writeAudit(db, { actorUserId: actor.userId, action: "deal.recorded", entityType: "deal", entityId: row.id, after: { property: row.property, commissionMinor: commission, currency: row.currency } });
  return { id: row.id, reference: row.reference, commissionMinor: commission };
}

type Totals = { receivedMinor: number; paidOutMinor: number };
async function dealTotals(db: Pick<Db, "select">, dealId: string): Promise<Totals & { perUserPaid: Map<string, number> }> {
  const [r] = await db.select({ t: sql<string>`coalesce(sum(${commissionPayments.amountMinor}), 0)` }).from(commissionPayments).where(and(eq(commissionPayments.dealId, dealId), isNull(commissionPayments.voidedAt)));
  const outs = await db.select({ userId: commissionPayouts.userId, t: sql<string>`coalesce(sum(${commissionPayouts.amountMinor}), 0)` }).from(commissionPayouts).where(and(eq(commissionPayouts.dealId, dealId), isNull(commissionPayouts.voidedAt))).groupBy(commissionPayouts.userId);
  const perUserPaid = new Map(outs.map((o) => [o.userId, Number(o.t)]));
  return { receivedMinor: Number(r?.t ?? 0), paidOutMinor: [...perUserPaid.values()].reduce((a, b) => a + b, 0), perUserPaid };
}

async function lockDeal(tx: Pick<Db, "select" | "execute">, dealId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"dealmoney:" + dealId}))`);
  const [deal] = await tx.select().from(deals).where(eq(deals.id, dealId));
  if (!deal) throw new FinanceError("That deal was not found.");
  if (deal.voidedAt) throw new FinanceError("That deal has been voided.");
  return deal;
}

const paymentInput = z.object({ dealId: z.string().uuid(), amountMinor: money, receivedOn: pastDate, method: z.enum(PAYMENT_METHODS), reference: z.string().trim().max(80).default("") });
export async function recordPayment(db: Db, actor: Actor, raw: z.input<typeof paymentInput>) {
  await requirePermission(db, actor, "finance.manage", "finance");
  const p = paymentInput.safeParse(raw);
  if (!p.success) throw new FinanceError(p.error.issues[0]?.message ?? "Some details are not valid.");
  const d = p.data;
  const out = await db.transaction(async (tx) => {
    const deal = await lockDeal(tx, d.dealId);
    const t = await dealTotals(tx, d.dealId);
    const outstanding = deal.commissionMinor - t.receivedMinor;
    if (d.amountMinor > outstanding) throw new FinanceError(`Only ${formatMoney(outstanding, deal.currency)} is still owed on this deal. If the client paid more, record the extra as a refund or a note outside this deal.`);
    const [row] = await tx.insert(commissionPayments).values({ ...d, recordedBy: actor.userId }).returning({ id: commissionPayments.id });
    return { id: row.id, currency: deal.currency };
  });
  await writeAudit(db, { actorUserId: actor.userId, action: "deal.payment_recorded", entityType: "deal", entityId: d.dealId, after: { paymentId: out.id, amountMinor: d.amountMinor, currency: out.currency, method: d.method } });
  return out;
}

export async function voidPayment(db: Db, actor: Actor, paymentId: string, why: string) {
  await requirePermission(db, actor, "finance.manage", "finance");
  const r = reason.safeParse(why);
  if (!r.success) throw new FinanceError(r.error.issues[0].message);
  const dealId = await db.transaction(async (tx) => {
    const [pay] = await tx.select().from(commissionPayments).where(eq(commissionPayments.id, paymentId));
    if (!pay) throw new FinanceError("That payment was not found.");
    if (pay.voidedAt) throw new FinanceError("That payment is already voided.");
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"dealmoney:" + pay.dealId}))`);
    const splits = await tx.select().from(dealSplits).where(eq(dealSplits.dealId, pay.dealId));
    const t = await dealTotals(tx, pay.dealId);
    const after = t.receivedMinor - pay.amountMinor;
    for (const s of splits) {
      if ((t.perUserPaid.get(s.userId) ?? 0) > shareOf(after, s.shareBp)) throw new FinanceError("Part of this money has already been paid out to staff. Void those payouts first.");
    }
    await tx.update(commissionPayments).set({ voidedAt: new Date(), voidedBy: actor.userId, voidReason: r.data }).where(eq(commissionPayments.id, paymentId));
    return pay.dealId;
  });
  await writeAudit(db, { actorUserId: actor.userId, action: "deal.payment_voided", entityType: "deal", entityId: dealId, after: { paymentId, reason: r.data } });
}

const payoutInput = z.object({ dealId: z.string().uuid(), userId: z.string().uuid(), amountMinor: money, paidOn: pastDate, method: z.enum(PAYMENT_METHODS), reference: z.string().trim().max(80).default("") });
export async function recordPayout(db: Db, actor: Actor, raw: z.input<typeof payoutInput>) {
  await requirePermission(db, actor, "finance.manage", "finance");
  const p = payoutInput.safeParse(raw);
  if (!p.success) throw new FinanceError(p.error.issues[0]?.message ?? "Some details are not valid.");
  const d = p.data;
  const out = await db.transaction(async (tx) => {
    const deal = await lockDeal(tx, d.dealId);
    const [split] = await tx.select().from(dealSplits).where(and(eq(dealSplits.dealId, d.dealId), eq(dealSplits.userId, d.userId)));
    if (!split) throw new FinanceError("That person has no share in this deal.");
    const t = await dealTotals(tx, d.dealId);
    const owed = shareOf(t.receivedMinor, split.shareBp) - (t.perUserPaid.get(d.userId) ?? 0);
    if (d.amountMinor > owed) throw new FinanceError(owed <= 0 ? "Nothing is owed to this person yet. Their share is paid only from commission the agency has received." : `Only ${formatMoney(owed, deal.currency)} can be paid to this person so far, from the commission received.`);
    const [row] = await tx.insert(commissionPayouts).values({ ...d, recordedBy: actor.userId }).returning({ id: commissionPayouts.id });
    return { id: row.id, currency: deal.currency };
  });
  await writeAudit(db, { actorUserId: actor.userId, action: "deal.payout_recorded", entityType: "deal", entityId: d.dealId, after: { payoutId: out.id, to: d.userId, amountMinor: d.amountMinor, currency: out.currency } });
  return out;
}

export async function voidPayout(db: Db, actor: Actor, payoutId: string, why: string) {
  await requirePermission(db, actor, "finance.manage", "finance");
  const r = reason.safeParse(why);
  if (!r.success) throw new FinanceError(r.error.issues[0].message);
  const [row] = await db.select().from(commissionPayouts).where(eq(commissionPayouts.id, payoutId));
  if (!row) throw new FinanceError("That payout was not found.");
  if (row.voidedAt) throw new FinanceError("That payout is already voided.");
  await db.update(commissionPayouts).set({ voidedAt: new Date(), voidedBy: actor.userId, voidReason: r.data }).where(eq(commissionPayouts.id, payoutId));
  await writeAudit(db, { actorUserId: actor.userId, action: "deal.payout_voided", entityType: "deal", entityId: row.dealId, after: { payoutId, reason: r.data } });
}

export async function voidDeal(db: Db, actor: Actor, dealId: string, why: string) {
  await requirePermission(db, actor, "finance.manage", "finance");
  const r = reason.safeParse(why);
  if (!r.success) throw new FinanceError(r.error.issues[0].message);
  await db.transaction(async (tx) => {
    const deal = await lockDeal(tx, dealId);
    const t = await dealTotals(tx, dealId);
    if (t.receivedMinor > 0 || t.paidOutMinor > 0) throw new FinanceError("This deal has money recorded against it. Void the payouts and payments first.");
    await tx.update(deals).set({ voidedAt: new Date(), voidedBy: actor.userId, voidReason: r.data }).where(eq(deals.id, deal.id));
  });
  await writeAudit(db, { actorUserId: actor.userId, action: "deal.voided", entityType: "deal", entityId: dealId, after: { reason: r.data } });
}

const expenseInput = z.object({
  category: z.enum(EXPENSE_CATEGORIES),
  amountMinor: money,
  currency: z.enum(CURRENCIES).default("GHS"),
  spentOn: pastDate,
  description: z.string().trim().min(3, "Say what the money was spent on.").max(300),
  propertyId: z.string().uuid().nullish(),
});
export async function recordExpense(db: Db, actor: Actor, raw: z.input<typeof expenseInput>) {
  await requirePermission(db, actor, "finance.manage", "finance");
  const p = expenseInput.safeParse(raw);
  if (!p.success) throw new FinanceError(p.error.issues[0]?.message ?? "Some details are not valid.");
  if (p.data.propertyId) {
    const [x] = await db.select({ id: properties.id }).from(properties).where(eq(properties.id, p.data.propertyId));
    if (!x) throw new FinanceError("That property was not found.");
  }
  const [row] = await db.insert(expenses).values({ ...p.data, propertyId: p.data.propertyId ?? null, recordedBy: actor.userId }).returning({ id: expenses.id });
  await writeAudit(db, { actorUserId: actor.userId, action: "expense.recorded", entityType: "expense", entityId: row.id, after: { category: p.data.category, amountMinor: p.data.amountMinor, currency: p.data.currency } });
  return row;
}

export async function voidExpense(db: Db, actor: Actor, expenseId: string, why: string) {
  await requirePermission(db, actor, "finance.manage", "finance");
  const r = reason.safeParse(why);
  if (!r.success) throw new FinanceError(r.error.issues[0].message);
  const [row] = await db.select().from(expenses).where(eq(expenses.id, expenseId));
  if (!row) throw new FinanceError("That expense was not found.");
  if (row.voidedAt) throw new FinanceError("That expense is already voided.");
  await db.update(expenses).set({ voidedAt: new Date(), voidedBy: actor.userId, voidReason: r.data }).where(eq(expenses.id, expenseId));
  await writeAudit(db, { actorUserId: actor.userId, action: "expense.voided", entityType: "expense", entityId: expenseId, after: { reason: r.data } });
}

/* ---------- reading ---------- */

export type DealRow = {
  id: string; reference: string; propertyId: string; propertyReference: string; propertyTitle: string; kind: string; clientName: string;
  currency: string; valueMinor: number; commissionMinor: number; receivedMinor: number; outstandingMinor: number; dealDate: string; voided: boolean;
};

export async function listDeals(db: Db, f: { filter?: "outstanding" | "settled" | "voided" | "all"; month?: string } = {}): Promise<DealRow[]> {
  const where = [];
  if (f.month && MONTH_RE.test(f.month)) {
    const start = `${f.month}-01`;
    const [y, m] = f.month.split("-").map(Number);
    const end = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    where.push(gte(deals.dealDate, start), lt(deals.dealDate, end));
  }
  const rows = await db
    .select({
      id: deals.id, reference: deals.reference, propertyId: deals.propertyId, propertyReference: properties.reference, propertyTitle: properties.title, kind: deals.kind, clientName: deals.clientName,
      currency: deals.currency, valueMinor: deals.valueMinor, commissionMinor: deals.commissionMinor, dealDate: deals.dealDate, voidedAt: deals.voidedAt,
      received: sql<string>`coalesce((select sum(p.amount_minor) from commission_payments p where p.deal_id = deals.id and p.voided_at is null), 0)`,
    })
    .from(deals)
    .innerJoin(properties, eq(properties.id, deals.propertyId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(deals.dealDate), desc(deals.createdAt));
  const mapped = rows.map((r) => ({ id: r.id, reference: r.reference, propertyId: r.propertyId, propertyReference: r.propertyReference, propertyTitle: r.propertyTitle, kind: r.kind, clientName: r.clientName, currency: r.currency, valueMinor: r.valueMinor, commissionMinor: r.commissionMinor, receivedMinor: Number(r.received), outstandingMinor: r.commissionMinor - Number(r.received), dealDate: r.dealDate, voided: !!r.voidedAt }));
  const filter = f.filter ?? "all";
  return mapped.filter((r) => (filter === "voided" ? r.voided : filter === "all" ? true : !r.voided && (filter === "outstanding" ? r.outstandingMinor > 0 : r.outstandingMinor === 0)));
}

export async function dealDetail(db: Db, dealId: string) {
  const [d] = await db
    .select({ deal: deals, propertyReference: properties.reference, propertyTitle: properties.title, propertySlug: properties.slug })
    .from(deals)
    .innerJoin(properties, eq(properties.id, deals.propertyId))
    .where(eq(deals.id, dealId));
  if (!d) return null;
  const splits = await db.select({ userId: dealSplits.userId, shareBp: dealSplits.shareBp, name: employees.fullName }).from(dealSplits).innerJoin(employees, eq(employees.userId, dealSplits.userId)).where(eq(dealSplits.dealId, dealId)).orderBy(desc(dealSplits.shareBp));
  const payments = await db.select().from(commissionPayments).where(eq(commissionPayments.dealId, dealId)).orderBy(asc(commissionPayments.receivedOn), asc(commissionPayments.createdAt));
  const payouts = await db.select({ p: commissionPayouts, name: employees.fullName }).from(commissionPayouts).innerJoin(employees, eq(employees.userId, commissionPayouts.userId)).where(eq(commissionPayouts.dealId, dealId)).orderBy(asc(commissionPayouts.paidOn), asc(commissionPayouts.createdAt));
  const t = await dealTotals(db, dealId);
  const people = splits.map((s) => {
    const entitled = shareOf(t.receivedMinor, s.shareBp);
    const paid = t.perUserPaid.get(s.userId) ?? 0;
    return { ...s, agreedMinor: Math.round((d.deal.commissionMinor * s.shareBp) / 10000), entitledMinor: entitled, paidMinor: paid, owedMinor: entitled - paid };
  });
  return { ...d, splits: people, payments, payouts: payouts.map((x) => ({ ...x.p, name: x.name })), receivedMinor: t.receivedMinor, paidOutMinor: t.paidOutMinor, outstandingMinor: d.deal.commissionMinor - t.receivedMinor };
}

/** Properties that are sold, rented or leased and have no live deal yet. */
export async function propertiesNeedingDeal(db: Db) {
  return db
    .select({ id: properties.id, reference: properties.reference, title: properties.title, status: properties.status, agentUserId: properties.agentUserId, priceMinor: properties.priceMinor, currency: properties.currency, transactionDate: properties.transactionDate })
    .from(properties)
    .where(and(sql`${properties.status} in ('sold','rented','leased')`, sql`not exists (select 1 from deals d where d.property_id = ${properties.id} and d.voided_at is null)`))
    .orderBy(desc(properties.updatedAt));
}

export async function staffForSplit(db: Db) {
  return db.select({ userId: employees.userId, name: employees.fullName }).from(employees).innerJoin(users, eq(users.id, employees.userId)).where(eq(users.status, "active")).orderBy(asc(employees.fullName));
}

/** A member of staff's own shares. They never see other people's shares, client names or contact details. */
export async function myCommissions(db: Db, userId: string) {
  const rows = await db
    .select({ dealId: deals.id, reference: deals.reference, propertyReference: properties.reference, propertyTitle: properties.title, dealDate: deals.dealDate, currency: deals.currency, commissionMinor: deals.commissionMinor, shareBp: dealSplits.shareBp, voidedAt: deals.voidedAt })
    .from(dealSplits)
    .innerJoin(deals, eq(deals.id, dealSplits.dealId))
    .innerJoin(properties, eq(properties.id, deals.propertyId))
    .where(eq(dealSplits.userId, userId))
    .orderBy(desc(deals.dealDate));
  const out = [];
  for (const r of rows) {
    if (r.voidedAt) continue;
    const t = await dealTotals(db, r.dealId);
    const entitled = shareOf(t.receivedMinor, r.shareBp);
    const paid = t.perUserPaid.get(userId) ?? 0;
    out.push({ reference: r.reference, propertyReference: r.propertyReference, propertyTitle: r.propertyTitle, dealDate: r.dealDate, currency: r.currency, shareBp: r.shareBp, agreedMinor: Math.round((r.commissionMinor * r.shareBp) / 10000), receivedMinor: entitled, paidMinor: paid, owedMinor: entitled - paid });
  }
  return out;
}

export async function listExpenses(db: Db, month?: string) {
  const where = [];
  if (month && MONTH_RE.test(month)) {
    const [y, m] = month.split("-").map(Number);
    where.push(gte(expenses.spentOn, `${month}-01`), lt(expenses.spentOn, m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`));
  }
  return db
    .select({ e: expenses, propertyReference: properties.reference })
    .from(expenses)
    .leftJoin(properties, eq(properties.id, expenses.propertyId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(expenses.spentOn), desc(expenses.createdAt));
}

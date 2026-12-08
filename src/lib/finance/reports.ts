import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { commissionPayments, commissionPayouts, dealSplits, deals, employees, enquiries, expenses, properties, propertyStatusHistory } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/rbac/access";
import { FinanceError, type Actor } from "./service";
import { MONTH_RE } from "./constants";

/** The first day of the month and of the next, as YYYY-MM-DD. Ghana is on UTC all year. */
export function monthBounds(month: string) {
  if (!MONTH_RE.test(month)) throw new FinanceError("Choose a month.");
  const [y, m] = month.split("-").map(Number);
  return { start: `${month}-01`, end: m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01` };
}
export const currentMonth = () => new Date().toISOString().slice(0, 7);

export type CurrencyReport = {
  currency: string;
  dealsClosed: number; dealValueMinor: number; commissionAgreedMinor: number;
  receivedMinor: number; paidOutMinor: number; expensesMinor: number; netMinor: number;
  outstandingMinor: number;
  expensesByCategory: { category: string; amountMinor: number }[];
  byAgent: { name: string; deals: number; agreedMinor: number; paidMinor: number }[];
};

/** Money for one month, kept separate per currency. No exchange rate is ever assumed. */
export async function monthReport(db: Db, month: string): Promise<CurrencyReport[]> {
  const { start, end } = monthBounds(month);
  const get = (m: Map<string, CurrencyReport>, c: string) => {
    let r = m.get(c);
    if (!r) m.set(c, (r = { currency: c, dealsClosed: 0, dealValueMinor: 0, commissionAgreedMinor: 0, receivedMinor: 0, paidOutMinor: 0, expensesMinor: 0, netMinor: 0, outstandingMinor: 0, expensesByCategory: [], byAgent: [] }));
    return r;
  };
  const m = new Map<string, CurrencyReport>();

  const dealRows = await db.select({ id: deals.id, currency: deals.currency, value: deals.valueMinor, commission: deals.commissionMinor }).from(deals).where(and(isNull(deals.voidedAt), gte(deals.dealDate, start), lt(deals.dealDate, end)));
  const agentAcc = new Map<string, Map<string, { name: string; deals: number; agreedMinor: number; paidMinor: number }>>();
  const agent = (cur: string, id: string, name: string) => {
    let a = agentAcc.get(cur); if (!a) agentAcc.set(cur, (a = new Map()));
    let x = a.get(id); if (!x) a.set(id, (x = { name, deals: 0, agreedMinor: 0, paidMinor: 0 }));
    return x;
  };
  for (const d of dealRows) {
    const r = get(m, d.currency);
    r.dealsClosed += 1; r.dealValueMinor += d.value; r.commissionAgreedMinor += d.commission;
    const sp = await db.select({ userId: dealSplits.userId, bp: dealSplits.shareBp, name: employees.fullName }).from(dealSplits).innerJoin(employees, eq(employees.userId, dealSplits.userId)).where(eq(dealSplits.dealId, d.id));
    for (const s of sp) { const a = agent(d.currency, s.userId, s.name); a.deals += 1; a.agreedMinor += Math.round((d.commission * s.bp) / 10000); }
  }

  const pays = await db.select({ currency: deals.currency, t: sql<string>`sum(${commissionPayments.amountMinor})` }).from(commissionPayments).innerJoin(deals, eq(deals.id, commissionPayments.dealId)).where(and(isNull(commissionPayments.voidedAt), gte(commissionPayments.receivedOn, start), lt(commissionPayments.receivedOn, end))).groupBy(deals.currency);
  for (const p of pays) get(m, p.currency).receivedMinor = Number(p.t);

  const outs = await db.select({ currency: deals.currency, userId: commissionPayouts.userId, name: employees.fullName, t: sql<string>`sum(${commissionPayouts.amountMinor})` }).from(commissionPayouts).innerJoin(deals, eq(deals.id, commissionPayouts.dealId)).innerJoin(employees, eq(employees.userId, commissionPayouts.userId)).where(and(isNull(commissionPayouts.voidedAt), gte(commissionPayouts.paidOn, start), lt(commissionPayouts.paidOn, end))).groupBy(deals.currency, commissionPayouts.userId, employees.fullName);
  for (const o of outs) { get(m, o.currency).paidOutMinor += Number(o.t); agent(o.currency, o.userId, o.name).paidMinor += Number(o.t); }

  const exps = await db.select({ currency: expenses.currency, category: expenses.category, t: sql<string>`sum(${expenses.amountMinor})` }).from(expenses).where(and(isNull(expenses.voidedAt), gte(expenses.spentOn, start), lt(expenses.spentOn, end))).groupBy(expenses.currency, expenses.category);
  for (const e of exps) { const r = get(m, e.currency); r.expensesMinor += Number(e.t); r.expensesByCategory.push({ category: e.category, amountMinor: Number(e.t) }); }

  // Still owed to the agency across every live deal, whatever month it closed in.
  const owed = await db.select({ currency: deals.currency, t: sql<string>`sum(${deals.commissionMinor} - coalesce((select sum(p.amount_minor) from commission_payments p where p.deal_id = deals.id and p.voided_at is null), 0))` }).from(deals).where(isNull(deals.voidedAt)).groupBy(deals.currency);
  for (const o of owed) get(m, o.currency).outstandingMinor = Number(o.t);

  for (const r of m.values()) {
    r.netMinor = r.receivedMinor - r.paidOutMinor - r.expensesMinor;
    r.byAgent = [...(agentAcc.get(r.currency)?.values() ?? [])].sort((a, b) => b.agreedMinor - a.agreedMinor);
    r.expensesByCategory.sort((a, b) => b.amountMinor - a.amountMinor);
  }
  return [...m.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

/** Enquiry and listing activity for one month. Counts only what the system really records. There is no page-view tracking. */
export async function pipelineReport(db: Db, month: string) {
  const { start, end } = monthBounds(month);
  const inMonth = and(gte(enquiries.createdAt, new Date(`${start}T00:00:00Z`)), lt(enquiries.createdAt, new Date(`${end}T00:00:00Z`)));
  const bySource = await db.select({ k: enquiries.source, n: sql<number>`count(*)::int` }).from(enquiries).where(inMonth).groupBy(enquiries.source);
  const byStatus = await db.select({ k: enquiries.status, n: sql<number>`count(*)::int` }).from(enquiries).where(inMonth).groupBy(enquiries.status);
  const [rt] = await db
    .select({ median: sql<string | null>`percentile_cont(0.5) within group (order by extract(epoch from (${enquiries.firstResponseAt} - ${enquiries.createdAt})) / 3600)`, answered: sql<number>`count(${enquiries.firstResponseAt})::int` })
    .from(enquiries)
    .where(inMonth);
  const total = byStatus.reduce((a, b) => a + b.n, 0);
  const n = (s: string) => byStatus.find((x) => x.k === s)?.n ?? 0;
  const won = n("won"), lost = n("lost");
  const closed = await db
    .select({ k: propertyStatusHistory.toStatus, n: sql<number>`count(distinct ${propertyStatusHistory.propertyId})::int` })
    .from(propertyStatusHistory)
    .where(and(sql`${propertyStatusHistory.toStatus} in ('sold','rented','leased')`, gte(propertyStatusHistory.changedAt, new Date(`${start}T00:00:00Z`)), lt(propertyStatusHistory.changedAt, new Date(`${end}T00:00:00Z`))))
    .groupBy(propertyStatusHistory.toStatus);
  const listings = await db.select({ status: properties.status, kind: properties.listingType, n: sql<number>`count(*)::int` }).from(properties).groupBy(properties.status, properties.listingType);
  return {
    enquiries: { total, bySource, byStatus, won, lost, spam: n("spam"), stillNew: n("new"), winRate: won + lost > 0 ? won / (won + lost) : null, medianFirstResponseHours: rt?.median == null ? null : Number(rt.median), answered: rt?.answered ?? 0 },
    closedInMonth: closed,
    listings,
  };
}

/* ---------- CSV export ---------- */

/** A cell that starts with = + - @ could run as a formula when opened in a spreadsheet, so it is defused. */
export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csv = (head: string[], rows: unknown[][]) => [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
const major = (minor: number) => (minor / 100).toFixed(2);

export type ExportKind = "deals" | "payments" | "payouts" | "expenses";
export async function exportCsv(db: Db, actor: Actor, kind: ExportKind, month: string): Promise<string> {
  await requirePermission(db, actor, "report.export", "report");
  const { start, end } = monthBounds(month);
  let out: string;
  if (kind === "deals") {
    const rows = await db.select({ d: deals, pr: properties.reference }).from(deals).innerJoin(properties, eq(properties.id, deals.propertyId)).where(and(gte(deals.dealDate, start), lt(deals.dealDate, end))).orderBy(deals.dealDate);
    out = csv(["Deal", "Property", "Type", "Date", "Currency", "Value", "Commission", "Voided"], rows.map(({ d, pr }) => [d.reference, pr, d.kind, d.dealDate, d.currency, major(d.valueMinor), major(d.commissionMinor), d.voidedAt ? "yes" : ""]));
  } else if (kind === "payments") {
    const rows = await db.select({ p: commissionPayments, d: deals.reference, c: deals.currency }).from(commissionPayments).innerJoin(deals, eq(deals.id, commissionPayments.dealId)).where(and(gte(commissionPayments.receivedOn, start), lt(commissionPayments.receivedOn, end))).orderBy(commissionPayments.receivedOn);
    out = csv(["Deal", "Received on", "Currency", "Amount", "Method", "Reference", "Voided"], rows.map(({ p, d, c }) => [d, p.receivedOn, c, major(p.amountMinor), p.method, p.reference, p.voidedAt ? "yes" : ""]));
  } else if (kind === "payouts") {
    const rows = await db.select({ p: commissionPayouts, d: deals.reference, c: deals.currency, n: employees.fullName }).from(commissionPayouts).innerJoin(deals, eq(deals.id, commissionPayouts.dealId)).innerJoin(employees, eq(employees.userId, commissionPayouts.userId)).where(and(gte(commissionPayouts.paidOn, start), lt(commissionPayouts.paidOn, end))).orderBy(commissionPayouts.paidOn);
    out = csv(["Deal", "Paid on", "Paid to", "Currency", "Amount", "Method", "Reference", "Voided"], rows.map(({ p, d, c, n }) => [d, p.paidOn, n, c, major(p.amountMinor), p.method, p.reference, p.voidedAt ? "yes" : ""]));
  } else {
    const rows = await db.select({ e: expenses, pr: properties.reference }).from(expenses).leftJoin(properties, eq(properties.id, expenses.propertyId)).where(and(gte(expenses.spentOn, start), lt(expenses.spentOn, end))).orderBy(expenses.spentOn);
    out = csv(["Date", "Category", "Currency", "Amount", "Description", "Property", "Voided"], rows.map(({ e, pr }) => [e.spentOn, e.category, e.currency, major(e.amountMinor), e.description, pr ?? "", e.voidedAt ? "yes" : ""]));
  }
  await writeAudit(db, { actorUserId: actor.userId, action: "report.exported", entityType: "report", after: { kind, month } });
  return out;
}

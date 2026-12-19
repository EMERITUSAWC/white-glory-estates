import { and, asc, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { commissionPayments, deals, properties } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/rbac/access";
import { FinanceError, type Actor } from "./service";
import { invoiceNumber, type InvoiceData, type ReceiptData } from "./document-pdf";

export { businessDetails, documentMoney, invoiceNumber, invoicePdf, receiptPdf, type InvoiceData, type ReceiptData } from "./document-pdf";

/** Loads what an invoice or receipt shows. Only staff who may see finance can print them, and each print is written to the audit log. */

export async function invoiceData(db: Db, actor: Actor, dealId: string, now = new Date()): Promise<InvoiceData> {
  await requirePermission(db, actor, "finance.view", "finance");
  const [r] = await db
    .select({ deal: deals, propertyReference: properties.reference, propertyTitle: properties.title })
    .from(deals)
    .innerJoin(properties, eq(properties.id, deals.propertyId))
    .where(eq(deals.id, dealId));
  if (!r) throw new FinanceError("That deal was not found.");
  const paid = await db.select({ amount: commissionPayments.amountMinor }).from(commissionPayments).where(and(eq(commissionPayments.dealId, dealId), isNull(commissionPayments.voidedAt)));
  const receivedMinor = paid.reduce((a, p) => a + p.amount, 0);
  const d = r.deal;
  await writeAudit(db, { actorUserId: actor.userId, action: "finance.invoice_printed", entityType: "deal", entityId: d.id });
  return {
    number: invoiceNumber(d.reference),
    issuedOn: now,
    deal: { reference: d.reference, kind: d.kind, clientName: d.clientName, dealDate: d.dealDate, currency: d.currency, valueMinor: d.valueMinor, basis: d.basis, rateBp: d.rateBp, commissionMinor: d.commissionMinor, voided: !!d.voidedAt, voidReason: d.voidReason },
    property: { reference: r.propertyReference, title: r.propertyTitle },
    receivedMinor,
    balanceMinor: d.commissionMinor - receivedMinor,
  };
}

export async function receiptData(db: Db, actor: Actor, paymentId: string, now = new Date()): Promise<ReceiptData> {
  await requirePermission(db, actor, "finance.view", "finance");
  const [r] = await db
    .select({ payment: commissionPayments, deal: deals, propertyReference: properties.reference, propertyTitle: properties.title })
    .from(commissionPayments)
    .innerJoin(deals, eq(deals.id, commissionPayments.dealId))
    .innerJoin(properties, eq(properties.id, deals.propertyId))
    .where(eq(commissionPayments.id, paymentId));
  if (!r) throw new FinanceError("That payment was not found.");
  const all = await db
    .select({ id: commissionPayments.id, amount: commissionPayments.amountMinor, voidedAt: commissionPayments.voidedAt })
    .from(commissionPayments)
    .where(eq(commissionPayments.dealId, r.deal.id))
    .orderBy(asc(commissionPayments.receivedOn), asc(commissionPayments.createdAt), asc(commissionPayments.id));
  let paidToDateMinor = 0;
  for (const p of all) {
    if (!p.voidedAt) paidToDateMinor += p.amount;
    if (p.id === paymentId) break;
  }
  await writeAudit(db, { actorUserId: actor.userId, action: "finance.receipt_printed", entityType: "commission_payment", entityId: paymentId });
  const p = r.payment;
  return {
    number: p.receiptNumber,
    issuedOn: now,
    payment: { amountMinor: p.amountMinor, receivedOn: p.receivedOn, method: p.method, reference: p.reference, voided: !!p.voidedAt, voidReason: p.voidReason },
    deal: { reference: r.deal.reference, clientName: r.deal.clientName, currency: r.deal.currency, commissionMinor: r.deal.commissionMinor, invoiceNumber: invoiceNumber(r.deal.reference) },
    property: { reference: r.propertyReference, title: r.propertyTitle },
    paidToDateMinor,
    balanceAfterMinor: r.deal.commissionMinor - paidToDateMinor,
  };
}


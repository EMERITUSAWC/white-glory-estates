import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog } from "@/db/schema";
import { PermissionDenied } from "@/lib/rbac/access";
import { changeStatus, createProperty } from "@/lib/property/service";
import { recordDeal, recordPayment, voidDeal, voidPayment } from "@/lib/finance/service";
import { businessDetails, documentMoney, invoiceData, invoiceNumber, invoicePdf, receiptData, receiptPdf } from "@/lib/finance/documents";
import { toWinAnsi, wrap } from "@/lib/pdf/simple";
import { addFakePhoto, makeEmployee } from "./helpers";

const tag = `iv${Math.random().toString(36).slice(2, 8)}`;
const day = () => new Date().toISOString().slice(0, 10);
let admin: { userId: string }, fin: { userId: string }, sales: { userId: string }, marketing: { userId: string };

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
  fin = { userId: (await makeEmployee("finance")).id };
  sales = { userId: (await makeEmployee("sales_lettings")).id };
  marketing = { userId: (await makeEmployee("marketing")).id };
});

async function deal() {
  const p = await createProperty(db, admin, {
    title: `${tag} house ${Math.random()}`, description: `A bright family house in a quiet street with a garden and easy road access. ${tag}`,
    category: "residential", propertyType: "house", listingType: "sale", priceMinor: 100_000_000, region: "Greater Accra", city: "Tema",
  });
  await addFakePhoto(p.id, admin.userId);
  await changeStatus(db, admin, p.id, { to: "available" });
  await changeStatus(db, admin, p.id, { to: "sold", transactionDate: day(), agentUserId: sales.userId });
  return recordDeal(db, fin, { propertyId: p.id, clientName: "Kofi Ɔsei", valueMinor: 100_000_000, dealDate: day(), basis: "percent", rateBp: 500, splits: [{ userId: sales.userId, shareBp: 10000 }] } as never);
}

/** The PDF's text, as the reader would see it. Content is not compressed, so the drawn strings can be read straight out of the file. */
const text = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

/** Checks the file is a well-formed PDF: the cross-reference table points at every object. */
function wellFormed(bytes: Uint8Array) {
  const s = text(bytes);
  expect(s.startsWith("%PDF-1.4")).toBe(true);
  expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
  const xref = Number(s.match(/startxref\n(\d+)/)![1]);
  expect(s.slice(xref, xref + 4)).toBe("xref");
  const offsets = [...s.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  expect(offsets.length).toBeGreaterThan(4);
  offsets.forEach((o, i) => expect(s.slice(o).startsWith(`${i + 1} 0 obj`)).toBe(true));
}

describe("the PDF writer", () => {
  it("draws Ghanaian letters as their nearest plain letter and keeps accents it can draw", () => {
    expect(String.fromCharCode(...toWinAnsi("Ɔsei Mɛnsah, café, €5"))).toBe("Osei Mensah, caf\xe9, \x805");
  });
  it("wraps long text to the width given", () => {
    expect(wrap("one two three four", 40, 10)).toEqual(["one two", "three", "four"]);
  });
  it("shows money with the currency code, because the built-in fonts have no cedi sign", () => {
    expect(documentMoney(12_500_000, "GHS", "en-GB")).toBe("GHS 125,000.00");
    expect(documentMoney(500_000, "XOF", "en-GB")).toBe("XOF 5,000");
  });
  it("reads company details from the environment and leaves out empty ones", () => {
    const b = businessDetails({ BUSINESS_ADDRESS: "  12 Liberation Road,\n Accra ", BUSINESS_TIN: "C0000000000" });
    expect(b.address).toBe("12 Liberation Road, Accra");
    expect(b.phone).toBe("");
    expect(b.tin).toBe("C0000000000");
  });
});

describe("invoices", () => {
  it("numbers the invoice from the deal and shows what is still owed", async () => {
    const d = await deal();
    await recordPayment(db, fin, { dealId: d.id, amountMinor: 2_000_000, receivedOn: day(), method: "cash" });
    const inv = await invoiceData(db, fin, d.id);
    expect(inv.number).toBe(invoiceNumber(d.reference));
    expect(inv.number).toMatch(/^INV-\d{6}$/);
    expect(inv.receivedMinor).toBe(2_000_000);
    expect(inv.balanceMinor).toBe(3_000_000);
    const pdf = invoicePdf(inv);
    wellFormed(pdf);
    expect(text(pdf)).toContain(inv.number);
    expect(text(pdf)).toContain("Kofi Osei");
    expect(text(pdf)).toContain("GHS 30,000.00");
  });

  it("marks a voided deal's invoice as void", async () => {
    const d = await deal();
    await voidDeal(db, fin, d.id, "Recorded against the wrong property");
    expect(text(invoicePdf(await invoiceData(db, fin, d.id)))).toContain("VOID");
  });

  it("is only for staff who may see finance, and each print is logged", async () => {
    const d = await deal();
    await expect(invoiceData(db, marketing, d.id)).rejects.toBeInstanceOf(PermissionDenied);
    await invoiceData(db, fin, d.id);
    const logged = await db.select().from(auditLog).where(and(eq(auditLog.action, "finance.invoice_printed"), eq(auditLog.entityId, d.id)));
    expect(logged.length).toBe(1);
  });
});

describe("receipts", () => {
  it("gives every payment its own receipt number, and a running balance", async () => {
    const d = await deal();
    const first = await recordPayment(db, fin, { dealId: d.id, amountMinor: 1_000_000, receivedOn: day(), method: "mobile_money", reference: "MOMO 1" });
    const second = await recordPayment(db, fin, { dealId: d.id, amountMinor: 1_500_000, receivedOn: day(), method: "bank_transfer" });
    const a = await receiptData(db, fin, first.id);
    const b = await receiptData(db, fin, second.id);
    expect(a.number).toMatch(/^RCT-\d{6}$/);
    expect(a.number).not.toBe(b.number);
    expect(a.balanceAfterMinor).toBe(4_000_000);
    expect(b.paidToDateMinor).toBe(2_500_000);
    expect(b.balanceAfterMinor).toBe(2_500_000);
    const pdf = receiptPdf(a);
    wellFormed(pdf);
    expect(text(pdf)).toContain(a.number);
    expect(text(pdf)).toContain("Mobile money");
  });

  it("leaves voided payments out of the balance and marks their receipt as void", async () => {
    const d = await deal();
    const wrong = await recordPayment(db, fin, { dealId: d.id, amountMinor: 1_000_000, receivedOn: day(), method: "cash" });
    await voidPayment(db, fin, wrong.id, "Typed the wrong amount");
    const right = await recordPayment(db, fin, { dealId: d.id, amountMinor: 1_200_000, receivedOn: day(), method: "cash" });
    const r = await receiptData(db, fin, right.id);
    expect(r.paidToDateMinor).toBe(1_200_000);
    const voided = await receiptData(db, fin, wrong.id);
    expect(voided.payment.voided).toBe(true);
    expect(text(receiptPdf(voided))).toContain("VOID");
  });

  it("is refused to staff who may not see finance", async () => {
    const d = await deal();
    const p = await recordPayment(db, fin, { dealId: d.id, amountMinor: 1_000_000, receivedOn: day(), method: "cash" });
    await expect(receiptData(db, marketing, p.id)).rejects.toBeInstanceOf(PermissionDenied);
  });
});

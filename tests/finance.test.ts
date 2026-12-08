import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, commissionPayments, deals, dealSplits, expenses } from "@/db/schema";
import { PermissionDenied } from "@/lib/rbac/access";
import { changeStatus, createProperty } from "@/lib/property/service";
import {
  FinanceError, commissionFor, dealDetail, listDeals, myCommissions, propertiesNeedingDeal, recordDeal, recordExpense, recordPayment, recordPayout, shareOf,
  voidDeal, voidExpense, voidPayment, voidPayout, listExpenses,
} from "@/lib/finance/service";
import { currentMonth, csvCell, exportCsv, monthReport, pipelineReport } from "@/lib/finance/reports";
import { formatMoney, parseMoney, parsePercentToBp } from "@/lib/finance/constants";
import { addFakePhoto, makeEmployee } from "./helpers";

const tag = `fi${Math.random().toString(36).slice(2, 8)}`;
const base: Parameters<typeof createProperty>[2] = {
  title: `${tag} house`, description: `A bright family house in a quiet street with a garden, good water supply and easy road access. ${tag}`,
  category: "residential", propertyType: "house", listingType: "sale", priceMinor: 100_000_000, region: "Greater Accra", city: "Tema",
};
const day = () => new Date().toISOString().slice(0, 10);
async function refused(p: PromiseLike<unknown>, re: RegExp) {
  let msg = "";
  try { await p; } catch (e) { const x = e as { message?: string; cause?: { message?: string } }; msg = `${x.message ?? ""} ${x.cause?.message ?? ""}`; }
  expect(msg).toMatch(re);
}

let admin: { userId: string }, fin: { userId: string }, sales: { userId: string }, sales2: { userId: string }, marketing: { userId: string }, gm: { userId: string };

async function soldProperty(over: Partial<typeof base> = {}, to: "sold" | "rented" | "leased" = "sold") {
  const p = await createProperty(db, admin, { ...base, title: `${tag} ${Math.random()}`, ...over });
  await addFakePhoto(p.id, admin.userId);
  await changeStatus(db, admin, p.id, { to: "available" });
  await changeStatus(db, admin, p.id, { to, transactionDate: day(), agentUserId: sales.userId });
  return p;
}
const dealFor = (propertyId: string, over: Record<string, unknown> = {}) =>
  recordDeal(db, fin, { propertyId, clientName: "Ama Owusu", valueMinor: 100_000_000, dealDate: day(), basis: "percent", rateBp: 500, splits: [{ userId: sales.userId, shareBp: 6000 }, { userId: sales2.userId, shareBp: 4000 }], ...over } as never);

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
  fin = { userId: (await makeEmployee("finance")).id };
  sales = { userId: (await makeEmployee("sales_lettings")).id };
  sales2 = { userId: (await makeEmployee("sales_lettings")).id };
  marketing = { userId: (await makeEmployee("marketing")).id };
  gm = { userId: (await makeEmployee("general_management")).id };
});

describe("money maths", () => {
  it("works out commission and shares without losing a pesewa", () => {
    expect(commissionFor("percent", 100_000_000, 500)).toBe(5_000_000);
    expect(commissionFor("percent", 333_33, 250)).toBe(833);
    expect(commissionFor("fixed", 1, null, 12345)).toBe(12345);
    expect(shareOf(1001, 3333) + shareOf(1001, 3333) + shareOf(1001, 3334)).toBeLessThanOrEqual(1001);
  });
  it("reads and writes money safely", () => {
    expect(parseMoney("GH₵1,250.50")).toBe(125050);
    expect(parseMoney("1250")).toBe(125000);
    for (const bad of ["", "0", "-5", "12.345", "abc", "1e9", "99999999999999999"]) expect(parseMoney(bad)).toBeNull();
    expect(parsePercentToBp("5%")).toBe(500);
    expect(parsePercentToBp("2.5")).toBe(250);
    expect(parsePercentToBp("0")).toBeNull();
    expect(parsePercentToBp("101")).toBeNull();
    expect(formatMoney(125050, "GHS")).toBe("GH₵1,250.50");
    expect(formatMoney(5, "USD")).toBe("US$0.05");
  });
  it("defuses spreadsheet formulas in CSV cells", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("plain, with comma")).toBe("\"plain, with comma\"");
  });
});

describe("recording a deal", () => {
  it("needs finance.manage", async () => {
    const p = await soldProperty();
    for (const who of [marketing, gm]) await expect(recordDeal(db, who, { propertyId: p.id, clientName: "Ama Owusu", valueMinor: 1000, dealDate: day(), basis: "fixed", fixedMinor: 100, splits: [{ userId: sales.userId, shareBp: 10000 }] })).rejects.toBeInstanceOf(PermissionDenied);
    await expect(recordDeal(db, sales, { propertyId: p.id, clientName: "Ama Owusu", valueMinor: 1000, dealDate: day(), basis: "fixed", fixedMinor: 100, splits: [{ userId: sales.userId, shareBp: 10000 }] })).rejects.toBeInstanceOf(PermissionDenied);
    const [denied] = await db.select().from(auditLog).where(and(eq(auditLog.action, "denied:finance.manage"), eq(auditLog.actorUserId, sales.userId))).limit(1);
    expect(denied.outcome).toBe("refused");
  });
  it("records the commission, splits and an audit entry", async () => {
    const p = await soldProperty();
    const r = await dealFor(p.id);
    expect(r.commissionMinor).toBe(5_000_000);
    const d = await dealDetail(db, r.id);
    expect(d!.deal.kind).toBe("sale");
    expect(d!.deal.currency).toBe("GHS");
    expect(d!.splits.map((s) => s.agreedMinor).sort()).toEqual([2_000_000, 3_000_000]);
    expect(d!.outstandingMinor).toBe(5_000_000);
    const [a] = await db.select().from(auditLog).where(and(eq(auditLog.action, "deal.recorded"), eq(auditLog.entityId, r.id)));
    expect(a).toBeTruthy();
  });
  it("only for sold, rented or leased properties", async () => {
    const p = await createProperty(db, admin, { ...base, title: `${tag} open` });
    await expect(dealFor(p.id)).rejects.toThrow(/sold, rented or leased/);
  });
  it("takes the kind from the property and one live deal per property", async () => {
    const rent = await soldProperty({ listingType: "rent", rentPeriod: "month", priceMinor: 500_000 }, "rented");
    const r = await dealFor(rent.id, { valueMinor: 500_000, basis: "fixed", rateBp: null, fixedMinor: 250_000 });
    expect((await dealDetail(db, r.id))!.deal.kind).toBe("rent");
    await expect(dealFor(rent.id, { valueMinor: 500_000, basis: "fixed", rateBp: null, fixedMinor: 1 })).rejects.toThrow(/already has a deal/);
  });
  it("checks the split and the numbers", async () => {
    const p = await soldProperty();
    await expect(dealFor(p.id, { splits: [{ userId: sales.userId, shareBp: 5000 }] })).rejects.toThrow(/exactly 100%/);
    await expect(dealFor(p.id, { splits: [{ userId: sales.userId, shareBp: 5000 }, { userId: sales.userId, shareBp: 5000 }] })).rejects.toThrow(/only once/);
    await expect(dealFor(p.id, { splits: [{ userId: "00000000-0000-4000-8000-000000000000", shareBp: 10000 }] })).rejects.toThrow(/active member of staff/);
    await expect(dealFor(p.id, { basis: "fixed", rateBp: null, fixedMinor: 200_000_000 })).rejects.toThrow(/more than the value/);
    await expect(dealFor(p.id, { basis: "percent", rateBp: null })).rejects.toThrow(/rate/);
    await expect(dealFor(p.id, { dealDate: "2999-01-01" })).rejects.toThrow(/future/);
    await expect(dealFor(p.id, { clientName: "A" })).rejects.toBeInstanceOf(FinanceError);
    await expect(dealFor(p.id, { valueMinor: -5 })).rejects.toBeInstanceOf(FinanceError);
  });
  it("lists properties that still need a deal", async () => {
    const p = await soldProperty();
    expect((await propertiesNeedingDeal(db)).some((x) => x.id === p.id)).toBe(true);
    await dealFor(p.id);
    expect((await propertiesNeedingDeal(db)).some((x) => x.id === p.id)).toBe(false);
  });
});

describe("money in and money out", () => {
  let dealId: string;
  beforeAll(async () => { dealId = (await dealFor((await soldProperty()).id)).id; });

  it("takes payments up to the commission and no more", async () => {
    await recordPayment(db, fin, { dealId, amountMinor: 2_000_000, receivedOn: day(), method: "bank_transfer", reference: "TT-1" });
    await expect(recordPayment(db, fin, { dealId, amountMinor: 3_000_001, receivedOn: day(), method: "cash" })).rejects.toThrow(/Only GH₵30,000.00 is still owed/);
    await expect(recordPayment(db, sales, { dealId, amountMinor: 100, receivedOn: day(), method: "cash" })).rejects.toBeInstanceOf(PermissionDenied);
    await expect(recordPayment(db, fin, { dealId, amountMinor: 0, receivedOn: day(), method: "cash" })).rejects.toBeInstanceOf(FinanceError);
    await expect(recordPayment(db, fin, { dealId, amountMinor: 100, receivedOn: "2999-01-01", method: "cash" })).rejects.toThrow(/future/);
    const d = await dealDetail(db, dealId);
    expect(d!.receivedMinor).toBe(2_000_000);
    expect(d!.outstandingMinor).toBe(3_000_000);
  });
  it("pays staff only from money actually received", async () => {
    // received 2,000,000: sales is entitled to 60% = 1,200,000
    await expect(recordPayout(db, fin, { dealId, userId: sales.userId, amountMinor: 1_200_001, paidOn: day(), method: "cash" })).rejects.toThrow(/Only GH₵12,000.00 can be paid/);
    await recordPayout(db, fin, { dealId, userId: sales.userId, amountMinor: 1_200_000, paidOn: day(), method: "mobile_money" });
    await expect(recordPayout(db, fin, { dealId, userId: sales.userId, amountMinor: 1, paidOn: day(), method: "cash" })).rejects.toThrow(/Nothing is owed/);
    await expect(recordPayout(db, fin, { dealId, userId: marketing.userId, amountMinor: 1, paidOn: day(), method: "cash" })).rejects.toThrow(/no share/);
    await expect(recordPayout(db, sales, { dealId, userId: sales.userId, amountMinor: 1, paidOn: day(), method: "cash" })).rejects.toBeInstanceOf(PermissionDenied);
  });
  it("will not void a payment whose money was already paid out", async () => {
    const [pay] = await db.select().from(commissionPayments).where(eq(commissionPayments.dealId, dealId));
    await expect(voidPayment(db, fin, pay.id, "entered twice")).rejects.toThrow(/already been paid out/);
    await expect(voidDeal(db, fin, dealId, "wrong client")).rejects.toThrow(/money recorded/);
  });
  it("voids a payout, then the payment, then the deal, each with a reason, and keeps every row", async () => {
    const d = await dealDetail(db, dealId);
    await expect(voidPayout(db, fin, d!.payouts[0].id, "")).rejects.toThrow(/reason/);
    await voidPayout(db, fin, d!.payouts[0].id, "paid to the wrong person");
    await voidPayment(db, fin, d!.payments[0].id, "client reversed the transfer");
    await voidDeal(db, fin, dealId, "client withdrew");
    const after = await dealDetail(db, dealId);
    expect(after!.payments).toHaveLength(1);
    expect(after!.payments[0].voidReason).toBe("client reversed the transfer");
    expect(after!.deal.voidReason).toBe("client withdrew");
    expect(after!.receivedMinor).toBe(0);
    await expect(recordPayment(db, fin, { dealId, amountMinor: 100, receivedOn: day(), method: "cash" })).rejects.toThrow(/voided/);
    await expect(voidPayment(db, fin, d!.payments[0].id, "again")).rejects.toThrow(/already voided/);
  });
  it("lets a property be re-recorded after its deal is voided", async () => {
    const p = await soldProperty();
    const a = await dealFor(p.id);
    await voidDeal(db, fin, a.id, "wrong value");
    const b = await dealFor(p.id, { valueMinor: 90_000_000 });
    expect(b.id).not.toBe(a.id);
  });
  it("handles two payments at the same moment without overpaying", async () => {
    const id = (await dealFor((await soldProperty()).id)).id;
    const results = await Promise.allSettled([1, 2, 3].map(() => recordPayment(db, fin, { dealId: id, amountMinor: 2_500_000, receivedOn: day(), method: "cash" })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect((await dealDetail(db, id))!.outstandingMinor).toBe(0);
  });
});

describe("the database itself protects money records", () => {
  it("cannot delete or edit a deal, payment or split", async () => {
    const id = (await dealFor((await soldProperty()).id)).id;
    await recordPayment(db, fin, { dealId: id, amountMinor: 1000, receivedOn: day(), method: "cash" });
    await refused(db.delete(deals).where(eq(deals.id, id)), /permanent/);
    await refused(db.update(deals).set({ commissionMinor: 1 }).where(eq(deals.id, id)), /cannot be edited/);
    await refused(db.update(commissionPayments).set({ amountMinor: 1 }).where(eq(commissionPayments.dealId, id)), /cannot be edited/);
    await refused(db.delete(commissionPayments).where(eq(commissionPayments.dealId, id)), /permanent/);
    await refused(db.update(dealSplits).set({ shareBp: 1 }).where(eq(dealSplits.dealId, id)), /void the deal/);
    await refused(db.delete(dealSplits).where(eq(dealSplits.dealId, id)), /void the deal/);
  });
  it("cannot un-void a record or void it without a reason", async () => {
    const e = await recordExpense(db, fin, { category: "marketing", amountMinor: 5000, spentOn: day(), description: "Flyers" });
    await refused(db.update(expenses).set({ voidedAt: new Date() }).where(eq(expenses.id, e.id)), /void_complete|violates check/);
    await voidExpense(db, fin, e.id, "duplicate entry");
    await refused(db.update(expenses).set({ voidedAt: null, voidedBy: null, voidReason: null }).where(eq(expenses.id, e.id)), /already voided/);
    await refused(db.delete(expenses).where(eq(expenses.id, e.id)), /permanent/);
  });
  it("refuses a deal with a wrong rate or negative money even if the service is bypassed", async () => {
    const p = await soldProperty();
    await refused(db.insert(deals).values({ propertyId: p.id, kind: "sale", clientName: "X Y", valueMinor: 100, currency: "GHS", dealDate: day(), basis: "percent", rateBp: null, commissionMinor: 5, recordedBy: fin.userId }), /percent_has_rate|violates check/);
    await refused(db.insert(deals).values({ propertyId: p.id, kind: "sale", clientName: "X Y", valueMinor: -1, currency: "GHS", dealDate: day(), basis: "fixed", commissionMinor: 5, recordedBy: fin.userId }), /value_positive|violates check/);
  });
});

describe("expenses", () => {
  it("records, lists and voids", async () => {
    const e = await recordExpense(db, fin, { category: "photography", amountMinor: 25000, spentOn: day(), description: `${tag} photographer visit` });
    expect((await listExpenses(db, currentMonth())).some((x) => x.e.id === e.id)).toBe(true);
    await expect(recordExpense(db, sales, { category: "other", amountMinor: 100, spentOn: day(), description: "nope" })).rejects.toBeInstanceOf(PermissionDenied);
    await expect(recordExpense(db, fin, { category: "other", amountMinor: 100, spentOn: day(), description: " " })).rejects.toBeInstanceOf(FinanceError);
    await expect(recordExpense(db, fin, { category: "other", amountMinor: 100, spentOn: "2999-01-01", description: "future" })).rejects.toThrow(/future/);
    await voidExpense(db, fin, e.id, "wrong month");
    await expect(voidExpense(db, fin, e.id, "again")).rejects.toThrow(/already voided/);
  });
});

describe("a member of staff's own commissions", () => {
  it("shows only their own share and no client details", async () => {
    const p = await soldProperty({ title: `${tag} own commission house` });
    const d = await dealFor(p.id);
    await recordPayment(db, fin, { dealId: d.id, amountMinor: 1_000_000, receivedOn: day(), method: "cash" });
    const mine = await myCommissions(db, sales2.userId);
    const row = mine.find((r) => r.reference === d.reference)!;
    expect(row.shareBp).toBe(4000);
    expect(row.agreedMinor).toBe(2_000_000);
    expect(row.receivedMinor).toBe(400_000);
    expect(row.owedMinor).toBe(400_000);
    expect(JSON.stringify(row)).not.toContain("Ama Owusu");
    expect((await myCommissions(db, marketing.userId)).some((r) => r.reference === d.reference)).toBe(false);
  });
});

describe("reports", () => {
  it("adds up the month per currency and excludes voided records", async () => {
    const before = (await monthReport(db, currentMonth())).find((c) => c.currency === "GHS");
    const d = await dealFor((await soldProperty()).id);
    await recordPayment(db, fin, { dealId: d.id, amountMinor: 1_000_000, receivedOn: day(), method: "cash" });
    await recordPayout(db, fin, { dealId: d.id, userId: sales.userId, amountMinor: 100_000, paidOn: day(), method: "cash" });
    const e = await recordExpense(db, fin, { category: "transport", amountMinor: 20_000, spentOn: day(), description: `${tag} fuel` });
    const e2 = await recordExpense(db, fin, { category: "transport", amountMinor: 999_999, spentOn: day(), description: `${tag} mistake` });
    await voidExpense(db, fin, e2.id, "typed wrong");
    const after = (await monthReport(db, currentMonth())).find((c) => c.currency === "GHS")!;
    const b = before ?? { dealsClosed: 0, commissionAgreedMinor: 0, receivedMinor: 0, paidOutMinor: 0, expensesMinor: 0, netMinor: 0, outstandingMinor: 0 };
    expect(after.dealsClosed - b.dealsClosed).toBe(1);
    expect(after.commissionAgreedMinor - b.commissionAgreedMinor).toBe(5_000_000);
    expect(after.receivedMinor - b.receivedMinor).toBe(1_000_000);
    expect(after.paidOutMinor - b.paidOutMinor).toBe(100_000);
    expect(after.expensesMinor - b.expensesMinor).toBe(20_000);
    expect(after.netMinor - b.netMinor).toBe(1_000_000 - 100_000 - 20_000);
    expect(after.outstandingMinor - b.outstandingMinor).toBe(4_000_000);
    expect(e.id).toBeTruthy();
  });
  it("rejects a bad month", async () => {
    await expect(monthReport(db, "2026-13")).rejects.toBeInstanceOf(FinanceError);
    await expect(monthReport(db, "last month")).rejects.toBeInstanceOf(FinanceError);
  });
  it("lists deals by what is still owed", async () => {
    const all = await listDeals(db, { filter: "all" });
    const out = await listDeals(db, { filter: "outstanding" });
    expect(out.every((r) => r.outstandingMinor > 0 && !r.voided)).toBe(true);
    expect(all.length).toBeGreaterThanOrEqual(out.length);
    expect((await listDeals(db, { month: "1999-01" })).length).toBe(0);
  });
  it("reports enquiry and listing activity from real records", async () => {
    const r = await pipelineReport(db, currentMonth());
    expect(r.enquiries.total).toBeGreaterThanOrEqual(0);
    expect(r.closedInMonth.reduce((a, b) => a + b.n, 0)).toBeGreaterThan(0);
    expect(r.listings.length).toBeGreaterThan(0);
  });
});

describe("exports", () => {
  it("needs report.export and is written to the audit log", async () => {
    await expect(exportCsv(db, sales, "deals", currentMonth())).rejects.toBeInstanceOf(PermissionDenied);
    const text = await exportCsv(db, fin, "deals", currentMonth());
    expect(text.split("\r\n")[0]).toBe("Deal,Property,Type,Date,Currency,Value,Commission,Voided");
    expect(text).toMatch(/DEAL-\d{6}/);
    for (const k of ["payments", "payouts", "expenses"] as const) expect((await exportCsv(db, fin, k, currentMonth())).length).toBeGreaterThan(10);
    const [a] = await db.select().from(auditLog).where(and(eq(auditLog.action, "report.exported"), eq(auditLog.actorUserId, fin.userId))).limit(1);
    expect(a).toBeTruthy();
    await expect(exportCsv(db, fin, "deals", "nope")).rejects.toBeInstanceOf(FinanceError);
  });
});

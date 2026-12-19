import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { PermissionDenied } from "@/lib/rbac/access";
import { changeStatus, createProperty } from "@/lib/property/service";
import { addDays, addMonths, createTenancy, endTenancy, endingSoonCount, listTenancies, paidUntil, recordRentPayment, renewTenancy, TenancyError, voidRentPayment } from "@/lib/tenancy/service";
import { addFakePhoto, makeEmployee } from "./helpers";

const tag = `tn${Math.random().toString(36).slice(2, 8)}`;
const today = new Date().toISOString().slice(0, 10);
let admin: { userId: string }, fin: { userId: string }, marketing: { userId: string }, sales: { userId: string };

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
  fin = { userId: (await makeEmployee("finance")).id };
  marketing = { userId: (await makeEmployee("marketing")).id };
  sales = { userId: (await makeEmployee("sales_lettings")).id };
});

async function letProperty() {
  const p = await createProperty(db, admin, {
    title: `${tag} flat ${Math.random()}`, description: `A bright two-bedroom flat with a balcony, water storage and secure parking. ${tag}`,
    category: "residential", propertyType: "flat", listingType: "rent", priceMinor: 500_000, rentPeriod: "month", region: "Greater Accra", city: "Accra",
  });
  await addFakePhoto(p.id, admin.userId);
  await changeStatus(db, admin, p.id, { to: "available" });
  await changeStatus(db, admin, p.id, { to: "rented", transactionDate: today, agentUserId: sales.userId });
  return p;
}
const base = (propertyId: string, over: Record<string, unknown> = {}) => ({
  propertyId, tenantName: "Akosua Mensah", tenantPhone: "024 123 4567", startDate: today, endDate: addDays(today, 365),
  rentMinor: 500_000, currency: "GHS" as const, rentPeriod: "month" as const, advanceMonths: 12, ...over,
});

describe("tenancies", () => {
  it("records a tenancy with a reference and a normalised phone", async () => {
    const p = await letProperty();
    const t = await createTenancy(db, fin, base(p.id));
    expect(t.reference).toMatch(/^TEN-\d{6}$/);
    expect(t.tenantPhone).toBe("+233241234567");
    expect(t.status).toBe("active");
  });

  it("refuses an end date before the start, and dates that overlap another active tenancy", async () => {
    const p = await letProperty();
    await expect(createTenancy(db, fin, base(p.id, { endDate: addDays(today, -1) }))).rejects.toThrow(/end date must be after/);
    await createTenancy(db, fin, base(p.id));
    await expect(createTenancy(db, fin, base(p.id, { startDate: addDays(today, 100), endDate: addDays(today, 400) }))).rejects.toThrow(/overlap/);
  });

  it("is only for staff who handle money", async () => {
    const p = await letProperty();
    await expect(createTenancy(db, marketing, base(p.id))).rejects.toBeInstanceOf(PermissionDenied);
    await expect(listTenancies(db, marketing, { today })).rejects.toBeInstanceOf(PermissionDenied);
  });

  it("lists tenancies ending soon, soonest first, with the days left", async () => {
    const p1 = await letProperty();
    const p2 = await letProperty();
    const late = await createTenancy(db, fin, base(p1.id, { startDate: addDays(today, -300), endDate: addDays(today, 60) }));
    const soon = await createTenancy(db, fin, base(p2.id, { startDate: addDays(today, -300), endDate: addDays(today, 10) }));
    const rows = (await listTenancies(db, fin, { filter: "ending", today })).filter((r) => [late.id, soon.id].includes(r.id));
    expect(rows.map((r) => r.id)).toEqual([soon.id, late.id]);
    expect(rows[0].daysLeft).toBe(10);
    expect(rows[0].endingSoon).toBe(true);
    expect(await endingSoonCount(db, today)).toBeGreaterThanOrEqual(2);
  });

  it("renews into a new tenancy that starts the day after the old one ends", async () => {
    const p = await letProperty();
    const old = await createTenancy(db, fin, base(p.id, { startDate: addDays(today, -350), endDate: addDays(today, 15) }));
    const next = await renewTenancy(db, fin, old.id, { endDate: addDays(today, 380), rentMinor: 550_000, advanceMonths: 6 });
    expect(next.startDate).toBe(addDays(today, 16));
    expect(next.renewedFrom).toBe(old.id);
    expect(next.rentMinor).toBe(550_000);
    const all = await listTenancies(db, fin, { filter: "all", today });
    expect(all.find((r) => r.id === old.id)?.status).toBe("renewed");
    await expect(renewTenancy(db, fin, old.id, { endDate: addDays(today, 800), rentMinor: 1 })).rejects.toBeInstanceOf(TenancyError);
  });

  it("ends a tenancy once, with a reason, and keeps the record", async () => {
    const p = await letProperty();
    const t = await createTenancy(db, fin, base(p.id));
    await expect(endTenancy(db, fin, t.id, { endedOn: today, reason: "" })).rejects.toThrow(/why/);
    const ended = await endTenancy(db, fin, t.id, { endedOn: today, reason: "Tenant moved abroad" });
    expect(ended.status).toBe("ended");
    await expect(endTenancy(db, fin, t.id, { endedOn: today, reason: "Again" })).rejects.toThrow(/already ended/);
    await expect(db.execute(sql`DELETE FROM tenancies WHERE id = ${t.id}`)).rejects.toThrow();
  });
});

describe("rent tracking", () => {
  it("adds months the way a calendar does", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-11-15", 3)).toBe("2027-02-15");
    expect(paidUntil("2026-01-01", 6, 2)).toBe("2026-09-01");
  });

  it("shows rent due soon, moves it on when rent is recorded, and back when a payment is voided", async () => {
    const p = await letProperty();
    const start = addMonths(today, -6);
    const t = await createTenancy(db, fin, base(p.id, { startDate: start, endDate: addMonths(start, 24), advanceMonths: 6 }));
    let row = (await listTenancies(db, fin, { filter: "rent-due", today })).find((r) => r.id === t.id);
    expect(row?.paidUntil).toBe(addMonths(start, 6));
    expect(row?.rentDueSoon).toBe(true);
    const pay = await recordRentPayment(db, fin, t.id, { amountMinor: 1_500_000, monthsCovered: 3, receivedOn: today, method: "mobile_money" }, today);
    row = (await listTenancies(db, fin, { filter: "active", today })).find((r) => r.id === t.id);
    expect(row?.paidUntil).toBe(addMonths(start, 9));
    expect((await listTenancies(db, fin, { filter: "rent-due", today })).some((r) => r.id === t.id)).toBe(false);
    await voidRentPayment(db, fin, pay.id, "Typed against the wrong tenant");
    row = (await listTenancies(db, fin, { filter: "active", today })).find((r) => r.id === t.id);
    expect(row?.paidUntil).toBe(addMonths(start, 6));
  });

  it("refuses rent in the future, past the tenancy's end, or on an ended tenancy, and keeps every payment", async () => {
    const p = await letProperty();
    const t = await createTenancy(db, fin, base(p.id, { endDate: addMonths(today, 12), advanceMonths: 12 }));
    await expect(recordRentPayment(db, fin, t.id, { amountMinor: 100, monthsCovered: 1, receivedOn: addDays(today, 1), method: "cash" }, today)).rejects.toThrow(/future/);
    await expect(recordRentPayment(db, fin, t.id, { amountMinor: 100, monthsCovered: 6, receivedOn: today, method: "cash" }, today)).rejects.toThrow(/past the end/);
    const pay = await recordRentPayment(db, fin, t.id, { amountMinor: 100, monthsCovered: 1, receivedOn: today, method: "cash" }, today);
    await expect(db.execute(sql`DELETE FROM tenancy_payments WHERE id = ${pay.id}`)).rejects.toThrow();
    await expect(db.execute(sql`UPDATE tenancy_payments SET amount_minor = 5 WHERE id = ${pay.id}`)).rejects.toThrow();
    await endTenancy(db, fin, t.id, { endedOn: today, reason: "Tenant left early" });
    await expect(recordRentPayment(db, fin, t.id, { amountMinor: 100, monthsCovered: 1, receivedOn: today, method: "cash" }, today)).rejects.toThrow(/active tenancy/);
    await expect(recordRentPayment(db, marketing, t.id, { amountMinor: 100, monthsCovered: 1, receivedOn: today, method: "cash" }, today)).rejects.toBeInstanceOf(PermissionDenied);
  });
});

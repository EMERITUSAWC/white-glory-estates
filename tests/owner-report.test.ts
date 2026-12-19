import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { PermissionDenied } from "@/lib/rbac/access";
import { changeStatus, createProperty } from "@/lib/property/service";
import { createStaffEnquiry, scheduleAppointment, changeEnquiryStatus } from "@/lib/enquiry/service";
import { ownerReportData, ownerReportPdf } from "@/lib/property/owner-report";
import { addFakePhoto, makeEmployee } from "./helpers";

const tag = `or${Math.random().toString(36).slice(2, 8)}`;
let admin: { userId: string }, crm: { userId: string }, finance: { userId: string };

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
  crm = { userId: (await makeEmployee("customer_relations")).id };
  finance = { userId: (await makeEmployee("finance")).id };
});

describe("owner listing report", () => {
  it("counts days listed, enquiries (without spam) and viewings, and names nobody", async () => {
    const p = await createProperty(db, admin, {
      title: `${tag} three-bedroom house`, description: `A bright family house in a quiet street with a garden and easy road access. ${tag}`,
      category: "residential", propertyType: "house", listingType: "sale", priceMinor: 90_000_000, region: "Greater Accra", city: "Tema",
    });
    await addFakePhoto(p.id, admin.userId);
    await changeStatus(db, admin, p.id, { to: "available" });
    const make = (name: string, phone: string) => createStaffEnquiry(db, admin, { propertyReference: p.reference, name, phone, source: "phone" } as never);
    const a = await make("Kwame Asante", "0241234567");
    await make("Efua Owusu", "0241234568");
    const spam = await make("Spam Sender", "0241234569");
    await changeEnquiryStatus(db, admin, spam.id, "spam");
    await scheduleAppointment(db, admin, a.id, { scheduledAt: new Date(Date.now() + 2 * 86400_000), agentUserId: admin.userId });

    const r = await ownerReportData(db, crm, p.id);
    expect(r.enquiries.total).toBe(2);
    expect(r.enquiries.last30).toBe(2);
    expect(r.enquiries.bySource).toEqual([{ source: "phone", n: 2 }]);
    expect(r.daysListed).toBe(0);
    expect(r.weekly).toHaveLength(8);
    expect(r.weekly.at(-1)!.enquiries).toBe(2);
    expect(r.viewings.upcoming).toBe(1);
    expect(r.viewings.completed).toBe(0);
    const pdf = Buffer.from(ownerReportPdf(r)).toString("latin1");
    expect(pdf).toContain(p.reference);
    expect(pdf).not.toContain("Kwame");
    expect(pdf).not.toContain("0241234567");
  });

  it("is only for staff who may see enquiries", async () => {
    const p = await createProperty(db, admin, { title: `${tag} plot of land`, category: "land", propertyType: "residential_plot", listingType: "sale" } as never);
    await expect(ownerReportData(db, finance, p.id)).rejects.toBeInstanceOf(PermissionDenied);
  });
});

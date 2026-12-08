import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { appointments, auditLog, enquiries, enquiryEvents } from "@/db/schema";
import { PermissionDenied } from "@/lib/rbac/access";
import { changeStatus, createProperty } from "@/lib/property/service";
import {
  EnquiryError,
  addEnquiryNote,
  assignEnquiry,
  changeEnquiryStatus,
  createStaffEnquiry,
  enquiryCounts,
  getEnquiry,
  listAppointments,
  listEnquiries,
  scheduleAppointment,
  submitEnquiry,
  updateAppointment,
  type PublicEnquiryInput,
} from "@/lib/enquiry/service";
import { addFakePhoto, makeEmployee } from "./helpers";

const tag = `eq${Math.random().toString(36).slice(2, 8)}`;
const data: Parameters<typeof createProperty>[2] = {
  title: `${tag} house in Tema`,
  description: `A bright family house in a quiet street with a garden, good water supply and easy road access. ${tag}`,
  category: "residential" as const,
  propertyType: "house",
  listingType: "sale" as const,
  priceMinor: 100_000_000,
  region: "Greater Accra" as const,
  city: "Tema",
};

let n = 0;
const ipOf = () => `10.7.${Math.floor(++n / 250)}.${n % 250}`;
function form(propertyId: string, over: Partial<PublicEnquiryInput> = {}): PublicEnquiryInput {
  n += 1;
  return { propertyId, name: "Kofi Boateng", phone: `055${String(2000000 + n).padStart(7, "0")}`, email: "kofi@example.com", message: "Is it still available? My secret: I earn a lot.", preferredContact: "whatsapp", consent: true, ...over };
}
const send = (propertyId: string, over: Partial<PublicEnquiryInput> = {}) => submitEnquiry(db, form(propertyId, over), { ip: ipOf() });
async function refused(p: PromiseLike<unknown>, re: RegExp) {
  let msg = "";
  try { await p; } catch (e) { const x = e as { message?: string; cause?: { message?: string } }; msg = `${x.message ?? ""} ${x.cause?.message ?? ""}`; }
  expect(msg).toMatch(re);
}
const soon = (hours: number) => new Date(Date.now() + hours * 3600_000);

let admin: { userId: string };
let sales: { userId: string };
let sales2: { userId: string };
let relations: { userId: string };
let gm: { userId: string };
let acquisition: { userId: string };
let marketing: { userId: string };
let live: { id: string; reference: string };
let draft: { id: string };

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
  sales = { userId: (await makeEmployee("sales_lettings")).id };
  sales2 = { userId: (await makeEmployee("sales_lettings")).id };
  relations = { userId: (await makeEmployee("customer_relations")).id };
  gm = { userId: (await makeEmployee("general_management")).id };
  acquisition = { userId: (await makeEmployee("acquisition")).id };
  marketing = { userId: (await makeEmployee("marketing")).id };
  const p = await createProperty(db, admin, data);
  await addFakePhoto(p.id, admin.userId);
  await changeStatus(db, admin, p.id, { to: "available" });
  live = p;
  draft = await createProperty(db, admin, { ...data, title: `${tag} draft` });
});

describe("the public enquiry form", () => {
  it("saves an enquiry about a live property and returns a reference", async () => {
    const r = await send(live.id);
    expect(r.reference).toMatch(/^ENQ-\d{6}$/);
    const [row] = await db.select().from(enquiries).where(eq(enquiries.reference, r.reference));
    expect(row.status).toBe("new");
    expect(row.source).toBe("website");
    expect(row.consentAt).not.toBeNull();
    expect(row.phone).toMatch(/^\+233/);
  });
  it("is refused for a draft or a property that does not exist", async () => {
    await expect(send(draft.id)).rejects.toThrow("not available to enquire about");
    await expect(send("00000000-0000-4000-8000-000000000000")).rejects.toThrow(EnquiryError);
  });
  it("needs consent, a real phone number and a valid email", async () => {
    await expect(submitEnquiry(db, { ...form(live.id), consent: false as unknown as true }, { ip: ipOf() })).rejects.toThrow("tick the box");
    await expect(send(live.id, { phone: "12" })).rejects.toThrow("phone number");
    await expect(send(live.id, { email: "nope" })).rejects.toThrow("email");
    await expect(send(live.id, { name: "K" })).rejects.toThrow("name");
  });
  it("refuses extra fields and an over-long message", async () => {
    await expect(submitEnquiry(db, { ...form(live.id), status: "won" } as unknown as PublicEnquiryInput, { ip: ipOf() })).rejects.toThrow(EnquiryError);
    await expect(send(live.id, { message: "x".repeat(1001) })).rejects.toThrow("1,000");
  });
  it("adds a repeat message to the open enquiry instead of making a second one", async () => {
    const f = form(live.id);
    const a = await submitEnquiry(db, f, { ip: ipOf() });
    const b = await submitEnquiry(db, { ...f, message: "Please call me today." }, { ip: ipOf() });
    expect(b.reference).toBe(a.reference);
    const [row] = await db.select().from(enquiries).where(eq(enquiries.reference, a.reference));
    const events = await db.select().from(enquiryEvents).where(eq(enquiryEvents.enquiryId, row.id));
    expect(events.filter((e) => e.kind === "repeat")).toHaveLength(1);
  });
  it("two sends at the same moment still make one enquiry", async () => {
    const f = form(live.id);
    const [a, b] = await Promise.all([submitEnquiry(db, f, { ip: ipOf() }), submitEnquiry(db, f, { ip: ipOf() })]);
    expect(a.reference).toBe(b.reference);
  });
  it("starts a fresh enquiry once the earlier one is closed", async () => {
    const f = form(live.id);
    const a = await submitEnquiry(db, f, { ip: ipOf() });
    const [row] = await db.select().from(enquiries).where(eq(enquiries.reference, a.reference));
    await changeEnquiryStatus(db, sales, row.id, "lost", { reason: "Bought elsewhere" });
    const b = await submitEnquiry(db, f, { ip: ipOf() });
    expect(b.reference).not.toBe(a.reference);
  });
  it("limits one address to six an hour", async () => {
    const ip = "10.8.8.8";
    for (let i = 0; i < 6; i++) await submitEnquiry(db, form(live.id), { ip });
    await expect(submitEnquiry(db, form(live.id), { ip })).rejects.toThrow("several already");
  });
  it("limits one phone number to five a day across properties", async () => {
    const p2 = await createProperty(db, admin, { ...data, title: `${tag} second` });
    await addFakePhoto(p2.id, admin.userId);
    await changeStatus(db, admin, p2.id, { to: "available" });
    const phone = "0244440001";
    await submitEnquiry(db, form(live.id, { phone }), { ip: ipOf() });
    await submitEnquiry(db, form(p2.id, { phone }), { ip: ipOf() });
    // merged repeats count too, so a person cannot hammer the form
    for (let i = 0; i < 3; i++) await submitEnquiry(db, form(live.id, { phone }), { ip: ipOf() });
    await expect(submitEnquiry(db, form(live.id, { phone }), { ip: ipOf() })).rejects.toThrow("several already");
  });
  it("goes to the property's agent when one is set", async () => {
    const p = await createProperty(db, admin, { ...data, title: `${tag} with agent`, agentUserId: sales.userId });
    await addFakePhoto(p.id, admin.userId);
    await changeStatus(db, admin, p.id, { to: "available" });
    const r = await send(p.id);
    const [row] = await db.select().from(enquiries).where(eq(enquiries.reference, r.reference));
    expect(row.assignedTo).toBe(sales.userId);
  });
});

describe("staff screens and permissions", () => {
  it("lets customer relations and sales read the queue but not acquisition-only roles without view", async () => {
    await send(live.id);
    expect((await listEnquiries(db, relations)).length).toBeGreaterThan(0);
    expect((await listEnquiries(db, sales)).length).toBeGreaterThan(0);
    await expect(listEnquiries(db, marketing)).rejects.toBeInstanceOf(PermissionDenied);
  });
  it("records a refusal in the audit log", async () => {
    await expect(listEnquiries(db, marketing)).rejects.toBeInstanceOf(PermissionDenied);
    const rows = await db.select().from(auditLog).where(eq(auditLog.actorUserId, marketing.userId));
    expect(rows.some((r) => r.action === "denied:enquiry.view")).toBe(true);
  });
  it("opening an enquiry is logged, and the sender's address hash is never returned", async () => {
    const r = await send(live.id);
    const [row] = await db.select().from(enquiries).where(eq(enquiries.reference, r.reference));
    const e = await getEnquiry(db, sales, row.id);
    expect(e).not.toBeNull();
    expect(JSON.stringify(e)).not.toContain("ipHash");
    const logs = await db.select().from(auditLog).where(eq(auditLog.entityId, row.id));
    expect(logs.some((l) => l.action === "enquiry.viewed" && l.actorUserId === sales.userId)).toBe(true);
  });
  it("search matches a name, phone or reference and treats % as plain text", async () => {
    const r = await send(live.id, { name: "Zainab Uniquename" });
    expect((await listEnquiries(db, sales, { tab: "all", q: "Uniquename" })).some((x) => x.reference === r.reference)).toBe(true);
    expect((await listEnquiries(db, sales, { tab: "all", q: r.reference })).length).toBe(1);
    expect(await listEnquiries(db, sales, { tab: "all", q: "%" })).toHaveLength(0);
  });
  it("a recorded phone call needs enquiry.manage and defaults to the person who took it", async () => {
    await expect(createStaffEnquiry(db, gm, { name: "Esi Owusu", phone: "0201112223", source: "phone" })).rejects.toBeInstanceOf(PermissionDenied);
    const r = await createStaffEnquiry(db, sales, { name: "Esi Owusu", phone: "0201112223", source: "phone", propertyReference: live.reference });
    const [row] = await db.select().from(enquiries).where(eq(enquiries.id, r.id));
    expect(row.source).toBe("phone");
    expect(row.consentAt).toBeNull();
    expect(row.assignedTo).toBe(sales.userId);
    expect(row.createdBy).toBe(sales.userId);
  });
  it("a recorded enquiry about an unknown property reference is refused", async () => {
    await expect(createStaffEnquiry(db, sales, { name: "Esi Owusu", phone: "0201112224", source: "walk_in", propertyReference: "WG-999999" })).rejects.toThrow("No property has the reference");
  });
});

describe("status, notes and assignment", () => {
  async function fresh() {
    const r = await send(live.id);
    const [row] = await db.select().from(enquiries).where(eq(enquiries.reference, r.reference));
    return row;
  }
  it("moves along the flow and records who and when", async () => {
    const e = await fresh();
    await changeEnquiryStatus(db, sales, e.id, "contacted", { note: "Called, will visit Saturday" });
    await changeEnquiryStatus(db, sales, e.id, "negotiating");
    await changeEnquiryStatus(db, sales, e.id, "won", { note: "Deal agreed" });
    const got = await getEnquiry(db, sales, e.id);
    expect(got!.status).toBe("won");
    expect(got!.events.filter((x) => x.kind === "status")).toHaveLength(3);
    expect(got!.firstResponseAt).not.toBeNull();
  });
  it("refuses moves the flow does not allow, and a won enquiry is final", async () => {
    const e = await fresh();
    await expect(changeEnquiryStatus(db, sales, e.id, "won")).rejects.toThrow("cannot be moved");
    await changeEnquiryStatus(db, sales, e.id, "contacted");
    await changeEnquiryStatus(db, sales, e.id, "negotiating");
    await changeEnquiryStatus(db, sales, e.id, "won");
    await expect(changeEnquiryStatus(db, sales, e.id, "contacted")).rejects.toThrow("cannot be moved");
  });
  it("losing needs a reason, and a lost enquiry can be reopened", async () => {
    const e = await fresh();
    await expect(changeEnquiryStatus(db, sales, e.id, "lost")).rejects.toThrow("why");
    await changeEnquiryStatus(db, sales, e.id, "lost", { reason: "Price too high for the buyer" });
    await changeEnquiryStatus(db, sales, e.id, "contacted", { note: "They came back" });
    expect((await getEnquiry(db, sales, e.id))!.status).toBe("contacted");
  });
  it("viewing_booked can only be reached by booking a viewing", async () => {
    const e = await fresh();
    await expect(changeEnquiryStatus(db, sales, e.id, "viewing_booked")).rejects.toThrow("scheduling");
  });
  it("only enquiry.manage may change status or add notes", async () => {
    const e = await fresh();
    await expect(changeEnquiryStatus(db, gm, e.id, "contacted")).rejects.toBeInstanceOf(PermissionDenied);
    await expect(addEnquiryNote(db, gm, e.id, "hello there")).rejects.toBeInstanceOf(PermissionDenied);
    await addEnquiryNote(db, sales, e.id, "Left a voicemail");
    await expect(addEnquiryNote(db, sales, e.id, " ")).rejects.toThrow("Write the note");
  });
  it("only enquiry.assign may assign, and only to an active employee", async () => {
    const e = await fresh();
    await expect(assignEnquiry(db, sales, e.id, sales2.userId)).rejects.toBeInstanceOf(PermissionDenied);
    await assignEnquiry(db, relations, e.id, sales2.userId);
    expect((await getEnquiry(db, sales, e.id))!.assignedTo).toBe(sales2.userId);
    await expect(assignEnquiry(db, relations, e.id, "00000000-0000-4000-8000-000000000000")).rejects.toThrow("active member of staff");
    await assignEnquiry(db, relations, e.id, null);
    expect((await getEnquiry(db, sales, e.id))!.assignedTo).toBeNull();
  });
  it("the Mine and Unassigned tabs sort enquiries correctly", async () => {
    const e = await fresh();
    await assignEnquiry(db, relations, e.id, sales2.userId);
    expect((await listEnquiries(db, sales2, { tab: "mine" })).some((x) => x.id === e.id)).toBe(true);
    expect((await listEnquiries(db, sales, { tab: "mine" })).some((x) => x.id === e.id)).toBe(false);
    await assignEnquiry(db, relations, e.id, null);
    expect((await listEnquiries(db, sales, { tab: "unassigned" })).some((x) => x.id === e.id)).toBe(true);
  });
});

describe("viewings", () => {
  async function fresh() {
    const r = await send(live.id);
    const [row] = await db.select().from(enquiries).where(eq(enquiries.reference, r.reference));
    return row;
  }
  it("books a viewing, moves the enquiry to viewing booked and writes history", async () => {
    const e = await fresh();
    const a = await scheduleAppointment(db, sales, e.id, { scheduledAt: soon(30), agentUserId: sales.userId });
    expect(a.status).toBe("scheduled");
    const got = await getEnquiry(db, sales, e.id);
    expect(got!.status).toBe("viewing_booked");
    expect(got!.events.some((x) => x.kind === "appointment")).toBe(true);
    expect(got!.appointments).toHaveLength(1);
  });
  it("refuses a time in the past, too far ahead, or a bad length", async () => {
    const e = await fresh();
    await expect(scheduleAppointment(db, sales, e.id, { scheduledAt: soon(-1), agentUserId: sales.userId })).rejects.toThrow("future");
    await expect(scheduleAppointment(db, sales, e.id, { scheduledAt: soon(24 * 200), agentUserId: sales.userId })).rejects.toThrow("within the next");
    await expect(scheduleAppointment(db, sales, e.id, { scheduledAt: soon(50), agentUserId: sales.userId, durationMinutes: 5 })).rejects.toThrow("15 minutes");
    await expect(scheduleAppointment(db, sales, e.id, { scheduledAt: new Date("nope"), agentUserId: sales.userId })).rejects.toThrow("date and time");
  });
  it("stops one agent being double-booked, including overlaps, but allows back-to-back", async () => {
    const e1 = await fresh();
    const e2 = await fresh();
    const base = soon(100);
    await scheduleAppointment(db, sales2, e1.id, { scheduledAt: base, agentUserId: sales2.userId, durationMinutes: 60 });
    await expect(scheduleAppointment(db, sales2, e2.id, { scheduledAt: new Date(base.getTime() + 30 * 60_000), agentUserId: sales2.userId })).rejects.toThrow("already has a viewing");
    await scheduleAppointment(db, sales2, e2.id, { scheduledAt: new Date(base.getTime() + 60 * 60_000), agentUserId: sales2.userId });
    // another agent is free at the same time
    const e3 = await fresh();
    await scheduleAppointment(db, sales, e3.id, { scheduledAt: base, agentUserId: sales.userId });
  });
  it("two bookings made at the same moment for one agent cannot both succeed", async () => {
    const e1 = await fresh();
    const e2 = await fresh();
    const agent = { userId: (await makeEmployee("sales_lettings")).id };
    const at = soon(200);
    const results = await Promise.allSettled([
      scheduleAppointment(db, sales, e1.id, { scheduledAt: at, agentUserId: agent.userId }),
      scheduleAppointment(db, sales, e2.id, { scheduledAt: at, agentUserId: agent.userId }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
  it("a cancelled viewing frees the slot", async () => {
    const e1 = await fresh();
    const e2 = await fresh();
    const agent = { userId: (await makeEmployee("sales_lettings")).id };
    const at = soon(220);
    const a = await scheduleAppointment(db, sales, e1.id, { scheduledAt: at, agentUserId: agent.userId });
    await updateAppointment(db, sales, a.id, "cancelled", { reason: "Customer changed plans" });
    await scheduleAppointment(db, sales, e2.id, { scheduledAt: at, agentUserId: agent.userId });
  });
  it("cannot book a viewing of a property that is not on the market, or for a closed enquiry", async () => {
    const e = await fresh();
    const sold = await createProperty(db, admin, { ...data, title: `${tag} sold one` });
    await addFakePhoto(sold.id, admin.userId);
    await changeStatus(db, admin, sold.id, { to: "available" });
    await changeStatus(db, admin, sold.id, { to: "sold", transactionDate: new Date().toISOString().slice(0, 10), agentUserId: sales.userId, reason: "Cash buyer" });
    await expect(scheduleAppointment(db, sales, e.id, { scheduledAt: soon(60), agentUserId: sales.userId, propertyId: sold.id })).rejects.toThrow("cannot be viewed");
    await changeEnquiryStatus(db, sales, e.id, "lost", { reason: "Not interested any more" });
    await expect(scheduleAppointment(db, sales, e.id, { scheduledAt: soon(61), agentUserId: sales.userId })).rejects.toThrow("closed");
  });
  it("needs appointment.manage and an active agent", async () => {
    const e = await fresh();
    await expect(scheduleAppointment(db, marketing, e.id, { scheduledAt: soon(70), agentUserId: sales.userId })).rejects.toBeInstanceOf(PermissionDenied);
    await expect(scheduleAppointment(db, sales, e.id, { scheduledAt: soon(70), agentUserId: "00000000-0000-4000-8000-000000000000" })).rejects.toThrow("active member of staff");
  });
  it("cannot be marked done before it starts, and cancelling needs a reason", async () => {
    const e = await fresh();
    const a = await scheduleAppointment(db, sales, e.id, { scheduledAt: soon(300), agentUserId: sales.userId });
    await expect(updateAppointment(db, sales, a.id, "completed")).rejects.toThrow("not started");
    await expect(updateAppointment(db, sales, a.id, "no_show")).rejects.toThrow("not started");
    await expect(updateAppointment(db, sales, a.id, "cancelled")).rejects.toThrow("why");
    await updateAppointment(db, sales, a.id, "cancelled", { reason: "Rain" });
    await expect(updateAppointment(db, sales, a.id, "cancelled", { reason: "Again please" })).rejects.toThrow("already been closed");
  });
  it("a viewing that has started can be marked done", async () => {
    const e = await fresh();
    const agent = { userId: (await makeEmployee("sales_lettings")).id };
    const a = await scheduleAppointment(db, sales, e.id, { scheduledAt: soon(1), agentUserId: agent.userId });
    // move the booking into the past directly, as the clock cannot be moved
    await db.update(appointments).set({ scheduledAt: new Date(Date.now() - 3600_000) }).where(eq(appointments.id, a.id));
    await updateAppointment(db, sales, a.id, "completed", { note: "They liked it" });
    const got = await getEnquiry(db, sales, e.id);
    expect(got!.appointments[0].status).toBe("completed");
  });
  it("lists upcoming viewings with the customer and property, and Mine only shows the agent's own", async () => {
    const e = await fresh();
    const agent = { userId: (await makeEmployee("sales_lettings")).id };
    const a = await scheduleAppointment(db, sales, e.id, { scheduledAt: soon(400), agentUserId: agent.userId });
    expect((await listAppointments(db, sales, { scope: "upcoming" })).some((x) => x.id === a.id)).toBe(true);
    expect((await listAppointments(db, agent, { scope: "mine" })).every((x) => x.agentName !== null)).toBe(true);
    expect((await listAppointments(db, sales, { scope: "mine" })).some((x) => x.id === a.id)).toBe(false);
  });
});

describe("dashboard counts", () => {
  it("counts new, waiting, unassigned and mine", async () => {
    const c = await enquiryCounts(db, sales);
    expect(c.newCount).toBeGreaterThan(0);
    expect(c.unassigned).toBeGreaterThanOrEqual(0);
    await expect(enquiryCounts(db, marketing)).rejects.toBeInstanceOf(PermissionDenied);
  });
  it("flags a new enquiry only once it has waited past the limit", async () => {
    await send(live.id);
    expect((await enquiryCounts(db, sales)).waiting).toBe(0);
    expect((await enquiryCounts(db, sales, 0)).waiting).toBeGreaterThanOrEqual(1);
  });
});

describe("permanence", () => {
  it("enquiries, their history and viewings cannot be deleted or rewritten", async () => {
    const r = await send(live.id);
    const [row] = await db.select().from(enquiries).where(eq(enquiries.reference, r.reference));
    await refused(db.delete(enquiries).where(eq(enquiries.id, row.id)), /kept permanently/);
    await refused(db.update(enquiries).set({ reference: "ENQ-000001" }).where(eq(enquiries.id, row.id)), /can never change/);
    await refused(db.update(enquiries).set({ propertyId: draft.id }).where(eq(enquiries.id, row.id)), /can never change/);
    await refused(db.update(enquiryEvents).set({ note: "edited" }).where(eq(enquiryEvents.enquiryId, row.id)), /kept permanently/);
    const a = await scheduleAppointment(db, sales, row.id, { scheduledAt: soon(500), agentUserId: sales.userId });
    await refused(db.delete(appointments).where(eq(appointments.id, a.id)), /kept permanently/);
    await refused(db.update(appointments).set({ enquiryId: row.id, propertyId: draft.id }).where(eq(appointments.id, a.id)), /can never change/);
  });
  it("the database refuses a website enquiry with no consent and a lost one with no reason", async () => {
    await expect(db.insert(enquiries).values({ name: "X Y", phone: "+233201110000", source: "website" })).rejects.toThrow();
    const r = await send(live.id);
    await expect(db.update(enquiries).set({ status: "lost" }).where(eq(enquiries.reference, r.reference))).rejects.toThrow();
  });
});


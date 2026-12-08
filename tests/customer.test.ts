import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, customers, enquiries, savedProperties, sessions, users } from "@/db/schema";
import { login } from "@/lib/auth/login";
import { getSession } from "@/lib/auth/session";
import { changeStatus, createProperty } from "@/lib/property/service";
import { submitEnquiry, scheduleAppointment, changeEnquiryStatus } from "@/lib/enquiry/service";
import {
  CustomerError,
  changePassword,
  closeAccount,
  exportMyData,
  getProfile,
  isSaved,
  myEnquiries,
  registerCustomer,
  saveProperty,
  savedIds,
  unsaveProperty,
  updateProfile,
} from "@/lib/customer/service";
import { addFakePhoto, makeEmployee, PASSWORD } from "./helpers";

const tag = `cu${Math.random().toString(36).slice(2, 8)}`;
let n = 0;
const ip = () => `10.9.${Math.floor(++n / 250)}.${n % 250}`;
const email = () => `${tag}.${++n}@example.com`;
const PW = "a long enough password 1";
const signUp = (over: Record<string, unknown> = {}) =>
  registerCustomer(db, { name: "Abena Owusu", email: email(), phone: "", password: PW, consent: true, ...over } as never, { ip: ip() });

const data: Parameters<typeof createProperty>[2] = {
  title: `${tag} house`,
  description: `A bright family house in a quiet street with a garden, good water supply and easy road access. ${tag}`,
  category: "residential",
  propertyType: "house",
  listingType: "sale",
  priceMinor: 100_000_000,
  region: "Greater Accra",
  city: "Tema",
};

let admin: { userId: string };
let live: { id: string; reference: string };
let draft: { id: string };

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
  const p = await createProperty(db, admin, data);
  await addFakePhoto(p.id, admin.userId);
  await changeStatus(db, admin, p.id, { to: "available" });
  live = p;
  draft = await createProperty(db, admin, { ...data, title: `${tag} draft` });
});

describe("sign up", () => {
  it("creates a customer account with a consent record and no staff role", async () => {
    const e = email();
    const { userId } = await signUp({ email: e, phone: "024 111 2222" });
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    expect(u.kind).toBe("customer");
    expect(u.emailVerifiedAt).toBeNull();
    const [c] = await db.select().from(customers).where(eq(customers.userId, userId));
    expect(c.consentAt).toBeInstanceOf(Date);
    expect(c.phone).toBe("+233241112222");
  });
  it("refuses a weak password, a bad email, a missing tick and a taken email", async () => {
    await expect(signUp({ password: "short" })).rejects.toThrow(/12 characters/);
    await expect(signUp({ email: "not-an-email" })).rejects.toThrow(/valid email/i);
    await expect(signUp({ consent: false })).rejects.toThrow(/tick the box/i);
    await expect(signUp({ phone: "123" })).rejects.toThrow(/phone number/i);
    const e = email();
    await signUp({ email: e });
    await expect(signUp({ email: e.toUpperCase() })).rejects.toThrow(/already exists/);
  });
  it("limits sign-ups from one address", async () => {
    const same = ip();
    for (let i = 0; i < 5; i++) await registerCustomer(db, { name: "Kojo Mensah", email: email(), password: PW, consent: true } as never, { ip: same });
    await expect(registerCustomer(db, { name: "Kojo Mensah", email: email(), password: PW, consent: true } as never, { ip: same })).rejects.toThrow(/Too many/);
  });
  it("never stores the password itself", async () => {
    const { userId } = await signUp();
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    expect(u.passwordHash).not.toContain(PW);
    expect(u.passwordHash).toMatch(/^\$argon2id\$/);
  });
});

describe("the two doors", () => {
  it("a customer can sign in at the customer door but not the staff door", async () => {
    const e = email();
    await signUp({ email: e });
    expect((await login(db, { email: e, password: PW, expectKind: "customer" })).ok).toBe(true);
    expect((await login(db, { email: e, password: PW, expectKind: "employee" })).ok).toBe(false);
  });
  it("staff cannot sign in at the customer door", async () => {
    const staff = await makeEmployee("sales_lettings");
    expect((await login(db, { email: staff.email, password: PASSWORD, expectKind: "customer" })).ok).toBe(false);
    expect((await login(db, { email: staff.email, password: PASSWORD, expectKind: "employee" })).ok).toBe(true);
  });
  it("a customer session is not accepted as a staff session, and the reverse", async () => {
    const e = email();
    await signUp({ email: e });
    const r = await login(db, { email: e, password: PW, expectKind: "customer" });
    if (!r.ok) throw new Error("login failed");
    expect(await getSession(db, r.token, "customer")).not.toBeNull();
    expect(await getSession(db, r.token, "employee")).toBeNull();
  });
});

describe("saved properties", () => {
  it("saves and removes a live property, and saving twice does nothing new", async () => {
    const { userId } = await signUp();
    await saveProperty(db, userId, live.id);
    await saveProperty(db, userId, live.id);
    expect(await savedIds(db, userId)).toEqual([live.id]);
    expect(await isSaved(db, userId, live.id)).toBe(true);
    await unsaveProperty(db, userId, live.id);
    expect(await isSaved(db, userId, live.id)).toBe(false);
  });
  it("refuses a draft", async () => {
    const { userId } = await signUp();
    await expect(saveProperty(db, userId, draft.id)).rejects.toBeInstanceOf(CustomerError);
  });
  it("keeps one customer's list apart from another's", async () => {
    const a = await signUp();
    const b = await signUp();
    await saveProperty(db, a.userId, live.id);
    expect(await savedIds(db, b.userId)).toEqual([]);
  });
});

describe("enquiries from an account", () => {
  const send = (customerUserId: string | null, phone = "055 300 4000") =>
    submitEnquiry(db, { propertyId: live.id, name: "Abena Owusu", phone, email: "", message: "Is it available?", preferredContact: "phone", consent: true }, { ip: ip(), customerUserId });

  it("joins the account only when sent while signed in", async () => {
    const a = await signUp();
    const mine = await send(a.userId, "055 300 4001");
    await send(null, "055 300 4001"); // same phone, not signed in: a different enquiry, not attached
    const list = await myEnquiries(db, a.userId);
    expect(list.map((x) => x.reference)).toEqual([mine.reference]);
  });
  it("does not let one account see an enquiry sent by another with the same phone", async () => {
    const a = await signUp();
    const b = await signUp();
    await send(a.userId, "055 300 4002");
    await send(b.userId, "055 300 4002");
    expect((await myEnquiries(db, a.userId)).length).toBe(1);
    expect((await myEnquiries(db, b.userId)).length).toBe(1);
  });
  it("shows plain words and viewings, and none of the staff's notes or names", async () => {
    const a = await signUp();
    const staff = { userId: (await makeEmployee("sales_lettings")).id };
    const r = await send(a.userId, "055 300 4003");
    const [row] = await db.select().from(enquiries).where(eq(enquiries.reference, r.reference));
    await changeEnquiryStatus(db, staff, row.id, "contacted", { note: "INTERNAL: seems a time waster" });
    await scheduleAppointment(db, staff, row.id, { scheduledAt: new Date(Date.now() + 5 * 86400_000), agentUserId: staff.userId, note: "INTERNAL gate" });
    const [mine] = await myEnquiries(db, a.userId);
    expect(mine.label).toBe("Viewing booked");
    expect(mine.viewings.length).toBe(1);
    const json = JSON.stringify(mine);
    expect(json).not.toMatch(/INTERNAL|time waster|assigned|Test Person/i);
  });
  it("shows a closed enquiry as just closed, even if staff marked it as spam", async () => {
    const a = await signUp();
    const staff = { userId: (await makeEmployee("sales_lettings")).id };
    const r = await send(a.userId, "055 300 4004");
    const [row] = await db.select().from(enquiries).where(eq(enquiries.reference, r.reference));
    await changeEnquiryStatus(db, staff, row.id, "spam", {});
    expect((await myEnquiries(db, a.userId))[0].label).toBe("Closed");
  });
  it("cannot be re-pointed at another account afterwards", async () => {
    const a = await signUp();
    const b = await signUp();
    const r = await send(a.userId, "055 300 4005");
    await expect(db.update(enquiries).set({ customerUserId: b.userId }).where(eq(enquiries.reference, r.reference))).rejects.toThrow();
  });
});

describe("profile and password", () => {
  it("updates name and phone", async () => {
    const { userId } = await signUp();
    await updateProfile(db, userId, { name: "Ama Serwaa", phone: "050 123 4567" });
    const p = await getProfile(db, userId);
    expect(p?.name).toBe("Ama Serwaa");
    expect(p?.phone).toBe("+233501234567");
    await expect(updateProfile(db, userId, { name: "A", phone: "" })).rejects.toThrow(/name/i);
  });
  it("changes the password only with the current one, and signs other devices out", async () => {
    const e = email();
    const { userId } = await signUp({ email: e });
    const r = await login(db, { email: e, password: PW, expectKind: "customer" });
    if (!r.ok) throw new Error("login failed");
    await expect(changePassword(db, userId, "wrong password here", "another long password 2")).rejects.toThrow(/current password/);
    await expect(changePassword(db, userId, PW, "short")).rejects.toThrow(/12 characters/);
    await changePassword(db, userId, PW, "another long password 2");
    expect(await getSession(db, r.token, "customer")).toBeNull();
    expect((await login(db, { email: e, password: "another long password 2", expectKind: "customer" })).ok).toBe(true);
    expect((await login(db, { email: e, password: PW, expectKind: "customer" })).ok).toBe(false);
  });
});

describe("a copy of my data and closing the account", () => {
  it("exports the account, saved properties and enquiries", async () => {
    const { userId } = await signUp();
    await saveProperty(db, userId, live.id);
    await submitEnquiry(db, { propertyId: live.id, name: "Abena Owusu", phone: "055 300 5000", email: "", message: "Hello", preferredContact: "phone", consent: true }, { ip: ip(), customerUserId: userId });
    const out = await exportMyData(db, userId);
    expect(out.savedProperties.length).toBe(1);
    expect(out.enquiries.length).toBe(1);
    expect(JSON.stringify(out)).not.toMatch(/passwordHash|argon2/);
  });
  it("closing needs the password, erases the details and ends every session", async () => {
    const e = email();
    const { userId } = await signUp({ email: e, phone: "024 999 8888" });
    const r = await login(db, { email: e, password: PW, expectKind: "customer" });
    if (!r.ok) throw new Error("login failed");
    await saveProperty(db, userId, live.id);
    await expect(closeAccount(db, userId, "not my password at all")).rejects.toThrow(/not correct/);
    await closeAccount(db, userId, PW);
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    expect(u.email).toMatch(/@deleted\.invalid$/);
    expect(u.status).toBe("deactivated");
    const [c] = await db.select().from(customers).where(eq(customers.userId, userId));
    expect(c.fullName).toBe("Closed account");
    expect(c.phone).toBeNull();
    expect(c.closedAt).toBeInstanceOf(Date);
    expect(await savedIds(db, userId)).toEqual([]);
    expect(await getSession(db, r.token, "customer")).toBeNull();
    expect((await login(db, { email: e, password: PW, expectKind: "customer" })).ok).toBe(false);
    expect(await getProfile(db, userId)).toBeNull();
    const live2 = await db.select().from(sessions).where(and(eq(sessions.userId, userId)));
    expect(live2.every((s) => s.revokedAt)).toBe(true);
  });
  it("frees the email for a new account, and keeps the closed one's enquiries as records", async () => {
    const e = email();
    const { userId } = await signUp({ email: e });
    const r = await submitEnquiry(db, { propertyId: live.id, name: "Abena Owusu", phone: "055 300 6000", email: "", message: "Hello", preferredContact: "phone", consent: true }, { ip: ip(), customerUserId: userId });
    await closeAccount(db, userId, PW);
    await signUp({ email: e });
    const [row] = await db.select().from(enquiries).where(eq(enquiries.reference, r.reference));
    expect(row.customerUserId).toBe(userId);
  });
  it("cannot delete a customer row or rewrite the consent record", async () => {
    const { userId } = await signUp();
    await expect(db.delete(customers).where(eq(customers.userId, userId))).rejects.toThrow();
    await expect(db.update(customers).set({ consentVersion: "x" }).where(eq(customers.userId, userId))).rejects.toThrow();
  });
  it("records sign-up, export and closing in the audit log, without the password", async () => {
    const { userId } = await signUp();
    await exportMyData(db, userId);
    await closeAccount(db, userId, PW);
    const rows = await db.select().from(auditLog).where(eq(auditLog.actorUserId, userId));
    expect(rows.map((r) => r.action)).toEqual(expect.arrayContaining(["customer.registered", "customer.exported", "customer.closed"]));
    expect(JSON.stringify(rows)).not.toContain(PW);
  });
});

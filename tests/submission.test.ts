import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, pool } from "@/db/client";
import { auditLog, ownerSubmissions, properties, submissionEvents } from "@/db/schema";
import { PermissionDenied } from "@/lib/rbac/access";
import {
  SubmissionError,
  addSubmissionNote,
  changeSubmissionStatus,
  getSubmission,
  listSubmissions,
  newAccessCode,
  normaliseCode,
  normalisePhone,
  submitProperty,
  trackSubmission,
  type SubmissionInput,
} from "@/lib/submission/service";
import { makeEmployee } from "./helpers";

let n = 0;
/** Every test gets its own address and phone number, because the limits are per address and per phone. */
function form(over: Partial<SubmissionInput> = {}): SubmissionInput {
  n += 1;
  return {
    ownerName: "Ama Mensah",
    ownerPhone: `024${String(1000000 + n).padStart(7, "0")}`,
    ownerEmail: "ama@example.com",
    relationship: "owner",
    listingType: "sale",
    category: "residential",
    propertyType: "house",
    region: "Greater Accra",
    city: "Accra",
    neighbourhood: "Dzorwulu",
    expectedPrice: 1_500_000,
    currency: "GHS",
    description: "Four bedroom house, secret detail: the gate code is 4471.",
    consent: true,
    ...over,
  };
}
const ipOf = () => `10.9.${Math.floor(++n / 250)}.${n % 250}`;
async function submit(over: Partial<SubmissionInput> = {}) {
  return submitProperty(db, form(over), { ip: ipOf() });
}

let admin: { userId: string };
let acquisition: { userId: string };
let gm: { userId: string };
let marketing: { userId: string };

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
  acquisition = { userId: (await makeEmployee("acquisition")).id };
  gm = { userId: (await makeEmployee("general_management")).id };
  marketing = { userId: (await makeEmployee("marketing")).id };
});

describe("phone numbers and codes", () => {
  it("accepts Ghana numbers in common forms and international numbers", () => {
    expect(normalisePhone("024 123 4567")).toBe("+233241234567");
    expect(normalisePhone("0241234567")).toBe("+233241234567");
    expect(normalisePhone("233241234567")).toBe("+233241234567");
    expect(normalisePhone("+233 24 123 4567")).toBe("+233241234567");
    expect(normalisePhone("+44 7700 900123")).toBe("+447700900123");
  });
  it("rejects things that cannot be phone numbers", () => {
    for (const bad of ["", "abc", "12345", "024123", "+1", "0241234567890123"]) expect(normalisePhone(bad)).toBeNull();
  });
  it("makes codes with no look-alike characters and reads them back in any case or spacing", () => {
    const c = newAccessCode();
    expect(c).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    expect(normaliseCode(` ${c.toLowerCase().replace("-", " ")} `)).toBe(c);
    expect(newAccessCode()).not.toBe(c);
  });
});

describe("the public form", () => {
  it("saves a submission, gives a reference and a code, and stores only a hash of the code", async () => {
    const r = await submit();
    expect(r.reference).toMatch(/^SUB-\d{6}$/);
    const [row] = await db.select().from(ownerSubmissions).where(eq(ownerSubmissions.id, r.id));
    expect(row.status).toBe("new");
    expect(row.ownerPhone).toMatch(/^\+233/);
    expect(row.accessCodeHash).not.toContain(r.accessCode);
    expect(JSON.stringify(row)).not.toContain(r.accessCode);
    expect(row.consentAt).toBeInstanceOf(Date);
    expect(row.consentVersion).toBeTruthy();
    expect(row.expectedPriceMinor).toBe(150_000_000);
    const events = await db.select().from(submissionEvents).where(eq(submissionEvents.submissionId, r.id));
    expect(events.map((e) => e.kind)).toEqual(["created"]);
  });

  it("refuses without consent", async () => {
    await expect(submit({ consent: false as unknown as true })).rejects.toThrow(/tick the box/i);
  });

  it("refuses bad details with a clear message", async () => {
    await expect(submit({ ownerName: "A" })).rejects.toThrow(/full name/i);
    await expect(submit({ ownerPhone: "12345" })).rejects.toThrow(/phone number/i);
    await expect(submit({ ownerEmail: "not-an-email" })).rejects.toThrow(/email/i);
    await expect(submit({ propertyType: "office" })).rejects.toThrow(/property type/i);
    await expect(submit({ region: "Narnia" as never })).rejects.toThrow(/region/i);
    await expect(submit({ listingType: "rent", expectedPrice: 3000, rentPeriod: null })).rejects.toThrow(/per month/i);
    await expect(submit({ expectedPrice: -5 })).rejects.toThrow(/more than zero/i);
    await expect(submit({ description: "x".repeat(2001) })).rejects.toThrow(/2,000/);
  });

  it("ignores nothing: unknown fields are refused, so nobody can set their own status", async () => {
    await expect(submitProperty(db, { ...form(), status: "accepted" } as unknown as SubmissionInput, { ip: ipOf() })).rejects.toThrow(SubmissionError);
  });

  it("limits how many one address can send in an hour, and how many one phone can send in a day", async () => {
    const ip = ipOf();
    for (let i = 0; i < 5; i++) await submitProperty(db, form(), { ip });
    await expect(submitProperty(db, form(), { ip })).rejects.toThrow(/several already/i);
    const phone = form().ownerPhone;
    for (let i = 0; i < 3; i++) await submitProperty(db, form({ ownerPhone: phone }), { ip: ipOf() });
    await expect(submitProperty(db, form({ ownerPhone: phone }), { ip: ipOf() })).rejects.toThrow(/several already/i);
  });
});

describe("tracking a submission", () => {
  it("shows the owner only the status, in plain words", async () => {
    const r = await submit();
    await addSubmissionNote(db, acquisition, r.id, "Owner sounded unsure about the price. Internal only.");
    const t = await trackSubmission(db, r.reference.toLowerCase(), ` ${r.accessCode.toLowerCase()} `, { ip: ipOf() });
    expect(t.status).toBe("new");
    expect(t.title).toBe("Received");
    const text = JSON.stringify(t);
    expect(text).not.toMatch(/Internal only|Ama Mensah|\+233|4471|ama@example/);
    expect(t.steps).toHaveLength(1);
  });

  it("gives the same answer for a wrong code and an unknown reference", async () => {
    const r = await submit();
    const wrongCode = await trackSubmission(db, r.reference, "AAAAA-AAAAA", { ip: ipOf() }).catch((e: Error) => e.message);
    const unknownRef = await trackSubmission(db, "SUB-999999", r.accessCode, { ip: ipOf() }).catch((e: Error) => e.message);
    const garbage = await trackSubmission(db, "nonsense", "x", { ip: ipOf() }).catch((e: Error) => e.message);
    expect(wrongCode).toMatch(/could not find/i);
    expect(unknownRef).toBe(wrongCode);
    expect(garbage).toBe(wrongCode);
  });

  it("stops guessing: ten wrong tries lock a reference, even against the right code", async () => {
    const r = await submit();
    for (let i = 0; i < 10; i++) await trackSubmission(db, r.reference, "AAAAA-AAAAA", { ip: ipOf() }).catch(() => undefined);
    await expect(trackSubmission(db, r.reference, r.accessCode, { ip: ipOf() })).rejects.toThrow(/too many tries/i);
  });

  it("limits one address that keeps trying", async () => {
    const ip = ipOf();
    for (let i = 0; i < 20; i++) await trackSubmission(db, `SUB-${900000 + i}`, "AAAAA-AAAAA", { ip }).catch(() => undefined);
    await expect(trackSubmission(db, "SUB-900100", "AAAAA-AAAAA", { ip })).rejects.toThrow(/too many tries/i);
  });

  it("follows the status as staff move it, without showing staff words", async () => {
    const r = await submit();
    await changeSubmissionStatus(db, acquisition, r.id, "contacted", { note: "Called twice" });
    await changeSubmissionStatus(db, acquisition, r.id, "in_review");
    await changeSubmissionStatus(db, gm, r.id, "declined", { reason: "Owner could not show any ownership papers" });
    const t = await trackSubmission(db, r.reference, r.accessCode, { ip: ipOf() });
    expect(t.status).toBe("declined");
    expect(t.title).toBe("Not taken on");
    expect(t.steps.map((s) => s.title)).toEqual(["Received", "We have been in touch", "Being reviewed", "Not taken on"]);
    expect(JSON.stringify(t)).not.toMatch(/ownership papers|Called twice/);
  });
});

describe("staff review", () => {
  it("lets Acquisition read, note and move a submission to review, but not accept or decline it", async () => {
    const r = await submit();
    expect((await listSubmissions(db, acquisition, { q: r.reference })).map((s) => s.id)).toContain(r.id);
    await addSubmissionNote(db, acquisition, r.id, "Spoke to the owner on the phone.");
    await changeSubmissionStatus(db, acquisition, r.id, "in_review");
    await expect(changeSubmissionStatus(db, acquisition, r.id, "accepted")).rejects.toBeInstanceOf(PermissionDenied);
    await expect(changeSubmissionStatus(db, acquisition, r.id, "declined", { reason: "Not suitable at all" })).rejects.toBeInstanceOf(PermissionDenied);
    const refused = await db.select().from(auditLog).where(eq(auditLog.actorUserId, acquisition.userId));
    expect(refused.some((a) => a.action === "denied:submission.approve" && a.outcome === "refused")).toBe(true);
  });

  it("keeps submissions away from staff who have no business seeing owners' details", async () => {
    const r = await submit();
    await expect(listSubmissions(db, marketing)).rejects.toBeInstanceOf(PermissionDenied);
    await expect(getSubmission(db, marketing, r.id)).rejects.toBeInstanceOf(PermissionDenied);
    await expect(addSubmissionNote(db, marketing, r.id, "hello there")).rejects.toBeInstanceOf(PermissionDenied);
  });

  it("never returns the code hash or the address hash to staff, and records each time a submission is opened", async () => {
    const r = await submit();
    const list = await listSubmissions(db, gm, { q: r.reference });
    expect(JSON.stringify(list)).not.toMatch(/accessCodeHash|ipHash/);
    const one = await getSubmission(db, gm, r.id);
    expect(one && "accessCodeHash" in one).toBe(false);
    expect(one?.ownerName).toBe("Ama Mensah");
    const opened = await db.select().from(auditLog).where(eq(auditLog.entityId, r.id));
    expect(opened.some((a) => a.action === "submission.viewed" && a.actorUserId === gm.userId)).toBe(true);
  });

  it("accepting makes a draft property from the owner's details, and nothing is published", async () => {
    const r = await submit({ neighbourhood: "Airport Residential", listingType: "rent", expectedPrice: 4500, rentPeriod: "month" });
    await changeSubmissionStatus(db, acquisition, r.id, "in_review");
    const out = await changeSubmissionStatus(db, gm, r.id, "accepted", { note: "Owner confirmed by phone" });
    expect(out.propertyId).toBeTruthy();
    const [p] = await db.select().from(properties).where(eq(properties.id, out.propertyId!));
    expect(p.status).toBe("draft");
    expect(p.title).toBe("House to rent in Airport Residential");
    expect(p.priceMinor).toBe(450_000);
    expect(p.rentPeriod).toBe("month");
    expect(p.createdBy).toBe(gm.userId);
    const [s] = await db.select().from(ownerSubmissions).where(eq(ownerSubmissions.id, r.id));
    expect(s.status).toBe("accepted");
    expect(s.convertedPropertyId).toBe(p.id);
    const events = await db.select().from(submissionEvents).where(eq(submissionEvents.submissionId, r.id));
    expect(events.map((e) => e.kind)).toContain("converted");
    await expect(changeSubmissionStatus(db, acquisition, r.id, "in_review")).rejects.toThrow(/cannot be moved/i);
    await expect(changeSubmissionStatus(db, gm, r.id, "accepted")).rejects.toThrow(/cannot be moved/i);
  });

  it("makes exactly one property even if two people accept at the same moment", async () => {
    const r = await submit();
    await changeSubmissionStatus(db, acquisition, r.id, "in_review");
    const results = await Promise.allSettled([changeSubmissionStatus(db, gm, r.id, "accepted"), changeSubmissionStatus(db, admin, r.id, "accepted")]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const [s] = await db.select().from(ownerSubmissions).where(eq(ownerSubmissions.id, r.id));
    expect(await db.select().from(properties).where(eq(properties.id, s.convertedPropertyId!))).toHaveLength(1);
  });

  it("needs a real reason to decline, and a declined submission can be reopened", async () => {
    const r = await submit();
    await expect(changeSubmissionStatus(db, gm, r.id, "declined", { reason: "no" })).rejects.toThrow(/reason/i);
    await changeSubmissionStatus(db, gm, r.id, "declined", { reason: "Land is under a court dispute" });
    await changeSubmissionStatus(db, acquisition, r.id, "in_review", { note: "Dispute settled, owner has paperwork" });
    const one = await getSubmission(db, gm, r.id);
    expect(one?.status).toBe("in_review");
    expect(one?.declineReason).toBe("Land is under a court dispute");
  });

  it("will not skip steps", async () => {
    const r = await submit();
    await expect(changeSubmissionStatus(db, gm, r.id, "accepted")).rejects.toThrow(/cannot be moved/i);
  });
});

describe("what the database itself refuses", () => {
  it("never deletes or truncates submissions or their history", async () => {
    const r = await submit();
    await expect(pool.query("delete from owner_submissions where id = $1", [r.id])).rejects.toThrow(/kept permanently/);
    await expect(pool.query("truncate owner_submissions cascade")).rejects.toThrow(/kept permanently/);
    await expect(pool.query("update submission_events set note = 'x' where submission_id = $1", [r.id])).rejects.toThrow(/kept permanently/);
    await expect(pool.query("delete from submission_events where submission_id = $1", [r.id])).rejects.toThrow(/kept permanently/);
  });
  it("never changes a reference, tracking code or consent record", async () => {
    const r = await submit();
    await expect(pool.query("update owner_submissions set reference = 'SUB-000001' where id = $1", [r.id])).rejects.toThrow(/can never change/);
    await expect(pool.query("update owner_submissions set access_code_hash = 'x' where id = $1", [r.id])).rejects.toThrow(/can never change/);
    await expect(pool.query("update owner_submissions set consent_at = now() - interval '1 day' where id = $1", [r.id])).rejects.toThrow(/can never change/);
  });
  it("refuses an accepted submission with no property, and a declined one with no reason", async () => {
    const r = await submit();
    await expect(pool.query("update owner_submissions set status = 'accepted' where id = $1", [r.id])).rejects.toThrow(/submissions_accepted_has_property/);
    await expect(pool.query("update owner_submissions set status = 'declined' where id = $1", [r.id])).rejects.toThrow(/submissions_decline_has_reason/);
  });
  it("uses its own id so concurrent forms never share a reference", async () => {
    const all = await Promise.all(Array.from({ length: 6 }, () => submit()));
    expect(new Set(all.map((a) => a.reference)).size).toBe(6);
    expect(randomUUID()).toBeTruthy();
  });
});

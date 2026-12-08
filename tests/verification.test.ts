import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, pool } from "@/db/client";
import { auditLog } from "@/db/schema";
import { PermissionDenied } from "@/lib/rbac/access";
import { LocalStorage } from "@/lib/storage";
import { uploadDocument } from "@/lib/documents/service";
import { changeStatus, createProperty, PropertyError } from "@/lib/property/service";
import { getPublicBySlug, searchPublic } from "@/lib/property/public";
import { VerificationError, approvalGaps, getVerification, recordDecision, recordFact } from "@/lib/verification/service";
import { stateFromRecords, publicFromState, type VerificationRecord } from "@/lib/verification/state";
import { addFakePhoto, makeEmployee } from "./helpers";

const pdf = () => Buffer.from("%PDF-1.7\nsome document\n%%EOF");
const today = new Date().toISOString().slice(0, 10);
const tag = `vq${Math.random().toString(36).slice(2, 8)}`;
const house: Parameters<typeof createProperty>[2] = {
  title: `${tag} house in Tema`,
  description: `A bright family house in a quiet street with a garden, good water supply and easy road access. ${tag}`,
  category: "residential" as const,
  propertyType: "house",
  listingType: "sale" as const,
  priceMinor: 100_000_000,
  region: "Greater Accra" as const,
  city: "Tema",
};
const plot: Parameters<typeof createProperty>[2] = { ...house, title: `${tag} plot at Kasoa`, category: "land" as const, propertyType: "residential_plot", region: "Central" as const, city: "Kasoa" };

let admin: { userId: string };
let reviewer: { userId: string };
let reviewer2: { userId: string };
let seniorA: { userId: string };
let seniorB: { userId: string };
let marketing: { userId: string };
let gm: { userId: string };
let storage: LocalStorage;

beforeAll(async () => {
  storage = new LocalStorage(await mkdtemp(path.join(os.tmpdir(), "wg-ver-")));
  admin = { userId: (await makeEmployee("super_admin")).id };
  reviewer = { userId: (await makeEmployee("verification")).id };
  reviewer2 = { userId: (await makeEmployee("verification")).id };
  seniorA = reviewer;
  seniorB = reviewer2;
  marketing = { userId: (await makeEmployee("marketing")).id };
  gm = { userId: (await makeEmployee("general_management")).id };
});

async function propertyWithDoc(data: Parameters<typeof createProperty>[2] = house) {
  const p = await createProperty(db, admin, data);
  await uploadDocument(db, storage, admin, p.id, { docType: "title_deed", originalName: "deed.pdf", body: pdf() });
  return p;
}
const note = "Read every page and compared the plot number with the site plan.";

async function fullChecks(propertyId: string, by = reviewer, land = false) {
  await recordFact(db, by, propertyId, { step: "documents_received", result: "completed" });
  await recordFact(db, by, propertyId, { step: "documents_reviewed", result: "completed", note });
  await recordFact(db, by, propertyId, { step: "inspected", result: "completed", note: "Walked the whole plot and the boundary pillars match.", eventDate: today });
  if (land) await recordFact(db, by, propertyId, { step: "independent_check", result: "completed", note: "Search report received from the lawyer.", eventDate: today, checkerType: "lawyer", checkerName: "Mensah and Partners" });
}

describe("recording the four facts", () => {
  it("will not say documents were received when none are on file", async () => {
    const p = await createProperty(db, admin, house);
    await expect(recordFact(db, reviewer, p.id, { step: "documents_received", result: "completed" })).rejects.toThrow(/upload the documents/i);
  });

  it("a removed document does not count as received", async () => {
    const p = await createProperty(db, admin, house);
    const d = await uploadDocument(db, storage, admin, p.id, { docType: "title_deed", originalName: "deed.pdf", body: pdf() });
    const { removeDocument } = await import("@/lib/documents/service");
    await removeDocument(db, admin, d.id, "Wrong property, uploaded by mistake");
    await expect(recordFact(db, reviewer, p.id, { step: "documents_received", result: "completed" })).rejects.toThrow(/upload the documents/i);
  });

  it("will not record a review before the documents are received, and needs a real note", async () => {
    const p = await propertyWithDoc();
    await expect(recordFact(db, reviewer, p.id, { step: "documents_reviewed", result: "completed", note })).rejects.toThrow(/received before/i);
    await recordFact(db, reviewer, p.id, { step: "documents_received", result: "completed" });
    await expect(recordFact(db, reviewer, p.id, { step: "documents_reviewed", result: "completed", note: "ok" })).rejects.toThrow(/at least a sentence/i);
    await recordFact(db, reviewer, p.id, { step: "documents_reviewed", result: "completed", note });
  });

  it("an inspection needs a real date that is not in the future", async () => {
    const p = await propertyWithDoc();
    await expect(recordFact(db, reviewer, p.id, { step: "inspected", result: "completed", note })).rejects.toThrow(/date of the inspection/i);
    await expect(recordFact(db, reviewer, p.id, { step: "inspected", result: "completed", note, eventDate: "2999-01-01" })).rejects.toThrow(/future/i);
    await expect(recordFact(db, reviewer, p.id, { step: "inspected", result: "completed", note, eventDate: "next week" })).rejects.toThrow(/date of the inspection/i);
    await recordFact(db, reviewer, p.id, { step: "inspected", result: "completed", note, eventDate: today });
  });

  it("an independent check needs to say who did it", async () => {
    const p = await propertyWithDoc(plot);
    const base = { step: "independent_check", result: "completed", note, eventDate: today } as const;
    await expect(recordFact(db, reviewer, p.id, { ...base })).rejects.toThrow(/lawyer, a surveyor or an official registry/i);
    await expect(recordFact(db, reviewer, p.id, { ...base, checkerType: "lawyer", checkerName: " " })).rejects.toThrow(/name of the lawyer/i);
    await expect(recordFact(db, reviewer, p.id, { ...base, checkerType: "our_team" as never, checkerName: "Us" })).rejects.toThrow(VerificationError);
    const r = await recordFact(db, reviewer, p.id, { ...base, checkerType: "lawyer", checkerName: "Mensah and Partners", checkerRef: "MP/2026/118" });
    expect(r.checkerName).toBe("Mensah and Partners");
  });

  it("only staff with the review permission can record anything, and the refusal is logged", async () => {
    const p = await propertyWithDoc();
    await expect(recordFact(db, marketing, p.id, { step: "documents_received", result: "completed" })).rejects.toBeInstanceOf(PermissionDenied);
    await expect(recordFact(db, gm, p.id, { step: "documents_received", result: "completed" })).rejects.toBeInstanceOf(PermissionDenied);
    const log = await db.select().from(auditLog).where(eq(auditLog.actorUserId, marketing.userId));
    expect(log.some((a) => a.action === "denied:verification.review")).toBe(true);
  });

  it("an issue or a reset is a new record, and a reset needs something to take back", async () => {
    const p = await propertyWithDoc();
    await expect(recordFact(db, reviewer, p.id, { step: "documents_received", result: "reset", note: "Taking this back please" })).rejects.toThrow(/nothing to take back/i);
    await recordFact(db, reviewer, p.id, { step: "documents_received", result: "completed" });
    await recordFact(db, reviewer, p.id, { step: "documents_received", result: "reset", note: "Documents were for a different plot" });
    const v = await getVerification(db, reviewer, p.id);
    expect(v.records.filter((r) => r.step === "documents_received")).toHaveLength(2);
    expect(v.state.facts.documents_received?.result).toBe("reset");
  });

  it("cannot change the record of a closed deal", async () => {
    const p = await propertyWithDoc();
    await addFakePhoto(p.id, admin.userId);
    await changeStatus(db, admin, p.id, { to: "available" });
    await changeStatus(db, admin, p.id, { to: "sold", transactionDate: today, agentUserId: admin.userId });
    await expect(recordFact(db, reviewer, p.id, { step: "documents_received", result: "completed" })).rejects.toThrow(/closed/i);
  });
});

describe("the decision", () => {
  it("cannot approve until every needed check is done, and says what is missing", async () => {
    const p = await propertyWithDoc();
    await recordFact(db, reviewer, p.id, { step: "documents_received", result: "completed" });
    await expect(recordDecision(db, seniorB, p.id, { result: "approved", note: "Looks fine to me overall." })).rejects.toThrow(/documents reviewed, an inspection/i);
  });

  it("land also needs an independent check", async () => {
    const p = await propertyWithDoc(plot);
    await fullChecks(p.id, reviewer, false);
    await expect(recordDecision(db, seniorB, p.id, { result: "approved", note: "Looks fine to me overall." })).rejects.toThrow(/independent legal or title check \(required for land\)/i);
    await recordFact(db, reviewer, p.id, { step: "independent_check", result: "completed", note: "Search report received from the lawyer.", eventDate: today, checkerType: "lawyer", checkerName: "Mensah and Partners" });
    await recordDecision(db, seniorB, p.id, { result: "approved", note: "All four checks are on record and consistent." });
  });

  it("needs a different person from the one who did the checks, unless a Super Administrator", async () => {
    const p = await propertyWithDoc();
    await fullChecks(p.id, reviewer);
    await expect(recordDecision(db, reviewer, p.id, { result: "approved", note: "I checked it, so it is fine." })).rejects.toThrow(/different senior reviewer/i);
    const second = await recordDecision(db, seniorB, p.id, { result: "approved", note: "Second reviewer agrees with the records." });
    expect(second.selfApproved).toBe(false);

    const q = await propertyWithDoc();
    await fullChecks(q.id, { userId: admin.userId });
    const own = await recordDecision(db, admin, q.id, { result: "approved", note: "Sole administrator, signing off my own checks." });
    expect(own.selfApproved).toBe(true);
    const log = await db.select().from(auditLog).where(eq(auditLog.entityId, q.id));
    expect(log.find((a) => a.action === "verification.decision.approved")?.after).toMatchObject({ selfApproved: true });
  });

  it("an approval stops standing when a fact changes afterwards", async () => {
    const p = await propertyWithDoc();
    await fullChecks(p.id, reviewer);
    await recordDecision(db, seniorB, p.id, { result: "approved", note: "All three checks are on record." });
    expect((await getVerification(db, seniorB, p.id)).state.approvalStands).toBe(true);
    await recordFact(db, reviewer, p.id, { step: "inspected", result: "issue_found", note: "Cracks found in the boundary wall on a second visit." });
    const s = (await getVerification(db, seniorB, p.id)).state;
    expect(s.approvalStands).toBe(false);
    expect(s.decision?.result).toBe("approved");
  });

  it("rejecting or asking for more work needs a reason, and only senior reviewers can decide", async () => {
    const p = await propertyWithDoc();
    await expect(recordDecision(db, seniorB, p.id, { result: "rejected", note: "no" })).rejects.toThrow(/at least a sentence/i);
    await expect(recordDecision(db, marketing, p.id, { result: "rejected", note: "A perfectly good reason." })).rejects.toBeInstanceOf(PermissionDenied);
    await expect(recordDecision(db, seniorB, p.id, { result: "maybe" as never, note: "A perfectly good reason." })).rejects.toThrow(/choose/i);
    await recordDecision(db, seniorB, p.id, { result: "more_work", note: "Need the survey plan before we go on." });
  });

  it("a rejected property cannot be published until a senior reviewer decides again", async () => {
    const p = await propertyWithDoc();
    await addFakePhoto(p.id, admin.userId);
    await recordDecision(db, seniorB, p.id, { result: "rejected", note: "Owner papers do not match the plot." });
    await expect(changeStatus(db, admin, p.id, { to: "available" })).rejects.toThrow(PropertyError);
    await fullChecks(p.id, reviewer);
    await recordDecision(db, seniorB, p.id, { result: "more_work", note: "Reopened after new papers arrived." });
    await changeStatus(db, admin, p.id, { to: "available" });
  });

  it("publishing is otherwise not blocked by verification: unchecked listings simply show no checks", async () => {
    const p = await createProperty(db, admin, house);
    await addFakePhoto(p.id, admin.userId);
    await changeStatus(db, admin, p.id, { to: "available" });
  });
});

describe("what the public sees", () => {
  it("shows only the checks that really happened, with no names, notes or references", async () => {
    const p = await propertyWithDoc(plot);
    await addFakePhoto(p.id, admin.userId);
    await changeStatus(db, admin, p.id, { to: "available" });
    await recordFact(db, reviewer, p.id, { step: "documents_received", result: "completed", note: "SECRET-NOTE-RECEIVED" });
    await recordFact(db, reviewer, p.id, { step: "inspected", result: "completed", note: "SECRET-NOTE-INSPECTED", eventDate: today });
    const pub = await getPublicBySlug(db, storage, p.slug);
    expect(pub?.checkedByTeam).toBe(false);
    expect(pub?.verification.items.map((i) => i.step)).toEqual(["documents_received", "inspected"]);
    const text = JSON.stringify(pub);
    expect(text).not.toMatch(/SECRET-NOTE|Mensah|\+233|legally verified/i);
    expect(pub?.verification.items.find((i) => i.step === "documents_reviewed")).toBeUndefined();
    expect(pub?.verification.items.find((i) => i.step === "independent_check")).toBeUndefined();
  });

  it("names the kind of outside professional but never the person, and only once it really happened", async () => {
    const p = await propertyWithDoc(plot);
    await addFakePhoto(p.id, admin.userId);
    await changeStatus(db, admin, p.id, { to: "available" });
    await recordFact(db, reviewer, p.id, { step: "independent_check", result: "completed", note: "Search report received from the lawyer.", eventDate: today, checkerType: "lawyer", checkerName: "Mensah and Partners", checkerRef: "MP/1" });
    const pub = await getPublicBySlug(db, storage, p.slug);
    const item = pub?.verification.items.find((i) => i.step === "independent_check");
    expect(item?.detail).toMatch(/^A licensed lawyer reported on /);
    expect(JSON.stringify(pub)).not.toMatch(/Mensah|MP\/1/);
  });

  it("flags 'checked by our team' on listings only while an approval stands", async () => {
    const p = await propertyWithDoc();
    await addFakePhoto(p.id, admin.userId);
    await changeStatus(db, admin, p.id, { to: "available" });
    await fullChecks(p.id, reviewer);
    const find = async () => (await searchPublic(db, storage, { q: tag }, 50)).items.find((c) => c.slug === p.slug)!;
    expect((await find()).checkedByTeam).toBe(false);
    await recordDecision(db, seniorB, p.id, { result: "approved", note: "All three checks are on record." });
    expect((await find()).checkedByTeam).toBe(true);
    expect((await getPublicBySlug(db, storage, p.slug))?.checkedByTeam).toBe(true);
    await recordFact(db, reviewer, p.id, { step: "documents_reviewed", result: "reset", note: "Found a second page that was missing" });
    expect((await find()).checkedByTeam).toBe(false);
    expect((await getPublicBySlug(db, storage, p.slug))?.verification.items.map((i) => i.step)).not.toContain("documents_reviewed");
  });

  it("shows the same wording for a plain checked listing and never claims legal verification", () => {
    const rec = (over: Partial<VerificationRecord>): VerificationRecord => ({
      id: "x", propertyId: "p", step: "documents_received", result: "completed", note: "", eventDate: null, checkerType: null, checkerName: null,
      checkerRef: null, selfApproved: false, performedBy: "u", performedAt: new Date(), ...over,
    });
    const s = stateFromRecords([rec({ step: "documents_reviewed" }), rec({ step: "documents_received" })]);
    const text = JSON.stringify(publicFromState(s));
    expect(text).toMatch(/not a legal opinion/);
    expect(text).not.toMatch(/legally verified|verified title|guarantee/i);
  });
});

describe("approvalGaps", () => {
  it("is empty for a house with three checks and for land only with four", () => {
    const rec = (step: VerificationRecord["step"]): VerificationRecord => ({
      id: step, propertyId: "p", step, result: "completed", note: "", eventDate: today, checkerType: null, checkerName: null, checkerRef: null,
      selfApproved: false, performedBy: "u", performedAt: new Date(),
    });
    const three = stateFromRecords([rec("inspected"), rec("documents_reviewed"), rec("documents_received")]);
    expect(approvalGaps(three, "residential")).toEqual([]);
    expect(approvalGaps(three, "land")).toHaveLength(1);
    expect(approvalGaps(stateFromRecords([]), "commercial")).toHaveLength(3);
  });
});

describe("what the database itself refuses", () => {
  it("keeps every verification record permanently", async () => {
    const p = await propertyWithDoc();
    const r = await recordFact(db, reviewer, p.id, { step: "documents_received", result: "completed" });
    await expect(pool.query("update verification_records set note = 'changed' where id = $1", [r.id])).rejects.toThrow(/kept permanently/);
    await expect(pool.query("delete from verification_records where id = $1", [r.id])).rejects.toThrow(/kept permanently/);
    await expect(pool.query("truncate verification_records")).rejects.toThrow(/kept permanently/);
  });
  it("refuses impossible step and result pairs, an inspection without a date, and an independent check without a checker", async () => {
    const p = await propertyWithDoc();
    const ins = (step: string, result: string, extra = "") =>
      pool.query(`insert into verification_records (property_id, step, result, performed_by ${extra ? ", " + extra.split("|")[0] : ""}) values ($1, $2, $3, $4 ${extra ? ", " + extra.split("|")[1] : ""})`, [p.id, step, result, reviewer.userId]);
    await expect(ins("documents_received", "approved")).rejects.toThrow(/verification_step_result/);
    await expect(ins("decision", "completed")).rejects.toThrow(/verification_step_result/);
    await expect(ins("inspected", "completed")).rejects.toThrow(/verification_inspected_has_date/);
    await expect(ins("independent_check", "completed", "event_date|'2026-01-01'")).rejects.toThrow(/verification_independent_has_checker/);
  });
});

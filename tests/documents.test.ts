import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { pool, db } from "@/db/client";
import { auditLog, propertyDocuments } from "@/db/schema";
import { PermissionDenied } from "@/lib/rbac/access";
import { createProperty } from "@/lib/property/service";
import { LocalStorage } from "@/lib/storage";
import { DocumentError, listDocuments, openDocument, removeDocument, sniffType, uploadDocument } from "@/lib/documents/service";
import { makeEmployee } from "./helpers";

const base = {
  title: "Plot of land at Kasoa",
  description: "A fully fenced residential plot close to the Kasoa main road with a site plan and a registered indenture.",
  category: "land" as const,
  propertyType: "residential_plot",
  listingType: "sale" as const,
  priceMinor: 90_000_000,
  region: "Central" as const,
  city: "Kasoa",
};
const pdf = (text = "title deed") => Buffer.from(`%PDF-1.7\n${text}\n%%EOF`);

let admin: { userId: string };
let acquisition: { userId: string };
let verification: { userId: string };
let marketing: { userId: string };
let sales: { userId: string };
let gm: { userId: string };
let storage: LocalStorage;
let propertyId: string;

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
  acquisition = { userId: (await makeEmployee("acquisition")).id };
  verification = { userId: (await makeEmployee("verification")).id };
  marketing = { userId: (await makeEmployee("marketing")).id };
  sales = { userId: (await makeEmployee("sales_lettings")).id };
  gm = { userId: (await makeEmployee("general_management")).id };
  storage = new LocalStorage(await mkdtemp(path.join(os.tmpdir(), "wg-docs-")));
  propertyId = (await createProperty(db, admin, base)).id;
});

describe("file type checking", () => {
  it("reads the real type from the first bytes", () => {
    expect(sniffType(pdf())?.contentType).toBe("application/pdf");
    expect(sniffType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))?.ext).toBe("jpg");
    expect(sniffType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))?.ext).toBe("png");
    expect(sniffType(Buffer.from("MZ\x90\x00 an executable"))).toBeNull();
    expect(sniffType(Buffer.from("<html><script>alert(1)</script>"))).toBeNull();
  });
});

describe("private documents", () => {
  it("accepts a PDF from acquisition, stores it privately and records who and what", async () => {
    const d = await uploadDocument(db, storage, acquisition, propertyId, { docType: "title_deed", originalName: "C:\\scans\\Deed 2019.pdf", body: pdf(), note: "Certified copy" });
    expect(d.originalName).toBe("Deed 2019.pdf");
    expect(d.contentType).toBe("application/pdf");
    expect(d.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(await storage.get("private", d.storageKey)).not.toBeNull();
    expect(await storage.get("public", d.storageKey)).toBeNull();
    const [log] = await db.select().from(auditLog).where(and(eq(auditLog.action, "document.uploaded"), eq(auditLog.entityId, propertyId)));
    expect(log.actorUserId).toBe(acquisition.userId);
  });

  it("refuses a disguised file, an empty file, an unknown kind and a missing property", async () => {
    await expect(uploadDocument(db, storage, acquisition, propertyId, { docType: "title_deed", originalName: "deed.pdf", body: Buffer.from("MZ\x90 virus") })).rejects.toThrow(/PDF, JPEG and PNG/);
    await expect(uploadDocument(db, storage, acquisition, propertyId, { docType: "title_deed", originalName: "a.pdf", body: Buffer.alloc(0) })).rejects.toThrow(/empty/);
    await expect(uploadDocument(db, storage, acquisition, propertyId, { docType: "secret_stuff", originalName: "a.pdf", body: pdf() })).rejects.toThrow(/kind of document/);
    await expect(uploadDocument(db, storage, acquisition, "00000000-0000-0000-0000-000000000000", { docType: "other", originalName: "a.pdf", body: pdf() })).rejects.toBeInstanceOf(DocumentError);
    await expect(uploadDocument(db, storage, acquisition, propertyId, { docType: "other", originalName: "big.pdf", body: Buffer.concat([pdf(), Buffer.alloc(16 * 1024 * 1024)]) })).rejects.toThrow(/15 MB/);
  });

  it("keeps marketing and sales away from every private document action, and logs each refusal", async () => {
    const d = await uploadDocument(db, storage, verification, propertyId, { docType: "site_plan", originalName: "plan.pdf", body: pdf("plan") });
    for (const who of [marketing, sales]) {
      await expect(uploadDocument(db, storage, who, propertyId, { docType: "other", originalName: "x.pdf", body: pdf() })).rejects.toBeInstanceOf(PermissionDenied);
      await expect(listDocuments(db, who, propertyId)).rejects.toBeInstanceOf(PermissionDenied);
      await expect(openDocument(db, storage, who, d.id)).rejects.toBeInstanceOf(PermissionDenied);
      await expect(removeDocument(db, who, d.id, "no longer needed")).rejects.toBeInstanceOf(PermissionDenied);
    }
    const refusals = await db.select().from(auditLog).where(and(eq(auditLog.actorUserId, marketing.userId), eq(auditLog.outcome, "refused")));
    expect(refusals.map((r) => r.action)).toEqual(expect.arrayContaining(["denied:document.upload", "denied:document.view"]));
  });

  it("lists details without revealing where the file is stored", async () => {
    const rows = await listDocuments(db, gm, propertyId);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(Object.keys(r)).not.toContain("storageKey");
    // General management may look but not upload.
    await expect(uploadDocument(db, storage, gm, propertyId, { docType: "other", originalName: "x.pdf", body: pdf() })).rejects.toBeInstanceOf(PermissionDenied);
  });

  it("writes an audit entry every time a document is opened, and hands out a short-lived route to it", async () => {
    const d = await uploadDocument(db, storage, verification, propertyId, { docType: "search_report", originalName: "search.pdf", body: pdf("search") });
    const before = await db.select().from(auditLog).where(and(eq(auditLog.action, "document.opened"), eq(auditLog.actorUserId, gm.userId)));
    const opened = await openDocument(db, storage, gm, d.id, "203.0.113.9");
    expect(opened.access.kind).toBe("bytes");
    if (opened.access.kind === "bytes") expect(opened.access.body.toString()).toContain("search");
    expect(opened.filename).toBe("search.pdf");
    const after = await db.select().from(auditLog).where(and(eq(auditLog.action, "document.opened"), eq(auditLog.actorUserId, gm.userId)));
    expect(after.length).toBe(before.length + 1);
    expect(after[after.length - 1].ip).toBe("203.0.113.9");
  });

  it("hides a removed document, keeps the record and the file, and needs a reason", async () => {
    const d = await uploadDocument(db, storage, acquisition, propertyId, { docType: "utility_bill", originalName: "bill.pdf", body: pdf("bill") });
    await expect(removeDocument(db, acquisition, d.id, "  ")).rejects.toThrow(/why/);
    await removeDocument(db, acquisition, d.id, "Uploaded to the wrong property");
    expect((await listDocuments(db, admin, propertyId)).some((r) => r.id === d.id)).toBe(false);
    const all = await listDocuments(db, admin, propertyId, { includeRemoved: true });
    expect(all.find((r) => r.id === d.id)?.removeReason).toBe("Uploaded to the wrong property");
    expect(await storage.get("private", d.storageKey)).not.toBeNull();
    await expect(openDocument(db, storage, admin, d.id)).rejects.toThrow(/removed/);
    await expect(removeDocument(db, acquisition, d.id, "again please")).rejects.toThrow(/already/);
  });

  it("the database refuses to delete a document, swap its file, or move it to another property", async () => {
    const d = await uploadDocument(db, storage, acquisition, propertyId, { docType: "other", originalName: "keep.pdf", body: pdf("keep") });
    const other = await createProperty(db, admin, base);
    await expect(pool.query("DELETE FROM property_documents WHERE id = $1", [d.id])).rejects.toThrow(/kept permanently/);
    await expect(pool.query("TRUNCATE property_documents")).rejects.toThrow(/kept permanently/);
    await expect(pool.query("UPDATE property_documents SET storage_key = 'properties/x/y.pdf' WHERE id = $1", [d.id])).rejects.toThrow(/cannot be swapped/);
    await expect(pool.query("UPDATE property_documents SET sha256 = 'aa' WHERE id = $1", [d.id])).rejects.toThrow(/cannot be swapped/);
    await expect(pool.query("UPDATE property_documents SET property_id = $1 WHERE id = $2", [other.id, d.id])).rejects.toThrow(/cannot be swapped/);
    const [still] = await db.select().from(propertyDocuments).where(eq(propertyDocuments.id, d.id));
    expect(still.originalName).toBe("keep.pdf");
  });
});

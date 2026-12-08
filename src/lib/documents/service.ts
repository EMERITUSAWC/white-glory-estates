import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { properties, propertyDocuments } from "@/db/schema";
import type { Db } from "@/db/client";
import { writeAudit } from "@/lib/audit";
import { requirePermission, type Actor } from "@/lib/rbac/access";
import type { PrivateAccess, Storage } from "@/lib/storage";
import { scanBuffer, scanSettings, type ScanSettings } from "@/lib/security/scan";
import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES, type DocumentType } from "./constants";

export class DocumentError extends Error {}

/** Private link lifetime. Short on purpose: a link that leaks is useless a minute later. */
export const PRIVATE_LINK_SECONDS = 60;

/** Looks at the first bytes of the file. The file name and the browser's claim are not trusted. */
export function sniffType(b: Buffer): { contentType: string; ext: string } | null {
  if (b.length >= 5 && b.subarray(0, 5).toString("latin1") === "%PDF-") return { contentType: "application/pdf", ext: "pdf" };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { contentType: "image/jpeg", ext: "jpg" };
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { contentType: "image/png", ext: "png" };
  return null;
}

function safeName(name: string, ext: string) {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "").replace(/\s+/g, " ").trim().slice(0, 150);
  return cleaned || `document.${ext}`;
}

export async function uploadDocument(
  db: Db,
  storage: Storage,
  actor: Actor,
  propertyId: string,
  input: { docType: string; originalName: string; body: Buffer; note?: string; scan?: ScanSettings },
) {
  await requirePermission(db, actor, "document.upload", "property_document");
  if (!(DOCUMENT_TYPES as readonly string[]).includes(input.docType)) throw new DocumentError("Choose what kind of document this is.");
  if (input.body.length === 0) throw new DocumentError("That file is empty.");
  if (input.body.length > MAX_DOCUMENT_BYTES) throw new DocumentError("That file is larger than 15 MB.");
  const kind = sniffType(input.body);
  if (!kind) throw new DocumentError("Only PDF, JPEG and PNG files are accepted.");
  const [p] = await db.select({ id: properties.id }).from(properties).where(eq(properties.id, propertyId));
  if (!p) throw new DocumentError("Property not found.");

  const scanSetting = input.scan ?? scanSettings();
  const scan = await scanBuffer(input.body, scanSetting);
  if (scan.status === "infected") {
    await writeAudit(db, { actorUserId: actor.userId, action: "document.blocked", entityType: "property", entityId: propertyId, outcome: "refused", after: { reason: "virus_found", signature: scan.signature, name: safeName(input.originalName, kind.ext) } });
    throw new DocumentError("This file was blocked because the virus scanner found malware in it. It was not saved.");
  }
  if (scan.status === "error" && scanSetting.mode === "required") {
    await writeAudit(db, { actorUserId: actor.userId, action: "document.blocked", entityType: "property", entityId: propertyId, outcome: "failed", after: { reason: "scanner_unavailable", detail: scan.message } });
    throw new DocumentError("The virus check is not available right now, so the file was not saved. Try again in a few minutes.");
  }
  const scanNote = scan.status === "error" ? "unavailable" : scan.status;

  const id = randomUUID();
  const storageKey = `properties/${propertyId}/documents/${id}.${kind.ext}`;
  const sha256 = createHash("sha256").update(input.body).digest("hex");
  await storage.put("private", storageKey, input.body, kind.contentType);
  try {
    const [row] = await db
      .insert(propertyDocuments)
      .values({
        id,
        propertyId,
        docType: input.docType as DocumentType,
        originalName: safeName(input.originalName, kind.ext),
        storageKey,
        contentType: kind.contentType,
        bytes: input.body.length,
        sha256,
        note: (input.note ?? "").trim().slice(0, 500),
        uploadedBy: actor.userId,
      })
      .returning();
    await writeAudit(db, {
      actorUserId: actor.userId,
      action: "document.uploaded",
      entityType: "property",
      entityId: propertyId,
      after: { documentId: id, docType: input.docType, bytes: input.body.length, sha256, scan: scanNote },
    });
    return row;
  } catch (e) {
    await storage.remove("private", storageKey).catch(() => undefined);
    throw e;
  }
}

/** The list shows details only. It never includes the storage location. */
export async function listDocuments(db: Db, actor: Actor, propertyId: string, opts: { includeRemoved?: boolean } = {}) {
  await requirePermission(db, actor, "document.view", "property_document");
  const rows = await db
    .select({
      id: propertyDocuments.id,
      docType: propertyDocuments.docType,
      originalName: propertyDocuments.originalName,
      contentType: propertyDocuments.contentType,
      bytes: propertyDocuments.bytes,
      note: propertyDocuments.note,
      uploadedBy: propertyDocuments.uploadedBy,
      uploadedAt: propertyDocuments.uploadedAt,
      removedAt: propertyDocuments.removedAt,
      removeReason: propertyDocuments.removeReason,
    })
    .from(propertyDocuments)
    .where(opts.includeRemoved ? eq(propertyDocuments.propertyId, propertyId) : and(eq(propertyDocuments.propertyId, propertyId), isNull(propertyDocuments.removedAt)))
    .orderBy(desc(propertyDocuments.uploadedAt));
  return rows;
}

/**
 * Gives a person a short-lived way to open one document. Every opening is written to the audit log first,
 * so there is a record even if the download then fails.
 */
export async function openDocument(db: Db, storage: Storage, actor: Actor, documentId: string, ip?: string | null) {
  await requirePermission(db, actor, "document.view", "property_document");
  const [d] = await db.select().from(propertyDocuments).where(eq(propertyDocuments.id, documentId));
  if (!d) throw new DocumentError("Document not found.");
  if (d.removedAt) throw new DocumentError("That document was removed.");
  await writeAudit(db, { actorUserId: actor.userId, action: "document.opened", entityType: "property", entityId: d.propertyId, after: { documentId, docType: d.docType }, ip });
  const access: PrivateAccess = await storage.privateAccess(d.storageKey, { ttlSeconds: PRIVATE_LINK_SECONDS, filename: d.originalName });
  return { access, filename: d.originalName, contentType: d.contentType };
}

/** Hides a document from lists. The record and the file are kept, with the reason. */
export async function removeDocument(db: Db, actor: Actor, documentId: string, reason: string) {
  await requirePermission(db, actor, "document.upload", "property_document");
  const why = reason.trim();
  if (why.length < 5) throw new DocumentError("Say why the document is being removed.");
  const [d] = await db.select().from(propertyDocuments).where(eq(propertyDocuments.id, documentId));
  if (!d) throw new DocumentError("Document not found.");
  if (d.removedAt) throw new DocumentError("That document was already removed.");
  await db.update(propertyDocuments).set({ removedAt: new Date(), removedBy: actor.userId, removeReason: why.slice(0, 500) }).where(eq(propertyDocuments.id, documentId));
  await writeAudit(db, { actorUserId: actor.userId, action: "document.removed", entityType: "property", entityId: d.propertyId, before: { documentId, docType: d.docType }, after: { reason: why } });
}

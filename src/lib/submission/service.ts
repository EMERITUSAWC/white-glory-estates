import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, ilike, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { ownerSubmissions, submissionEvents } from "@/db/schema";
import type { Db } from "@/db/client";
import { writeAudit } from "@/lib/audit";
import { requirePermission, type Actor } from "@/lib/rbac/access";
import { hashAddress, takeRateLimit } from "@/lib/rate-limit";
import { ALL_PROPERTY_TYPES, CATEGORIES, CURRENCIES, PROPERTY_TYPES, REGIONS, RENT_PERIODS } from "@/lib/property/constants";
import { LISTING_TYPES } from "@/lib/property/lifecycle";
import { insertDraftProperty } from "@/lib/property/service";
import { onSubmissionReceived } from "@/lib/notify/alerts";
import {
  CONSENT_VERSION,
  OWNER_STATUS_TEXT,
  RELATIONSHIPS,
  SUBMISSION_FLOW,
  SUBMISSION_STATUSES,
  type SubmissionStatus,
} from "./constants";

export class SubmissionError extends Error {}

/** Turns what a person typed into +233… or another international form. Returns null when it cannot be a phone number. */
export function normalisePhone(raw: string): string | null {
  const s = raw.trim().replace(/[\s\-().]/g, "");
  if (/^\+\d{8,15}$/.test(s)) return s;
  if (/^0\d{9}$/.test(s)) return `+233${s.slice(1)}`;
  if (/^233\d{9}$/.test(s)) return `+${s}`;
  return null;
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Ten characters with no look-alikes, shown as XXXXX-XXXXX. About 50 bits, so it cannot be guessed. */
export function newAccessCode(): string {
  let s = "";
  for (let i = 0; i < 10; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

export function normaliseCode(raw: string): string {
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return s.length === 10 ? `${s.slice(0, 5)}-${s.slice(5)}` : s;
}

const hashCode = (code: string) => createHash("sha256").update(code).digest("hex");

const submissionFields = z
  .object({
    ownerName: z.string().trim().min(2, "Enter your full name.").max(100),
    ownerPhone: z.string().trim().max(30),
    ownerEmail: z.string().trim().max(254).optional().default(""),
    relationship: z.enum(RELATIONSHIPS, "Say how you are connected to the property."),
    listingType: z.enum(LISTING_TYPES, "Say whether it is for sale, rent or lease."),
    category: z.enum(CATEGORIES, "Choose the kind of property."),
    propertyType: z.string(),
    region: z.enum(REGIONS, "Choose the region."),
    city: z.string().trim().min(2, "Enter the town or city.").max(80),
    neighbourhood: z.string().trim().max(80).default(""),
    expectedPrice: z.number().positive("The price must be more than zero.").max(10_000_000_000).nullable().optional(),
    currency: z.enum(CURRENCIES).default("GHS"),
    rentPeriod: z.enum(RENT_PERIODS).nullable().optional(),
    description: z.string().trim().max(2000, "Keep the description under 2,000 characters.").default(""),
    consent: z.literal(true, "Please tick the box to agree before sending."),
  })
  .strict();

export type SubmissionInput = z.input<typeof submissionFields>;

export async function submitProperty(db: Db, raw: SubmissionInput, ctx: { ip?: string | null } = {}) {
  const parsed = submissionFields.safeParse(raw);
  if (!parsed.success) throw new SubmissionError(parsed.error.issues[0]?.message ?? "Some details are not valid.");
  const d = parsed.data;
  const phone = normalisePhone(d.ownerPhone);
  if (!phone) throw new SubmissionError("Enter a phone number we can reach you on, for example 024 123 4567.");
  if (d.ownerEmail && !z.string().email().safeParse(d.ownerEmail).success) throw new SubmissionError("That email address does not look right.");
  if (!PROPERTY_TYPES[d.category].some((t) => t.value === d.propertyType) || !ALL_PROPERTY_TYPES.includes(d.propertyType)) {
    throw new SubmissionError("Choose a property type from the list.");
  }
  if (d.listingType === "rent" && d.expectedPrice && !d.rentPeriod) throw new SubmissionError("Say whether the rent is per month, quarter or year.");

  const ipHash = hashAddress(ctx.ip);
  if (!(await takeRateLimit(db, `submit:ip:${ipHash}`, 5, 3600)) || !(await takeRateLimit(db, `submit:phone:${hashAddress(phone)}`, 3, 24 * 3600))) {
    throw new SubmissionError("You have sent several already. Please wait a while, or call us.");
  }

  const code = newAccessCode();
  const row = await db.transaction(async (tx) => {
    const [s] = await tx
      .insert(ownerSubmissions)
      .values({
        accessCodeHash: hashCode(code),
        ownerName: d.ownerName,
        ownerPhone: phone,
        ownerEmail: d.ownerEmail || null,
        relationship: d.relationship,
        listingType: d.listingType,
        category: d.category,
        propertyType: d.propertyType,
        region: d.region,
        city: d.city,
        neighbourhood: d.neighbourhood,
        expectedPriceMinor: d.expectedPrice ? Math.round(d.expectedPrice * 100) : null,
        currency: d.currency,
        rentPeriod: d.listingType === "rent" ? d.rentPeriod ?? null : null,
        description: d.description,
        consentAt: new Date(),
        consentVersion: CONSENT_VERSION,
        ipHash,
      })
      .returning();
    await tx.insert(submissionEvents).values({ submissionId: s.id, kind: "created", toStatus: "new", note: "Received through the public form" });
    return s;
  });
  await writeAudit(db, { action: "submission.received", entityType: "owner_submission", entityId: row.id, after: { reference: row.reference }, ip: ipHash });
  await onSubmissionReceived(db, { id: row.id, ownerName: row.ownerName, ownerEmail: row.ownerEmail, reference: row.reference, accessCode: code });
  return { id: row.id, reference: row.reference, accessCode: code };
}

const NOT_FOUND = "We could not find a submission with that reference and code. Check both and try again.";

/** What an owner may see. Never staff notes, decline reasons, names or other owners' data. */
export async function trackSubmission(db: Db, referenceRaw: string, codeRaw: string, ctx: { ip?: string | null } = {}) {
  const reference = referenceRaw.trim().toUpperCase();
  const code = normaliseCode(codeRaw);
  const ipKey = hashAddress(ctx.ip);
  if (!(await takeRateLimit(db, `track:ip:${ipKey}`, 20, 900))) throw new SubmissionError("Too many tries. Please wait a few minutes.");
  if (!/^SUB-\d{6}$/.test(reference) || !/^[A-Z2-9]{5}-[A-Z2-9]{5}$/.test(code)) throw new SubmissionError(NOT_FOUND);
  if (!(await takeRateLimit(db, `track:ref:${reference}`, 10, 3600))) throw new SubmissionError("Too many tries for this reference. Please wait an hour, or call us.");

  const [s] = await db.select().from(ownerSubmissions).where(eq(ownerSubmissions.reference, reference));
  const a = Buffer.from(hashCode(code));
  const b = Buffer.from(s?.accessCodeHash ?? "0".repeat(64));
  if (!s || a.length !== b.length || !timingSafeEqual(a, b)) throw new SubmissionError(NOT_FOUND);

  const events = await db
    .select({ at: submissionEvents.at, kind: submissionEvents.kind, to: submissionEvents.toStatus })
    .from(submissionEvents)
    .where(eq(submissionEvents.submissionId, s.id))
    .orderBy(asc(submissionEvents.at));
  const text = OWNER_STATUS_TEXT[s.status];
  return {
    reference: s.reference,
    receivedAt: s.createdAt,
    status: s.status,
    title: text.title,
    body: text.body,
    steps: events.filter((e) => e.kind !== "note" && e.to).map((e) => ({ at: e.at, title: OWNER_STATUS_TEXT[e.to as SubmissionStatus].title })),
  };
}

// ---------- staff ----------

export type SubmissionFilter = { status?: SubmissionStatus | "open"; q?: string };

export async function listSubmissions(db: Db, actor: Actor, f: SubmissionFilter = {}) {
  await requirePermission(db, actor, "submission.view", "owner_submission");
  const where: SQL[] = [];
  if (f.status === "open") where.push(or(eq(ownerSubmissions.status, "new"), eq(ownerSubmissions.status, "contacted"), eq(ownerSubmissions.status, "in_review"))!);
  else if (f.status && (SUBMISSION_STATUSES as readonly string[]).includes(f.status)) where.push(eq(ownerSubmissions.status, f.status));
  const q = f.q?.trim().slice(0, 80);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push(or(ilike(ownerSubmissions.reference, like), ilike(ownerSubmissions.ownerName, like), ilike(ownerSubmissions.ownerPhone, like), ilike(ownerSubmissions.city, like))!);
  }
  const rows = await db
    .select()
    .from(ownerSubmissions)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(ownerSubmissions.createdAt))
    .limit(200);
  return rows.map(({ accessCodeHash: _hash, ipHash: _ip, ...rest }) => rest);
}

/** Opening a submission shows the owner's personal details, so each opening is recorded. */
export async function getSubmission(db: Db, actor: Actor, id: string) {
  await requirePermission(db, actor, "submission.view", "owner_submission");
  const [s] = await db.select().from(ownerSubmissions).where(eq(ownerSubmissions.id, id));
  if (!s) return null;
  const events = await db.select().from(submissionEvents).where(eq(submissionEvents.submissionId, id)).orderBy(asc(submissionEvents.at));
  await writeAudit(db, { actorUserId: actor.userId, action: "submission.viewed", entityType: "owner_submission", entityId: id });
  const { accessCodeHash: _hash, ipHash: _ip, ...rest } = s;
  return { ...rest, events };
}

export async function addSubmissionNote(db: Db, actor: Actor, id: string, note: string) {
  await requirePermission(db, actor, "submission.review", "owner_submission");
  const text = note.trim();
  if (text.length < 3) throw new SubmissionError("Write the note first.");
  if (text.length > 2000) throw new SubmissionError("Keep the note under 2,000 characters.");
  const [s] = await db.select({ id: ownerSubmissions.id }).from(ownerSubmissions).where(eq(ownerSubmissions.id, id));
  if (!s) throw new SubmissionError("Submission not found.");
  await db.insert(submissionEvents).values({ submissionId: id, kind: "note", note: text, actorUserId: actor.userId });
  await writeAudit(db, { actorUserId: actor.userId, action: "submission.note_added", entityType: "owner_submission", entityId: id });
}

/**
 * Moves a submission along its flow. Contacting and reviewing need submission.review.
 * Accepting (which makes a draft property) and declining need submission.approve.
 */
export async function changeSubmissionStatus(db: Db, actor: Actor, id: string, to: SubmissionStatus, opts: { note?: string; reason?: string } = {}) {
  const needsApprove = to === "accepted" || to === "declined";
  await requirePermission(db, actor, needsApprove ? "submission.approve" : "submission.review", "owner_submission");
  const note = (opts.note ?? "").trim().slice(0, 2000);
  const reason = (opts.reason ?? "").trim().slice(0, 500);
  if (to === "declined" && reason.length < 5) throw new SubmissionError("Give a reason for declining, so the record is clear.");

  const result = await db.transaction(async (tx) => {
    const [s] = await tx.select().from(ownerSubmissions).where(eq(ownerSubmissions.id, id)).for("update");
    if (!s) throw new SubmissionError("Submission not found.");
    if (!SUBMISSION_FLOW[s.status].includes(to)) throw new SubmissionError(`A submission that is ${s.status.replace("_", " ")} cannot be moved to ${to.replace("_", " ")}.`);

    let propertyId: string | null = s.convertedPropertyId;
    let reference: string | null = null;
    if (to === "accepted") {
      const typeLabel = PROPERTY_TYPES[s.category].find((t) => t.value === s.propertyType)?.label ?? "Property";
      const where = s.neighbourhood || s.city;
      const verb = s.listingType === "sale" ? "for sale" : s.listingType === "rent" ? "to rent" : "for lease";
      const p = await insertDraftProperty(
        tx as unknown as Db,
        actor.userId,
        {
          title: `${typeLabel} ${verb} in ${where}`,
          description: s.description,
          category: s.category,
          propertyType: s.propertyType,
          listingType: s.listingType,
          priceMinor: s.expectedPriceMinor,
          currency: s.currency,
          rentPeriod: s.rentPeriod,
          region: s.region as (typeof REGIONS)[number],
          city: s.city,
          neighbourhood: s.neighbourhood,
        },
        `Created from owner submission ${s.reference}`,
      );
      propertyId = p.id;
      reference = p.reference;
    }
    await tx
      .update(ownerSubmissions)
      .set({ status: to, declineReason: to === "declined" ? reason : s.declineReason, convertedPropertyId: propertyId, updatedAt: new Date() })
      .where(eq(ownerSubmissions.id, id));
    await tx.insert(submissionEvents).values({ submissionId: id, kind: to === "accepted" ? "converted" : "status", fromStatus: s.status, toStatus: to, note: to === "declined" ? reason : note, actorUserId: actor.userId });
    return { from: s.status, propertyId, propertyReference: reference };
  });
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: "submission.status_changed",
    entityType: "owner_submission",
    entityId: id,
    before: { status: result.from },
    after: { status: to, propertyId: result.propertyId },
  });
  return result;
}

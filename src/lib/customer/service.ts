import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { appointments, customers, enquiries, properties, savedProperties, savedSearches, sessions, users } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/auth/password";
import { revokeAllSessions } from "@/lib/auth/session";
import { hashAddress, takeRateLimit } from "@/lib/rate-limit";
import { normalisePhone } from "@/lib/submission/service";
import { isPubliclyVisible } from "@/lib/property/lifecycle";
import type { PropertyStatus } from "@/lib/property/lifecycle";
import { ACCOUNT_CONSENT_VERSION, DELETED_EMAIL_DOMAIN, MAX_SAVED, customerEnquiryLabel } from "./constants";
import { sendEmailConfirmation } from "./verify";

export class CustomerError extends Error {}

const signUpFields = z
  .object({
    name: z.string().trim().min(2, "Enter your name.").max(100, "Keep the name under 100 characters."),
    email: z.string().trim().max(254).pipe(z.string().email("Enter a valid email address.")),
    phone: z.string().trim().max(30).optional().default(""),
    password: z.string().max(200, "Use fewer than 200 characters."),
    consent: z.literal(true, "Please tick the box to agree before creating your account."),
  })
  .strict();
export type SignUpInput = z.input<typeof signUpFields>;

/**
 * Creates a customer account. There is no email check yet (no email can be sent), so an account proves nothing about who owns
 * the address, and nothing is ever linked to it by email or phone. Enquiries join an account only when sent while signed in.
 */
export async function registerCustomer(db: Db, raw: SignUpInput, ctx: { ip?: string | null } = {}) {
  const parsed = signUpFields.safeParse(raw);
  if (!parsed.success) throw new CustomerError(parsed.error.issues[0]?.message ?? "Some details are not valid.");
  const d = parsed.data;
  const problem = passwordProblem(d.password);
  if (problem) throw new CustomerError(problem);
  let phone: string | null = null;
  if (d.phone) {
    phone = normalisePhone(d.phone);
    if (!phone) throw new CustomerError("That phone number does not look right. Leave it blank or use a number like 024 123 4567.");
  }
  if (!(await takeRateLimit(db, `signup:ip:${hashAddress(ctx.ip)}`, 5, 3600))) throw new CustomerError("Too many accounts were made from here. Please try again later.");

  const hash = await hashPassword(d.password);
  const id = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"signup:" + d.email.toLowerCase()}))`);
    const [taken] = await tx.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = lower(${d.email})`);
    if (taken) throw new CustomerError("An account with this email already exists. Sign in instead.");
    const [u] = await tx.insert(users).values({ email: d.email, passwordHash: hash, kind: "customer" }).returning({ id: users.id });
    await tx.insert(customers).values({ userId: u.id, fullName: d.name, phone, consentAt: new Date(), consentVersion: ACCOUNT_CONSENT_VERSION });
    return u.id;
  });
  await writeAudit(db, { actorUserId: id, action: "customer.registered", entityType: "customer", entityId: id, ip: hashAddress(ctx.ip) });
  try {
    await sendEmailConfirmation(db, id);
  } catch (e) {
    console.error("[notify] could not queue the email confirmation", e);
  }
  return { userId: id };
}

export async function getProfile(db: Db, userId: string) {
  const [r] = await db
    .select({ userId: customers.userId, name: customers.fullName, phone: customers.phone, email: users.email, emailVerifiedAt: users.emailVerifiedAt, createdAt: customers.createdAt, closedAt: customers.closedAt })
    .from(customers)
    .innerJoin(users, eq(users.id, customers.userId))
    .where(eq(customers.userId, userId));
  return r && !r.closedAt ? r : null;
}

export async function updateProfile(db: Db, userId: string, raw: { name: string; phone: string }) {
  const name = raw.name.trim();
  if (name.length < 2 || name.length > 100) throw new CustomerError("Enter your name.");
  let phone: string | null = null;
  if (raw.phone.trim()) {
    phone = normalisePhone(raw.phone);
    if (!phone) throw new CustomerError("That phone number does not look right.");
  }
  const done = await db.update(customers).set({ fullName: name, phone }).where(and(eq(customers.userId, userId), isNull(customers.closedAt))).returning({ id: customers.userId });
  if (!done.length) throw new CustomerError("Account not found.");
  await writeAudit(db, { actorUserId: userId, action: "customer.profile_updated", entityType: "customer", entityId: userId });
}

export async function changePassword(db: Db, userId: string, current: string, next: string) {
  const problem = passwordProblem(next);
  if (problem) throw new CustomerError(problem);
  const [u] = await db.select().from(users).where(and(eq(users.id, userId), eq(users.kind, "customer")));
  if (!u || !(await verifyPassword(u.passwordHash, current))) throw new CustomerError("Your current password is not correct.");
  await db.update(users).set({ passwordHash: await hashPassword(next), updatedAt: new Date() }).where(eq(users.id, userId));
  await revokeAllSessions(db, userId); // other devices sign out; the caller signs this one in again
  await writeAudit(db, { actorUserId: userId, action: "customer.password_changed", entityType: "customer", entityId: userId });
}

/** Saves a property to the customer's list. Only a property visible on the site can be saved. */
export async function saveProperty(db: Db, userId: string, propertyId: string) {
  const [p] = await db.select({ status: properties.status }).from(properties).where(eq(properties.id, propertyId));
  if (!p || !isPubliclyVisible(p.status as PropertyStatus)) throw new CustomerError("That property is not available to save.");
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"saved:" + userId}))`);
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(savedProperties).where(eq(savedProperties.userId, userId));
    const [already] = await tx.select({ id: savedProperties.propertyId }).from(savedProperties).where(and(eq(savedProperties.userId, userId), eq(savedProperties.propertyId, propertyId)));
    if (already) return;
    if (n >= MAX_SAVED) throw new CustomerError(`You can save up to ${MAX_SAVED} properties. Remove one first.`);
    await tx.insert(savedProperties).values({ userId, propertyId });
  });
}

export async function unsaveProperty(db: Db, userId: string, propertyId: string) {
  await db.delete(savedProperties).where(and(eq(savedProperties.userId, userId), eq(savedProperties.propertyId, propertyId)));
}

export async function isSaved(db: Db, userId: string, propertyId: string): Promise<boolean> {
  const [r] = await db.select({ id: savedProperties.propertyId }).from(savedProperties).where(and(eq(savedProperties.userId, userId), eq(savedProperties.propertyId, propertyId)));
  return !!r;
}

/** Property ids in the order saved, newest first. */
export async function savedIds(db: Db, userId: string): Promise<string[]> {
  const rows = await db.select({ id: savedProperties.propertyId }).from(savedProperties).where(eq(savedProperties.userId, userId)).orderBy(desc(savedProperties.savedAt));
  return rows.map((r) => r.id);
}

/**
 * A customer's own enquiries, in plain words. Staff notes, staff names, assignment and internal steps are never included.
 * Only enquiries sent while signed in to this account appear.
 */
export async function myEnquiries(db: Db, userId: string) {
  const rows = await db
    .select({
      id: enquiries.id,
      reference: enquiries.reference,
      status: enquiries.status,
      createdAt: enquiries.createdAt,
      propertyId: enquiries.propertyId,
      propertyReference: properties.reference,
      propertyTitle: properties.title,
      propertySlug: properties.slug,
      propertyStatus: properties.status,
    })
    .from(enquiries)
    .leftJoin(properties, eq(properties.id, enquiries.propertyId))
    .where(eq(enquiries.customerUserId, userId))
    .orderBy(desc(enquiries.createdAt))
    .limit(100);
  const ids = rows.map((r) => r.id);
  const viewings = ids.length
    ? await db
        .select({ enquiryId: appointments.enquiryId, scheduledAt: appointments.scheduledAt, durationMinutes: appointments.durationMinutes, status: appointments.status })
        .from(appointments)
        .where(inArray(appointments.enquiryId, ids))
        .orderBy(asc(appointments.scheduledAt))
    : [];
  return rows.map((r) => ({
    reference: r.reference,
    label: customerEnquiryLabel(r.status),
    sentAt: r.createdAt,
    property: r.propertyReference && r.propertyTitle && r.propertySlug && isPubliclyVisible(r.propertyStatus as PropertyStatus) ? { reference: r.propertyReference, title: r.propertyTitle, slug: r.propertySlug } : r.propertyReference ? { reference: r.propertyReference, title: r.propertyTitle ?? "", slug: null } : null,
    viewings: viewings.filter((v) => v.enquiryId === r.id).map((v) => ({ at: v.scheduledAt, minutes: v.durationMinutes, status: v.status })),
  }));
}

/** Everything held about the customer, for them to download. Staff notes are business records and are not included. */
export async function exportMyData(db: Db, userId: string) {
  const profile = await getProfile(db, userId);
  if (!profile) throw new CustomerError("Account not found.");
  const saved = await db.select({ reference: properties.reference, title: properties.title, savedAt: savedProperties.savedAt }).from(savedProperties).innerJoin(properties, eq(properties.id, savedProperties.propertyId)).where(eq(savedProperties.userId, userId)).orderBy(desc(savedProperties.savedAt));
  const sent = await db
    .select({ reference: enquiries.reference, name: enquiries.name, phone: enquiries.phone, email: enquiries.email, message: enquiries.message, preferredContact: enquiries.preferredContact, sentAt: enquiries.createdAt, propertyReference: properties.reference, consentAt: enquiries.consentAt, consentVersion: enquiries.consentVersion })
    .from(enquiries)
    .leftJoin(properties, eq(properties.id, enquiries.propertyId))
    .where(eq(enquiries.customerUserId, userId))
    .orderBy(desc(enquiries.createdAt));
  await writeAudit(db, { actorUserId: userId, action: "customer.exported", entityType: "customer", entityId: userId });
  return { generatedAt: new Date().toISOString(), account: { name: profile.name, email: profile.email, phone: profile.phone, createdAt: profile.createdAt }, savedProperties: saved, enquiries: sent };
}

/**
 * Closes the account. The person's name, phone and email are erased in place and they can no longer sign in, but the rows stay so
 * the history of enquiries (which are business records, kept permanently) still points at a valid user. Saved properties are removed.
 * The enquiry rows keep the details that were typed into the form; that is stated on the screen and in the status document.
 */
export async function closeAccount(db: Db, userId: string, password: string) {
  const [u] = await db.select().from(users).where(and(eq(users.id, userId), eq(users.kind, "customer")));
  if (!u || u.status !== "active" || !(await verifyPassword(u.passwordHash, password))) throw new CustomerError("Your password is not correct.");
  await db.transaction(async (tx) => {
    await tx.delete(savedProperties).where(eq(savedProperties.userId, userId));
    await tx.update(savedSearches).set({ stoppedAt: new Date() }).where(and(eq(savedSearches.userId, userId), isNull(savedSearches.stoppedAt)));
    await tx.update(customers).set({ fullName: "Closed account", phone: null, closedAt: new Date() }).where(eq(customers.userId, userId));
    await tx
      .update(users)
      .set({ email: `closed-${userId}@${DELETED_EMAIL_DOMAIN}`, passwordHash: await hashPassword(randomBytes(32).toString("base64url")), status: "deactivated", updatedAt: new Date() })
      .where(eq(users.id, userId));
    await tx.update(sessions).set({ revokedAt: new Date() }).where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  });
  await writeAudit(db, { actorUserId: userId, action: "customer.closed", entityType: "customer", entityId: userId });
}

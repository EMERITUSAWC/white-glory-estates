import { and, asc, desc, eq, gte, ilike, inArray, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { appointments, employees, enquiries, enquiryEvents, properties, users } from "@/db/schema";
import type { Db } from "@/db/client";
import { writeAudit } from "@/lib/audit";
import { requirePermission, type Actor } from "@/lib/rbac/access";
import { hashAddress, takeRateLimit } from "@/lib/rate-limit";
import { normalisePhone } from "@/lib/submission/service";
import { isClosedDeal, isPubliclyVisible, type PropertyStatus } from "@/lib/property/lifecycle";
import { formatDate } from "@/lib/locale";
import { onEnquiryAssigned, onEnquiryReceived, onViewingChanged } from "@/lib/notify/alerts";
import {
  CONTACT_METHODS,
  ENQUIRY_CONSENT_VERSION,
  ENQUIRY_FLOW,
  ENQUIRY_STATUSES,
  OPEN_ENQUIRY_STATUSES,
  STAFF_SOURCES,
  type AppointmentStatus,
  type EnquiryStatus,
} from "./constants";

export class EnquiryError extends Error {}

const baseFields = {
  name: z.string().trim().min(2, "Enter your name.").max(100),
  phone: z.string().trim().max(30),
  email: z.string().trim().max(254).optional().default(""),
  message: z.string().trim().max(1000, "Keep the message under 1,000 characters.").default(""),
  preferredContact: z.enum(CONTACT_METHODS, "Choose how we should reach you.").default("phone"),
};

function checkContact(d: { phone: string; email: string }) {
  const phone = normalisePhone(d.phone);
  if (!phone) throw new EnquiryError("Enter a phone number we can reach you on, for example 024 123 4567.");
  if (d.email && !z.string().email().safeParse(d.email).success) throw new EnquiryError("That email address does not look right.");
  return phone;
}

/** The staff member a new enquiry about a property goes to: the property's agent, if that person is still active. */
async function defaultAssignee(db: Db, agentUserId: string | null): Promise<string | null> {
  if (!agentUserId) return null;
  const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, agentUserId), eq(users.status, "active")));
  return u?.id ?? null;
}

/** Puts a new enquiry in, or, when the same phone number already has an open enquiry about the same property, adds the message to it. */
async function insertOrMerge(
  db: Db,
  v: {
    propertyId: string | null;
    name: string;
    phone: string;
    email: string;
    message: string;
    preferredContact: (typeof CONTACT_METHODS)[number];
    source: (typeof enquiries.$inferInsert)["source"];
    consent: boolean;
    ipHash?: string | null;
    createdBy?: string | null;
    customerUserId?: string | null;
    assignedTo: string | null;
  },
) {
  return db.transaction(async (tx) => {
    // One enquiry at a time per phone number, so two quick sends cannot both create a row.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"enquiry:" + v.phone}))`);
    const same = v.propertyId ? eq(enquiries.propertyId, v.propertyId) : isNull(enquiries.propertyId);
    const [existing] = await tx
      .select()
      .from(enquiries)
      .where(and(eq(enquiries.phone, v.phone), same, v.customerUserId ? eq(enquiries.customerUserId, v.customerUserId) : isNull(enquiries.customerUserId), inArray(enquiries.status, OPEN_ENQUIRY_STATUSES)))
      .orderBy(desc(enquiries.createdAt))
      .limit(1);
    if (existing) {
      await tx.insert(enquiryEvents).values({
        enquiryId: existing.id,
        kind: "repeat",
        note: v.message ? `Sent again by ${v.source === "website" ? "the website form" : "staff"}: ${v.message}` : "Sent again with no message",
        actorUserId: v.createdBy ?? null,
      });
      await tx.update(enquiries).set({ updatedAt: new Date() }).where(eq(enquiries.id, existing.id));
      return { row: existing, merged: true };
    }
    const [row] = await tx
      .insert(enquiries)
      .values({
        propertyId: v.propertyId,
        name: v.name,
        phone: v.phone,
        email: v.email || null,
        message: v.message,
        preferredContact: v.preferredContact,
        source: v.source,
        consentAt: v.consent ? new Date() : null,
        consentVersion: v.consent ? ENQUIRY_CONSENT_VERSION : null,
        ipHash: v.ipHash ?? null,
        assignedTo: v.assignedTo,
        createdBy: v.createdBy ?? null,
        customerUserId: v.customerUserId ?? null,
      })
      .returning();
    await tx.insert(enquiryEvents).values({
      enquiryId: row.id,
      kind: "created",
      toStatus: "new",
      note: v.source === "website" ? "Received through the website form" : "Recorded by staff",
      actorUserId: v.createdBy ?? null,
    });
    return { row, merged: false };
  });
}

const publicFields = z.object({ ...baseFields, propertyId: z.string().uuid(), consent: z.literal(true, "Please tick the box to agree before sending.") }).strict();
export type PublicEnquiryInput = z.input<typeof publicFields>;

/** The public enquiry form. Anyone may send one about a property that is visible on the site. */
/** `customerUserId` comes from the signed-in session, never from the form, so nobody can attach an enquiry to someone else's account. */
export async function submitEnquiry(db: Db, raw: PublicEnquiryInput, ctx: { ip?: string | null; customerUserId?: string | null } = {}) {
  const parsed = publicFields.safeParse(raw);
  if (!parsed.success) throw new EnquiryError(parsed.error.issues[0]?.message ?? "Some details are not valid.");
  const d = parsed.data;
  const phone = checkContact(d);

  const [p] = await db.select({ id: properties.id, status: properties.status, agentUserId: properties.agentUserId, reference: properties.reference }).from(properties).where(eq(properties.id, d.propertyId));
  if (!p || !isPubliclyVisible(p.status as PropertyStatus)) throw new EnquiryError("That property is not available to enquire about.");

  const ipHash = hashAddress(ctx.ip);
  if (!(await takeRateLimit(db, `enquiry:ip:${ipHash}`, 6, 3600)) || !(await takeRateLimit(db, `enquiry:phone:${hashAddress(phone)}`, 5, 24 * 3600))) {
    throw new EnquiryError("You have sent several already. Please wait a while, or call us.");
  }

  const { row, merged } = await insertOrMerge(db, {
    propertyId: p.id,
    name: d.name,
    phone,
    email: d.email,
    message: d.message,
    preferredContact: d.preferredContact,
    source: "website",
    consent: true,
    ipHash,
    customerUserId: ctx.customerUserId ?? null,
    assignedTo: await defaultAssignee(db, p.agentUserId),
  });
  await writeAudit(db, { action: merged ? "enquiry.repeated" : "enquiry.received", entityType: "enquiry", entityId: row.id, after: { reference: row.reference }, ip: ipHash });
  if (!merged) await onEnquiryReceived(db, row.id);
  return { reference: row.reference, propertyReference: p.reference };
}

const staffFields = z
  .object({
    ...baseFields,
    source: z.enum(STAFF_SOURCES, "Say how the enquiry reached us."),
    propertyReference: z.string().trim().max(20).optional().default(""),
  })
  .strict();
export type StaffEnquiryInput = z.input<typeof staffFields>;

/** A phone call or walk-in recorded by staff. */
export async function createStaffEnquiry(db: Db, actor: Actor, raw: StaffEnquiryInput) {
  await requirePermission(db, actor, "enquiry.manage", "enquiry");
  const parsed = staffFields.safeParse(raw);
  if (!parsed.success) throw new EnquiryError(parsed.error.issues[0]?.message ?? "Some details are not valid.");
  const d = parsed.data;
  const phone = checkContact(d);
  let propertyId: string | null = null;
  let agent: string | null = null;
  if (d.propertyReference) {
    const [p] = await db.select({ id: properties.id, agentUserId: properties.agentUserId }).from(properties).where(eq(properties.reference, d.propertyReference.toUpperCase()));
    if (!p) throw new EnquiryError(`No property has the reference ${d.propertyReference.toUpperCase()}.`);
    propertyId = p.id;
    agent = await defaultAssignee(db, p.agentUserId);
  }
  const { row, merged } = await insertOrMerge(db, {
    propertyId,
    name: d.name,
    phone,
    email: d.email,
    message: d.message,
    preferredContact: d.preferredContact,
    source: d.source,
    consent: false,
    createdBy: actor.userId,
    assignedTo: agent ?? actor.userId,
  });
  await writeAudit(db, { actorUserId: actor.userId, action: merged ? "enquiry.repeated" : "enquiry.recorded", entityType: "enquiry", entityId: row.id, after: { reference: row.reference } });
  return { id: row.id, reference: row.reference, merged };
}

export type EnquiryFilter = { tab?: "new" | "mine" | "open" | "unassigned" | "closed" | "all"; q?: string };

export async function listEnquiries(db: Db, actor: Actor, f: EnquiryFilter = {}) {
  await requirePermission(db, actor, "enquiry.view", "enquiry");
  const where: SQL[] = [];
  const open = inArray(enquiries.status, OPEN_ENQUIRY_STATUSES);
  switch (f.tab) {
    case "new": where.push(eq(enquiries.status, "new")); break;
    case "mine": where.push(open, eq(enquiries.assignedTo, actor.userId)); break;
    case "unassigned": where.push(open, isNull(enquiries.assignedTo)); break;
    case "closed": where.push(inArray(enquiries.status, ["won", "lost", "spam"])); break;
    case "all": break;
    default: where.push(open);
  }
  const q = f.q?.trim().slice(0, 80);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push(or(ilike(enquiries.reference, like), ilike(enquiries.name, like), ilike(enquiries.phone, like), ilike(properties.reference, like))!);
  }
  return db
    .select({
      id: enquiries.id,
      reference: enquiries.reference,
      name: enquiries.name,
      phone: enquiries.phone,
      status: enquiries.status,
      source: enquiries.source,
      createdAt: enquiries.createdAt,
      assignedTo: enquiries.assignedTo,
      assigneeName: employees.fullName,
      propertyId: enquiries.propertyId,
      propertyReference: properties.reference,
      propertyTitle: properties.title,
    })
    .from(enquiries)
    .leftJoin(properties, eq(properties.id, enquiries.propertyId))
    .leftJoin(employees, eq(employees.userId, enquiries.assignedTo))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(enquiries.createdAt))
    .limit(200);
}

/** Opening an enquiry shows a customer's contact details, so each opening is recorded. */
export async function getEnquiry(db: Db, actor: Actor, id: string) {
  await requirePermission(db, actor, "enquiry.view", "enquiry");
  const [e] = await db.select().from(enquiries).where(eq(enquiries.id, id));
  if (!e) return null;
  const events = await db
    .select({ id: enquiryEvents.id, kind: enquiryEvents.kind, from: enquiryEvents.fromStatus, to: enquiryEvents.toStatus, note: enquiryEvents.note, at: enquiryEvents.at, actor: employees.fullName })
    .from(enquiryEvents)
    .leftJoin(employees, eq(employees.userId, enquiryEvents.actorUserId))
    .where(eq(enquiryEvents.enquiryId, id))
    .orderBy(asc(enquiryEvents.at));
  const appts = await db
    .select({ id: appointments.id, scheduledAt: appointments.scheduledAt, durationMinutes: appointments.durationMinutes, status: appointments.status, note: appointments.note, cancelReason: appointments.cancelReason, agentUserId: appointments.agentUserId, agentName: employees.fullName, propertyId: appointments.propertyId })
    .from(appointments)
    .leftJoin(employees, eq(employees.userId, appointments.agentUserId))
    .where(eq(appointments.enquiryId, id))
    .orderBy(desc(appointments.scheduledAt));
  let property: { id: string; reference: string; title: string; status: PropertyStatus } | null = null;
  if (e.propertyId) {
    const [p] = await db.select({ id: properties.id, reference: properties.reference, title: properties.title, status: properties.status }).from(properties).where(eq(properties.id, e.propertyId));
    property = p ? { ...p, status: p.status as PropertyStatus } : null;
  }
  await writeAudit(db, { actorUserId: actor.userId, action: "enquiry.viewed", entityType: "enquiry", entityId: id });
  const { ipHash: _ip, ...rest } = e;
  return { ...rest, events, appointments: appts, property };
}

export async function addEnquiryNote(db: Db, actor: Actor, id: string, note: string) {
  await requirePermission(db, actor, "enquiry.manage", "enquiry");
  const text = note.trim();
  if (text.length < 3) throw new EnquiryError("Write the note first.");
  if (text.length > 2000) throw new EnquiryError("Keep the note under 2,000 characters.");
  const [e] = await db.select({ id: enquiries.id }).from(enquiries).where(eq(enquiries.id, id));
  if (!e) throw new EnquiryError("Enquiry not found.");
  await db.insert(enquiryEvents).values({ enquiryId: id, kind: "note", note: text, actorUserId: actor.userId });
  await writeAudit(db, { actorUserId: actor.userId, action: "enquiry.note_added", entityType: "enquiry", entityId: id });
}

/** Moves an enquiry along its flow inside a transaction that already holds the row. */
async function moveStatus(tx: Db, actor: Actor, e: typeof enquiries.$inferSelect, to: EnquiryStatus, note: string, lostReason?: string) {
  const firstResponse = e.status === "new" && to !== "new" && to !== "spam" && !e.firstResponseAt;
  await tx
    .update(enquiries)
    .set({
      status: to,
      lostReason: to === "lost" ? lostReason ?? "" : e.lostReason,
      firstResponseAt: firstResponse ? new Date() : e.firstResponseAt,
      updatedAt: new Date(),
    })
    .where(eq(enquiries.id, e.id));
  await tx.insert(enquiryEvents).values({ enquiryId: e.id, kind: "status", fromStatus: e.status, toStatus: to, note, actorUserId: actor.userId });
}

export async function changeEnquiryStatus(db: Db, actor: Actor, id: string, to: EnquiryStatus, opts: { note?: string; reason?: string } = {}) {
  await requirePermission(db, actor, "enquiry.manage", "enquiry");
  if (!(ENQUIRY_STATUSES as readonly string[]).includes(to)) throw new EnquiryError("Choose a status.");
  const note = (opts.note ?? "").trim().slice(0, 2000);
  const reason = (opts.reason ?? "").trim().slice(0, 500);
  if (to === "lost" && reason.length < 5) throw new EnquiryError("Say why this enquiry was lost, so the record is clear.");
  if (to === "viewing_booked") throw new EnquiryError("A viewing is booked by scheduling it in the viewings section.");
  const from = await db.transaction(async (tx) => {
    const [e] = await tx.select().from(enquiries).where(eq(enquiries.id, id)).for("update");
    if (!e) throw new EnquiryError("Enquiry not found.");
    if (!ENQUIRY_FLOW[e.status].includes(to)) throw new EnquiryError(`An enquiry that is ${e.status.replace("_", " ")} cannot be moved to ${to.replace("_", " ")}.`);
    await moveStatus(tx as unknown as Db, actor, e, to, to === "lost" ? reason : note, reason);
    return e.status;
  });
  await writeAudit(db, { actorUserId: actor.userId, action: "enquiry.status_changed", entityType: "enquiry", entityId: id, before: { status: from }, after: { status: to } });
}

export async function assignEnquiry(db: Db, actor: Actor, id: string, userId: string | null) {
  await requirePermission(db, actor, "enquiry.assign", "enquiry");
  if (userId) {
    const [u] = await db.select({ id: users.id }).from(users).innerJoin(employees, eq(employees.userId, users.id)).where(and(eq(users.id, userId), eq(users.status, "active")));
    if (!u) throw new EnquiryError("Choose an active member of staff.");
  }
  const result = await db.transaction(async (tx) => {
    const [e] = await tx.select().from(enquiries).where(eq(enquiries.id, id)).for("update");
    if (!e) throw new EnquiryError("Enquiry not found.");
    if (e.assignedTo === userId) return null;
    await tx.update(enquiries).set({ assignedTo: userId, updatedAt: new Date() }).where(eq(enquiries.id, id));
    let who = "nobody";
    if (userId) {
      const [n] = await tx.select({ n: employees.fullName }).from(employees).where(eq(employees.userId, userId));
      who = n?.n ?? "a colleague";
    }
    await tx.insert(enquiryEvents).values({ enquiryId: id, kind: "assigned", note: `Assigned to ${who}`, actorUserId: actor.userId });
    return e.assignedTo;
  });
  if (result !== null || userId === null) await writeAudit(db, { actorUserId: actor.userId, action: "enquiry.assigned", entityType: "enquiry", entityId: id, after: { assignedTo: userId } });
  // Tell the new owner, unless they gave it to themselves.
  if (result !== null && userId && userId !== actor.userId) await onEnquiryAssigned(db, id, userId);
}

const MAX_DAYS_AHEAD = 120;

/**
 * Books a viewing. The property must be one a customer can still view, the time must be in the future, and the
 * agent must not already have another viewing that overlaps it. Booking moves a new or contacted enquiry to "viewing booked".
 */
export async function scheduleAppointment(
  db: Db,
  actor: Actor,
  enquiryId: string,
  input: { scheduledAt: Date; durationMinutes?: number; agentUserId: string; note?: string; propertyId?: string },
) {
  await requirePermission(db, actor, "appointment.manage", "appointment");
  const duration = input.durationMinutes ?? 45;
  if (!Number.isInteger(duration) || duration < 15 || duration > 240) throw new EnquiryError("A viewing must last between 15 minutes and 4 hours.");
  if (Number.isNaN(input.scheduledAt.getTime())) throw new EnquiryError("Choose a date and time.");
  const now = Date.now();
  if (input.scheduledAt.getTime() <= now) throw new EnquiryError("Choose a time in the future.");
  if (input.scheduledAt.getTime() > now + MAX_DAYS_AHEAD * 86400_000) throw new EnquiryError(`Choose a date within the next ${MAX_DAYS_AHEAD} days.`);
  const note = (input.note ?? "").trim().slice(0, 500);

  const [agent] = await db.select({ id: users.id }).from(users).innerJoin(employees, eq(employees.userId, users.id)).where(and(eq(users.id, input.agentUserId), eq(users.status, "active")));
  if (!agent) throw new EnquiryError("Choose an active member of staff to take the viewing.");

  const created = await db.transaction(async (tx) => {
    const [e] = await tx.select().from(enquiries).where(eq(enquiries.id, enquiryId)).for("update");
    if (!e) throw new EnquiryError("Enquiry not found.");
    if (!OPEN_ENQUIRY_STATUSES.includes(e.status)) throw new EnquiryError("This enquiry is closed. Reopen it before booking a viewing.");
    const propertyId = input.propertyId ?? e.propertyId;
    if (!propertyId) throw new EnquiryError("This enquiry is not about a property. Choose the property to view.");
    const [p] = await tx.select({ id: properties.id, status: properties.status, title: properties.title, reference: properties.reference }).from(properties).where(eq(properties.id, propertyId));
    if (!p) throw new EnquiryError("Property not found.");
    const ps = p.status as PropertyStatus;
    if (!isPubliclyVisible(ps) || isClosedDeal(ps)) throw new EnquiryError(`${p.reference} is ${ps.replace("_", " ")}, so it cannot be viewed.`);

    // Bookings for one agent are checked one at a time, so two staff cannot double-book the same person.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"appt:" + input.agentUserId}))`);
    const start = input.scheduledAt;
    const end = new Date(start.getTime() + duration * 60_000);
    const clash = await tx
      .select({ id: appointments.id, at: appointments.scheduledAt })
      .from(appointments)
      .where(
        and(
          eq(appointments.agentUserId, input.agentUserId),
          eq(appointments.status, "scheduled"),
          lt(appointments.scheduledAt, end),
          sql`${appointments.scheduledAt} + (${appointments.durationMinutes} * interval '1 minute') > ${start}`,
        ),
      )
      .limit(1);
    if (clash.length) throw new EnquiryError("That person already has a viewing at that time. Choose another time or another agent.");

    const [a] = await tx.insert(appointments).values({ enquiryId, propertyId, agentUserId: input.agentUserId, scheduledAt: start, durationMinutes: duration, note, createdBy: actor.userId }).returning();
    await tx.insert(enquiryEvents).values({ enquiryId, kind: "appointment", note: `Viewing of ${p.reference} booked for ${formatDate(start, "weekdayYearTime")}`, actorUserId: actor.userId });
    if (e.status === "new" || e.status === "contacted") await moveStatus(tx as unknown as Db, actor, e, "viewing_booked", "A viewing was booked");
    return a;
  });
  await writeAudit(db, { actorUserId: actor.userId, action: "appointment.scheduled", entityType: "appointment", entityId: created.id, after: { enquiryId, at: created.scheduledAt } });
  await onViewingChanged(db, created.id, "booked");
  return created;
}

/** Marks a viewing done, missed or cancelled. It cannot be marked done or missed before it starts. */
export async function updateAppointment(db: Db, actor: Actor, id: string, to: Exclude<AppointmentStatus, "scheduled">, opts: { reason?: string; note?: string } = {}) {
  await requirePermission(db, actor, "appointment.manage", "appointment");
  const reason = (opts.reason ?? "").trim().slice(0, 500);
  if (to === "cancelled" && reason.length < 3) throw new EnquiryError("Say why the viewing was cancelled.");
  await db.transaction(async (tx) => {
    const [a] = await tx.select().from(appointments).where(eq(appointments.id, id)).for("update");
    if (!a) throw new EnquiryError("Viewing not found.");
    if (a.status !== "scheduled") throw new EnquiryError("That viewing has already been closed.");
    if ((to === "completed" || to === "no_show") && a.scheduledAt.getTime() > Date.now()) throw new EnquiryError("This viewing has not started yet.");
    await tx.update(appointments).set({ status: to, cancelReason: to === "cancelled" ? reason : null, note: opts.note?.trim() ? opts.note.trim().slice(0, 500) : a.note, updatedAt: new Date() }).where(eq(appointments.id, id));
    const text = to === "completed" ? "Viewing done" : to === "no_show" ? "Viewing missed: the customer did not come" : `Viewing cancelled: ${reason}`;
    await tx.insert(enquiryEvents).values({ enquiryId: a.enquiryId, kind: "appointment", note: opts.note?.trim() ? `${text}. ${opts.note.trim().slice(0, 500)}` : text, actorUserId: actor.userId });
  });
  await writeAudit(db, { actorUserId: actor.userId, action: `appointment.${to}`, entityType: "appointment", entityId: id });
  if (to === "cancelled") await onViewingChanged(db, id, "cancelled");
}

/** Upcoming and recent viewings for the viewings page. */
export async function listAppointments(db: Db, actor: Actor, f: { scope?: "upcoming" | "past" | "mine" } = {}) {
  await requirePermission(db, actor, "enquiry.view", "appointment");
  const where: SQL[] = [];
  if (f.scope === "past") where.push(lt(appointments.scheduledAt, new Date()));
  else where.push(or(gte(appointments.scheduledAt, new Date()), eq(appointments.status, "scheduled"))!);
  if (f.scope === "mine") where.push(eq(appointments.agentUserId, actor.userId));
  return db
    .select({
      id: appointments.id,
      scheduledAt: appointments.scheduledAt,
      durationMinutes: appointments.durationMinutes,
      status: appointments.status,
      agentName: employees.fullName,
      enquiryId: enquiries.id,
      enquiryReference: enquiries.reference,
      customer: enquiries.name,
      propertyReference: properties.reference,
      propertyTitle: properties.title,
    })
    .from(appointments)
    .innerJoin(enquiries, eq(enquiries.id, appointments.enquiryId))
    .innerJoin(properties, eq(properties.id, appointments.propertyId))
    .leftJoin(employees, eq(employees.userId, appointments.agentUserId))
    .where(and(...where))
    .orderBy(f.scope === "past" ? desc(appointments.scheduledAt) : asc(appointments.scheduledAt))
    .limit(200);
}

/** Numbers for the dashboard. */
export async function enquiryCounts(db: Db, actor: Actor, waitingHours = 24) {
  await requirePermission(db, actor, "enquiry.view", "enquiry");
  const cutoff = new Date(Date.now() - waitingHours * 3600_000);
  const rows = await db.select({ status: enquiries.status, assignedTo: enquiries.assignedTo, createdAt: enquiries.createdAt }).from(enquiries).where(inArray(enquiries.status, OPEN_ENQUIRY_STATUSES));
  const startOfDay = new Date(); startOfDay.setUTCHours(0, 0, 0, 0);
  const endOfDay = new Date(startOfDay.getTime() + 86400_000);
  const today = await db.select({ id: appointments.id }).from(appointments).where(and(eq(appointments.status, "scheduled"), gte(appointments.scheduledAt, startOfDay), lte(appointments.scheduledAt, endOfDay)));
  return {
    newCount: rows.filter((r) => r.status === "new").length,
    waiting: rows.filter((r) => r.status === "new" && r.createdAt < cutoff).length,
    unassigned: rows.filter((r) => !r.assignedTo).length,
    mine: rows.filter((r) => r.assignedTo === actor.userId).length,
    viewingsToday: today.length,
  };
}


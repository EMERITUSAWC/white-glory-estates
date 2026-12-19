import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { employees, properties, propertyMedia, propertyStatusHistory, users } from "@/db/schema";
import type { Db } from "@/db/client";
import { writeAudit } from "@/lib/audit";
import { requirePermission, type Actor } from "@/lib/rbac/access";
import { isRejected } from "@/lib/verification/service";
import { ALL_PROPERTY_TYPES, CATEGORIES, CURRENCIES, FURNISHING, PROPERTY_TYPES, REGIONS, RENT_PERIODS } from "./constants";
import {
  LISTING_TYPES,
  PROPERTY_STATUSES,
  archiveSection,
  canTransition,
  isClosedDeal,
  isRemovedFromActiveListings,
  requiredPermission,
  type ArchiveSection,
  type PropertyStatus,
} from "./lifecycle";

export class PropertyError extends Error {}

const optInt = z.number().int().min(0).max(1_000_000).nullable().optional();

export const propertyFields = z.object({
  title: z.string().trim().min(5, "Give the property a title of at least 5 characters.").max(140),
  description: z.string().trim().max(10_000).default(""),
  category: z.enum(CATEGORIES),
  propertyType: z.string().refine((v) => ALL_PROPERTY_TYPES.includes(v), "Choose a property type from the list."),
  listingType: z.enum(LISTING_TYPES),
  priceMinor: z.number().int().positive("Price must be more than zero.").max(1_000_000_000_000).nullable().optional(),
  currency: z.enum(CURRENCIES).default("GHS"),
  rentPeriod: z.enum(RENT_PERIODS).nullable().optional(),
  region: z.enum(REGIONS).or(z.literal("")).default(""),
  city: z.string().trim().max(80).default(""),
  neighbourhood: z.string().trim().max(80).default(""),
  addressLine: z.string().trim().max(200).default(""),
  latitude: z.number({ error: "Latitude must be a number, like 5.6037." }).min(-90, "Latitude must be between -90 and 90.").max(90, "Latitude must be between -90 and 90.").nullable().optional(),
  longitude: z.number({ error: "Longitude must be a number, like -0.1870." }).min(-180, "Longitude must be between -180 and 180.").max(180, "Longitude must be between -180 and 180.").nullable().optional(),
  bedrooms: optInt,
  bathrooms: optInt,
  parkingSpaces: optInt,
  buildingSizeSqm: optInt,
  landSizeSqm: optInt,
  furnishing: z.enum(FURNISHING).nullable().optional(),
  features: z.array(z.string().trim().min(1).max(60)).max(60).default([]),
  landDetails: z.record(z.string(), z.string().max(200)).default({}),
});
export type PropertyInput = z.input<typeof propertyFields>;

function checked(input: PropertyInput) {
  const r = propertyFields.safeParse(input);
  if (!r.success) throw new PropertyError(r.error.issues[0]?.message ?? "Property details are not valid.");
  const d = r.data;
  if (!PROPERTY_TYPES[d.category].some((t) => t.value === d.propertyType)) {
    throw new PropertyError("That property type does not belong to the chosen category.");
  }
  if ((d.latitude == null) !== (d.longitude == null)) throw new PropertyError("Give both latitude and longitude, or leave both empty.");
  if (d.listingType === "rent" && d.priceMinor && !d.rentPeriod) throw new PropertyError("Say whether the rent is per month, quarter or year.");
  return d;
}

export function slugify(title: string, reference: string): string {
  const base = title.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").slice(0, 70).replace(/-+$/g, "");
  return `${base || "property"}-${reference.toLowerCase()}`;
}

/** What is missing before a property may go live. */
export function publishProblems(p: typeof properties.$inferSelect, photoCount: number): string[] {
  const out: string[] = [];
  if (!p.priceMinor) out.push("a price");
  if (!p.region) out.push("a region");
  if (!p.city) out.push("a city");
  if (p.description.trim().length < 30) out.push("a description of at least 30 characters");
  if (photoCount < 1) out.push("at least one photo");
  return out;
}

async function activeAgent(db: Db, userId: string): Promise<void> {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(employees, eq(employees.userId, users.id))
    .where(and(eq(users.id, userId), eq(users.status, "active"), eq(users.kind, "employee")));
  if (!row) throw new PropertyError("The agent must be an active staff member.");
}

/** Inserts a draft and its first history row inside a transaction. Callers check permissions themselves. */
export async function insertDraftProperty(tx: Db, userId: string, input: PropertyInput & { agentUserId?: string | null }, historyReason = "Created") {
  const { agentUserId, ...rest } = input;
  const d = checked(rest);
  if (agentUserId) await activeAgent(tx, agentUserId);
  // The reference number comes from a database sequence, so two people can never be given the same one.
  const seq = await tx.execute<{ n: string }>(sql`select nextval('property_ref_seq')::text as n`);
  const reference = `WG-${String(seq.rows[0].n).padStart(6, "0")}`;
  const [p] = await tx
    .insert(properties)
    .values({ ...d, reference, slug: slugify(d.title, reference), createdBy: userId, agentUserId: agentUserId ?? null })
    .returning();
  await tx.insert(propertyStatusHistory).values({ propertyId: p.id, fromStatus: null, toStatus: "draft", changedBy: userId, reason: historyReason, agentUserId: agentUserId ?? null });
  return p;
}

export async function createProperty(db: Db, actor: Actor, input: PropertyInput & { agentUserId?: string | null }) {
  await requirePermission(db, actor, "property.create", "property");
  const row = await db.transaction((tx) => insertDraftProperty(tx as unknown as Db, actor.userId, input));
  await writeAudit(db, { actorUserId: actor.userId, action: "property.created", entityType: "property", entityId: row.id, after: { reference: row.reference, title: row.title } });
  return row;
}

export const EDITED_BY_SOMEONE_ELSE =
  "Someone else saved changes to this property after you opened it, so nothing was saved. Reload the page to see their changes, then make yours again.";

/**
 * Edits a property. Pass `expectedVersion` (the updatedAt the form was opened with, as an ISO string) to refuse the save
 * when anyone changed the property in between, so two people editing at once cannot silently undo each other.
 */
export async function updateProperty(db: Db, actor: Actor, id: string, patch: Partial<PropertyInput>, opts: { expectedVersion?: string } = {}) {
  await requirePermission(db, actor, "property.edit", "property");
  const expected = opts.expectedVersion ? Date.parse(opts.expectedVersion) : null;
  if (opts.expectedVersion && !Number.isFinite(expected)) throw new PropertyError(EDITED_BY_SOMEONE_ELSE);
  const result = await db.transaction(async (tx) => {
    const [current] = await tx.select().from(properties).where(eq(properties.id, id)).for("update");
    if (!current) throw new PropertyError("Property not found.");
    if (expected !== null && current.updatedAt.getTime() !== expected) throw new PropertyError(EDITED_BY_SOMEONE_ELSE);
    const merged = checked({ ...(current as unknown as PropertyInput), ...patch });
    const changed: Record<string, { from: unknown; to: unknown }> = {};
    for (const [k, v] of Object.entries(merged)) {
      const before = (current as Record<string, unknown>)[k];
      if (JSON.stringify(before ?? null) !== JSON.stringify(v ?? null)) changed[k] = { from: before ?? null, to: v ?? null };
    }
    if (!Object.keys(changed).length) return { row: current, changed };
    if (isRemovedFromActiveListings(current.status) && ("priceMinor" in changed || "listingType" in changed)) {
      throw new PropertyError("Restore this property before changing its price or listing type.");
    }
    const [row] = await tx.update(properties).set({ ...merged, updatedAt: new Date() }).where(eq(properties.id, id)).returning();
    return { row, changed };
  });
  const { row, changed } = result;
  if (!Object.keys(changed).length) return row;
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: "priceMinor" in changed ? "property.price_changed" : "property.edited",
    entityType: "property",
    entityId: id,
    before: Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v.from])),
    after: Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, v.to])),
  });
  return row;
}

export async function assignAgent(db: Db, actor: Actor, id: string, agentUserId: string | null) {
  await requirePermission(db, actor, "property.edit", "property");
  if (agentUserId) await activeAgent(db, agentUserId);
  const [before] = await db.select({ agent: properties.agentUserId }).from(properties).where(eq(properties.id, id));
  if (!before) throw new PropertyError("Property not found.");
  await db.update(properties).set({ agentUserId, updatedAt: new Date() }).where(eq(properties.id, id));
  await writeAudit(db, { actorUserId: actor.userId, action: "property.agent_assigned", entityType: "property", entityId: id, before: before.agent, after: agentUserId });
}

export async function setFeatured(db: Db, actor: Actor, id: string, featured: boolean) {
  await requirePermission(db, actor, "property.publish", "property");
  const [p] = await db.select().from(properties).where(eq(properties.id, id));
  if (!p) throw new PropertyError("Property not found.");
  if (featured && p.status !== "available") throw new PropertyError("Only an available property can be featured.");
  await db.update(properties).set({ featured, updatedAt: new Date() }).where(eq(properties.id, id));
  await writeAudit(db, { actorUserId: actor.userId, action: featured ? "property.featured" : "property.unfeatured", entityType: "property", entityId: id });
}

export type StatusChange = { to: PropertyStatus; reason?: string; transactionDate?: string; agentUserId?: string };

/** The one way a property's status changes. Checks the rules, the permission, records history and the audit log. */
export async function changeStatus(db: Db, actor: Actor, id: string, change: StatusChange) {
  const [peek] = await db.select().from(properties).where(eq(properties.id, id));
  if (!peek) throw new PropertyError("Property not found.");
  await requirePermission(db, actor, requiredPermission(peek.status, change.to), "property");

  const result = await db.transaction(async (tx) => {
    const [p] = await tx.select().from(properties).where(eq(properties.id, id)).for("update");
    if (!canTransition(p.status, change.to, p.listingType)) {
      throw new PropertyError(`A ${p.listingType} property cannot go from ${p.status.replace("_", " ")} to ${change.to.replace("_", " ")}.`);
    }
    const toLive = change.to === "available";
    if (toLive) {
      const [{ photos }] = await tx.select({ photos: sql<number>`count(*)::int` }).from(propertyMedia).where(and(eq(propertyMedia.propertyId, id), eq(propertyMedia.kind, "photo")));
      const missing = publishProblems(p, photos);
      if (missing.length) throw new PropertyError(`Add ${missing.join(", ")} before publishing.`);
      if (await isRejected(tx as unknown as Db, id)) throw new PropertyError("Verification rejected this property. A senior reviewer must look at it again before it can be published.");
    }
    let transactionDate: string | null = null;
    let agent = change.agentUserId ?? p.agentUserId;
    if (isClosedDeal(change.to)) {
      if (!change.transactionDate || !/^\d{4}-\d{2}-\d{2}$/.test(change.transactionDate)) throw new PropertyError("Enter the date the deal was completed.");
      if (change.transactionDate > new Date().toISOString().slice(0, 10)) throw new PropertyError("The deal date cannot be in the future.");
      if (!agent) throw new PropertyError("Choose the agent responsible for this deal.");
      transactionDate = change.transactionDate;
    }
    if (agent && agent !== p.agentUserId) await activeAgent(tx as unknown as Db, agent);
    if (change.to === "withdrawn" && !change.reason?.trim()) throw new PropertyError("Give a reason for withdrawing this property.");

    const removed = isRemovedFromActiveListings(change.to);
    const [row] = await tx
      .update(properties)
      .set({
        status: change.to,
        agentUserId: agent ?? null,
        transactionDate,
        archivedAt: removed ? new Date() : null,
        featured: change.to === "available" ? p.featured : false,
        updatedAt: new Date(),
      })
      .where(eq(properties.id, id))
      .returning();
    await tx.insert(propertyStatusHistory).values({
      propertyId: id,
      fromStatus: p.status,
      toStatus: change.to,
      changedBy: actor.userId,
      reason: change.reason?.trim() ?? "",
      transactionDate,
      agentUserId: agent ?? null,
    });
    return { row, from: p.status };
  });

  await writeAudit(db, {
    actorUserId: actor.userId,
    action: "property.status_changed",
    entityType: "property",
    entityId: id,
    before: { status: result.from },
    after: { status: change.to, transactionDate: change.transactionDate ?? null, reason: change.reason ?? null },
  });
  return result.row;
}

export type PropertyFilter = {
  status?: PropertyStatus[];
  archive?: ArchiveSection;
  listingType?: (typeof LISTING_TYPES)[number];
  category?: (typeof CATEGORIES)[number];
  propertyType?: string;
  region?: string;
  city?: string;
  agentUserId?: string;
  dateFrom?: string; // archive date (transaction date when known)
  dateTo?: string;
  q?: string;
  sort?: "newest" | "oldest" | "price_low" | "price_high";
  page?: number;
  pageSize?: number;
};

export async function listProperties(db: Db, actor: Actor, f: PropertyFilter = {}) {
  await requirePermission(db, actor, "property.view", "property");
  const where: SQL[] = [];
  if (f.archive) where.push(eq(properties.status, f.archive));
  if (f.status?.length) where.push(inArray(properties.status, f.status.filter((s) => PROPERTY_STATUSES.includes(s))));
  if (f.listingType) where.push(eq(properties.listingType, f.listingType));
  if (f.category) where.push(eq(properties.category, f.category));
  if (f.propertyType) where.push(eq(properties.propertyType, f.propertyType));
  if (f.region) where.push(eq(properties.region, f.region));
  if (f.city) where.push(ilike(properties.city, f.city));
  if (f.agentUserId) where.push(eq(properties.agentUserId, f.agentUserId));
  const dateCol = sql`coalesce(${properties.transactionDate}::timestamptz, ${properties.archivedAt}, ${properties.createdAt})`;
  if (f.dateFrom) where.push(gte(dateCol, sql`${f.dateFrom}::timestamptz`));
  if (f.dateTo) where.push(lte(dateCol, sql`(${f.dateTo}::date + 1)::timestamptz`));
  if (f.q?.trim()) {
    const like = `%${f.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    where.push(or(ilike(properties.title, like), ilike(properties.reference, like), ilike(properties.neighbourhood, like), ilike(properties.city, like))!);
  }
  const pageSize = Math.min(Math.max(f.pageSize ?? 20, 1), 100);
  const page = Math.max(f.page ?? 1, 1);
  const order =
    f.sort === "oldest" ? asc(properties.createdAt) : f.sort === "price_low" ? asc(properties.priceMinor) : f.sort === "price_high" ? desc(properties.priceMinor) : desc(properties.createdAt);
  const cond = where.length ? and(...where) : undefined;
  const [rows, [{ n }]] = await Promise.all([
    db
      .select({ p: properties, agentName: employees.fullName })
      .from(properties)
      .leftJoin(employees, eq(employees.userId, properties.agentUserId))
      .where(cond)
      .orderBy(order, desc(properties.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: sql<number>`count(*)::int` }).from(properties).where(cond),
  ]);
  return { rows: rows.map((r) => ({ ...r.p, agentName: r.agentName })), total: n, page, pageSize };
}

export async function getProperty(db: Db, actor: Actor, id: string) {
  await requirePermission(db, actor, "property.view", "property");
  const [row] = await db
    .select({ p: properties, agentName: employees.fullName })
    .from(properties)
    .leftJoin(employees, eq(employees.userId, properties.agentUserId))
    .where(eq(properties.id, id));
  if (!row) return null;
  const history = await db
    .select({ h: propertyStatusHistory, by: employees.fullName })
    .from(propertyStatusHistory)
    .leftJoin(employees, eq(employees.userId, propertyStatusHistory.changedBy))
    .where(eq(propertyStatusHistory.propertyId, id))
    .orderBy(desc(propertyStatusHistory.changedAt));
  return { ...row.p, agentName: row.agentName, history: history.map((x) => ({ ...x.h, changedByName: x.by })), archiveSection: archiveSection(row.p.status) };
}

export async function listAgents(db: Db) {
  return db
    .select({ userId: employees.userId, name: employees.fullName })
    .from(employees)
    .innerJoin(users, eq(users.id, employees.userId))
    .where(eq(users.status, "active"))
    .orderBy(asc(employees.fullName));
}

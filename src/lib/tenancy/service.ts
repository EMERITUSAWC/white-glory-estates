import { and, asc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { properties, tenancies } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/rbac/access";
import { CURRENCIES } from "@/lib/locale";
import { RENT_PERIODS } from "@/lib/property/constants";
import { MAX_MINOR } from "@/lib/finance/constants";
import { normalisePhone } from "@/lib/submission/service";
import { ENDING_SOON_DAYS, type TenancyStatus } from "./constants";

export class TenancyError extends Error {}
export type Actor = { userId: string };

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a full date.").refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), "Enter a real date.");
const tenancyInput = z
  .object({
    propertyId: z.string().uuid("Choose the property."),
    dealId: z.string().uuid().nullable().optional(),
    tenantName: z.string().trim().min(1, "Enter the tenant's name.").max(100),
    tenantPhone: z.string().trim().max(30).default(""),
    tenantEmail: z.union([z.literal(""), z.string().trim().email("Enter a valid email, or leave it empty.").max(254)]).default(""),
    startDate: isoDate,
    endDate: isoDate,
    rentMinor: z.number().int().positive("Enter the rent.").max(MAX_MINOR, "That amount is too large."),
    currency: z.enum(CURRENCIES),
    rentPeriod: z.enum(RENT_PERIODS),
    advanceMonths: z.number().int().min(0).max(60, "Advance rent is recorded up to 60 months.").default(0),
    notes: z.string().trim().max(1000).default(""),
  })
  .refine((v) => v.endDate > v.startDate, { message: "The end date must be after the start date.", path: ["endDate"] });
export type TenancyInput = z.input<typeof tenancyInput>;

function parse(raw: TenancyInput) {
  const r = tenancyInput.safeParse(raw);
  if (!r.success) throw new TenancyError(r.error.issues[0]?.message ?? "Some details are not valid.");
  const d = r.data;
  if (d.tenantPhone) {
    const phone = normalisePhone(d.tenantPhone);
    if (!phone) throw new TenancyError("Enter the tenant's phone as 024 123 4567 or with a country code, like +233 24 123 4567.");
    d.tenantPhone = phone;
  }
  return d;
}

/** Locks one property's tenancies for the rest of the transaction, so two staff cannot record overlapping stays at the same moment. */
async function lockProperty(tx: Pick<Db, "execute">, propertyId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"tenancy:" + propertyId}))`);
}

async function overlaps(tx: Pick<Db, "select">, propertyId: string, start: string, end: string, ignoreId?: string): Promise<string | null> {
  const [hit] = await tx
    .select({ reference: tenancies.reference })
    .from(tenancies)
    .where(
      and(
        eq(tenancies.propertyId, propertyId),
        eq(tenancies.status, "active"),
        lte(tenancies.startDate, end),
        gte(tenancies.endDate, start),
        ...(ignoreId ? [ne(tenancies.id, ignoreId)] : []),
      ),
    )
    .limit(1);
  return hit?.reference ?? null;
}

export async function createTenancy(db: Db, actor: Actor, raw: TenancyInput) {
  await requirePermission(db, actor, "finance.manage", "tenancy");
  const d = parse(raw);
  const row = await db.transaction(async (tx) => {
    const [p] = await tx.select({ id: properties.id }).from(properties).where(eq(properties.id, d.propertyId));
    if (!p) throw new TenancyError("That property was not found.");
    await lockProperty(tx, d.propertyId);
    const clash = await overlaps(tx, d.propertyId, d.startDate, d.endDate);
    if (clash) throw new TenancyError(`These dates overlap tenancy ${clash} on the same property. End or renew that one first.`);
    const [r] = await tx.insert(tenancies).values({ ...d, dealId: d.dealId ?? null, createdBy: actor.userId }).returning();
    return r;
  });
  await writeAudit(db, { actorUserId: actor.userId, action: "tenancy.created", entityType: "tenancy", entityId: row.id, after: { reference: row.reference, startDate: row.startDate, endDate: row.endDate } });
  return row;
}

const endInput = z.object({ endedOn: isoDate, reason: z.string().trim().min(3, "Say why the tenancy ended.").max(300) });

/** Ends a tenancy early or on its date, for example when the tenant moves out. */
export async function endTenancy(db: Db, actor: Actor, id: string, raw: z.input<typeof endInput>) {
  await requirePermission(db, actor, "finance.manage", "tenancy");
  const r = endInput.safeParse(raw);
  if (!r.success) throw new TenancyError(r.error.issues[0]?.message ?? "Some details are not valid.");
  const [t] = await db.select().from(tenancies).where(eq(tenancies.id, id));
  if (!t) throw new TenancyError("That tenancy was not found.");
  if (t.status !== "active") throw new TenancyError("This tenancy has already ended.");
  if (r.data.endedOn < t.startDate) throw new TenancyError("A tenancy cannot end before it started.");
  const [row] = await db
    .update(tenancies)
    .set({ status: "ended", endedOn: r.data.endedOn, endReason: r.data.reason, updatedAt: new Date() })
    .where(and(eq(tenancies.id, id), eq(tenancies.status, "active")))
    .returning();
  if (!row) throw new TenancyError("This tenancy was changed by someone else just now. Refresh and try again.");
  await writeAudit(db, { actorUserId: actor.userId, action: "tenancy.ended", entityType: "tenancy", entityId: id, after: r.data });
  return row;
}

const renewInput = z.object({
  endDate: isoDate,
  rentMinor: z.number().int().positive("Enter the new rent.").max(MAX_MINOR),
  advanceMonths: z.number().int().min(0).max(60).default(0),
});

/** Renews a tenancy: the old one is closed as renewed on its end date, and a new one starts the next day with the new rent. */
export async function renewTenancy(db: Db, actor: Actor, id: string, raw: z.input<typeof renewInput>) {
  await requirePermission(db, actor, "finance.manage", "tenancy");
  const r = renewInput.safeParse(raw);
  if (!r.success) throw new TenancyError(r.error.issues[0]?.message ?? "Some details are not valid.");
  const result = await db.transaction(async (tx) => {
    const [old] = await tx.select().from(tenancies).where(eq(tenancies.id, id)).for("update");
    if (!old) throw new TenancyError("That tenancy was not found.");
    if (old.status !== "active") throw new TenancyError("Only an active tenancy can be renewed.");
    const start = addDays(old.endDate, 1);
    if (r.data.endDate <= start) throw new TenancyError("The new end date must be after the current tenancy ends.");
    await lockProperty(tx, old.propertyId);
    const clash = await overlaps(tx, old.propertyId, start, r.data.endDate, old.id);
    if (clash) throw new TenancyError(`The renewal would overlap tenancy ${clash} on the same property.`);
    await tx.update(tenancies).set({ status: "renewed", endedOn: old.endDate, endReason: "Renewed", updatedAt: new Date() }).where(eq(tenancies.id, old.id));
    const [next] = await tx
      .insert(tenancies)
      .values({
        propertyId: old.propertyId, dealId: old.dealId, tenantName: old.tenantName, tenantPhone: old.tenantPhone, tenantEmail: old.tenantEmail,
        startDate: start, endDate: r.data.endDate, rentMinor: r.data.rentMinor, currency: old.currency, rentPeriod: old.rentPeriod,
        advanceMonths: r.data.advanceMonths, notes: old.notes, renewedFrom: old.id, createdBy: actor.userId,
      })
      .returning();
    return next;
  });
  await writeAudit(db, { actorUserId: actor.userId, action: "tenancy.renewed", entityType: "tenancy", entityId: result.id, after: { from: id, endDate: result.endDate, rentMinor: result.rentMinor } });
  return result;
}

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(fromYmd: string, toYmd: string): number {
  return Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 86_400_000);
}

export type TenancyRow = typeof tenancies.$inferSelect & { propertyReference: string; propertyTitle: string; daysLeft: number; endingSoon: boolean };

/**
 * Tenancies for the staff page. "ending" means active and ending within ENDING_SOON_DAYS (or already past its end date
 * and not yet closed), soonest first, so nobody misses a renewal.
 */
export async function listTenancies(db: Db, actor: Actor, opts: { filter?: "ending" | "active" | "closed" | "all"; today: string }): Promise<TenancyRow[]> {
  await requirePermission(db, actor, "finance.view", "tenancy");
  const filter = opts.filter ?? "active";
  const statuses: TenancyStatus[] = filter === "closed" ? ["renewed", "ended"] : filter === "all" ? ["active", "renewed", "ended"] : ["active"];
  const horizon = addDays(opts.today, ENDING_SOON_DAYS);
  const rows = await db
    .select({ t: tenancies, propertyReference: properties.reference, propertyTitle: properties.title })
    .from(tenancies)
    .innerJoin(properties, eq(properties.id, tenancies.propertyId))
    .where(and(inArray(tenancies.status, statuses), ...(filter === "ending" ? [lte(tenancies.endDate, horizon)] : [])))
    .orderBy(asc(tenancies.endDate), asc(tenancies.reference))
    .limit(500);
  return rows.map(({ t, propertyReference, propertyTitle }) => {
    const daysLeft = daysBetween(opts.today, t.endDate);
    return { ...t, propertyReference, propertyTitle, daysLeft, endingSoon: t.status === "active" && daysLeft <= ENDING_SOON_DAYS };
  });
}

/** How many active tenancies end within ENDING_SOON_DAYS, for the finance page. */
export async function endingSoonCount(db: Db, today: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<string>`count(*)` })
    .from(tenancies)
    .where(and(eq(tenancies.status, "active"), lte(tenancies.endDate, addDays(today, ENDING_SOON_DAYS))));
  return Number(r?.n ?? 0);
}

/** Properties a tenancy can be recorded against: those marked rented or leased. */
export async function lettableProperties(db: Db) {
  return db
    .select({ id: properties.id, reference: properties.reference, title: properties.title })
    .from(properties)
    .where(inArray(properties.status, ["rented", "leased"]))
    .orderBy(asc(properties.reference))
    .limit(500);
}

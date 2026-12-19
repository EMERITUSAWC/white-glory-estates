import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, lte, min, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { customers, properties, propertyStatusHistory, savedSearches, users } from "@/db/schema";
import type { Storage } from "@/lib/storage";
import { t, type MessageKey } from "@/lib/i18n";
import { siteSettings } from "@/lib/site";
import { enqueue } from "@/lib/notify/outbox";
import { searchAlert } from "@/lib/notify/templates";
import { parsePublicFilter, placeText, searchPublic, typeLabel, type PublicFilter } from "@/lib/property/public";
import { CustomerError } from "./service";

export const MAX_ALERTS = 10;
/** A search is looked at about once a day, so a customer gets at most one email a day from each. */
export const ALERT_EVERY_HOURS = 20;

/**
 * Only the search fields that describe what someone wants, stored under the same names as the search page's address
 * (so it reads back through parsePublicFilter); never the page, sort order or archive switch.
 */
export function alertFilter(f: PublicFilter): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (f.listing) out.listing = f.listing;
  if (f.category) out.category = f.category;
  if (f.type) out.type = f.type;
  if (f.region) out.region = f.region;
  if (f.city) out.city = f.city;
  if (f.q) out.q = f.q;
  if (f.minPrice !== undefined) out.min = f.minPrice;
  if (f.maxPrice !== undefined) out.max = f.maxPrice;
  if (f.currency && (f.minPrice !== undefined || f.maxPrice !== undefined)) out.currency = f.currency;
  if (f.beds) out.beds = f.beds;
  return out;
}

/** A short plain description of a search, for the account page and the email subject. */
export function describeSearch(f: Record<string, string | number>): string {
  const what = f.type ? typeLabel(String(f.type)) : f.category ? t(`category.${f.category}` as MessageKey) : t("alerts.anyProperty");
  const listing = f.listing === "sale" ? t("flyer.forSale") : f.listing === "rent" ? t("flyer.forRent") : f.listing === "lease" ? t("flyer.forLease") : "";
  const where = [f.city, f.region].filter(Boolean).join(", ");
  const parts = [`${what}${listing ? ` ${listing.toLowerCase()}` : ""}`];
  if (where) parts.push(t("alerts.in", { place: where }));
  if (f.beds) parts.push(t("alerts.beds", { n: Number(f.beds) }));
  if (f.max !== undefined) parts.push(t("alerts.upTo", { price: `${f.currency ?? ""} ${Number(f.max).toLocaleString("en-GB")}`.trim() }));
  if (f.q) parts.push(`"${String(f.q).slice(0, 40)}"`);
  return parts.join(", ").slice(0, 200);
}

export async function saveSearch(db: Db, userId: string, f: PublicFilter) {
  const filter = alertFilter(f);
  if (Object.keys(filter).length === 0) throw new CustomerError(t("alerts.needCriteria"));
  const [u] = await db
    .select({ verified: users.emailVerifiedAt, status: users.status, kind: users.kind })
    .from(users)
    .innerJoin(customers, eq(customers.userId, users.id))
    .where(and(eq(users.id, userId), isNull(customers.closedAt)));
  if (!u || u.status !== "active" || u.kind !== "customer") throw new CustomerError(t("alerts.signIn"));
  if (!u.verified) throw new CustomerError(t("alerts.confirmFirst"));
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"alerts:" + userId}))`);
    const active = await tx.select().from(savedSearches).where(and(eq(savedSearches.userId, userId), isNull(savedSearches.stoppedAt)));
    const same = active.find((a) => JSON.stringify(alertFilter(parsePublicFilter(toRaw(a.filter)))) === JSON.stringify(filter));
    if (same) return same;
    if (active.length >= MAX_ALERTS) throw new CustomerError(t("alerts.tooMany", { n: MAX_ALERTS }));
    const [row] = await tx.insert(savedSearches).values({ userId, filter, label: describeSearch(filter), stopToken: randomBytes(24).toString("hex") }).returning();
    return row;
  });
}

const toRaw = (f: Record<string, string | number>) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, String(v)]));

export async function listSearches(db: Db, userId: string) {
  return db.select().from(savedSearches).where(and(eq(savedSearches.userId, userId), isNull(savedSearches.stoppedAt))).orderBy(desc(savedSearches.createdAt));
}

export async function stopSearch(db: Db, userId: string, id: string): Promise<boolean> {
  const rows = await db.update(savedSearches).set({ stoppedAt: new Date() }).where(and(eq(savedSearches.id, id), eq(savedSearches.userId, userId), isNull(savedSearches.stoppedAt))).returning({ id: savedSearches.id });
  return rows.length > 0;
}

/** The one-click stop link in each email. Answers the same way whether or not the token was found, so it cannot be used to probe. */
export async function stopSearchByToken(db: Db, token: string): Promise<void> {
  if (!/^[0-9a-f]{48}$/.test(token)) return;
  await db.update(savedSearches).set({ stoppedAt: new Date() }).where(and(eq(savedSearches.stopToken, token), isNull(savedSearches.stoppedAt)));
}

export type AlertRun = { checked: number; emailed: number; skipped: number };

/**
 * Looks at every search due for a check. Listings that went live since the last check and still match are sent as one
 * email per search. Only confirmed email addresses of open accounts get them. The check time always moves on, so nothing is sent twice.
 */
export async function processSearchAlerts(db: Db, storage: Storage, opts: { now?: Date; limit?: number } = {}): Promise<AlertRun> {
  const now = opts.now ?? new Date();
  const dueBefore = new Date(now.getTime() - ALERT_EVERY_HOURS * 3600_000);
  const due = await db
    .select({ s: savedSearches, email: users.email, verified: users.emailVerifiedAt, status: users.status, name: customers.fullName, closedAt: customers.closedAt })
    .from(savedSearches)
    .innerJoin(users, eq(users.id, savedSearches.userId))
    .innerJoin(customers, eq(customers.userId, savedSearches.userId))
    .where(and(isNull(savedSearches.stoppedAt), lte(savedSearches.lastCheckedAt, dueBefore)))
    .orderBy(asc(savedSearches.lastCheckedAt))
    .limit(Math.min(opts.limit ?? 200, 1000));
  const run: AlertRun = { checked: 0, emailed: 0, skipped: 0 };
  const site = siteSettings();
  for (const d of due) {
    run.checked++;
    // Claim the search first, so two senders running at once never both email it.
    const claimed = await db.update(savedSearches).set({ lastCheckedAt: now }).where(and(eq(savedSearches.id, d.s.id), eq(savedSearches.lastCheckedAt, d.s.lastCheckedAt))).returning({ id: savedSearches.id });
    if (!claimed.length) continue;
    if (d.status !== "active" || d.closedAt || !d.verified) {
      run.skipped++;
      continue;
    }
    const found = await searchPublic(db, storage, { ...parsePublicFilter(toRaw(d.s.filter)), scope: "live" }, 30);
    if (!found.items.length) continue;
    const refs = found.items.map((i) => i.reference);
    const listed = await db
      .select({ reference: properties.reference, at: min(propertyStatusHistory.changedAt) })
      .from(propertyStatusHistory)
      .innerJoin(properties, eq(properties.id, propertyStatusHistory.propertyId))
      .where(and(inArray(properties.reference, refs), eq(propertyStatusHistory.toStatus, "available")))
      .groupBy(properties.reference);
    const since = d.s.lastCheckedAt.getTime();
    const fresh = found.items.filter((i) => {
      const at = listed.find((l) => l.reference === i.reference)?.at;
      return at && new Date(at).getTime() > since && new Date(at).getTime() <= now.getTime();
    });
    if (!fresh.length) continue;
    await enqueue(db, {
      channel: "email",
      to: d.email,
      userId: d.s.userId,
      entityType: "saved_search",
      entityId: d.s.id,
      message: searchAlert({
        name: d.name,
        label: d.s.label,
        items: fresh.slice(0, 10).map((i) => ({ title: i.title, price: i.price, place: placeText(i), link: `${site.url}/properties/${i.slug}` })),
        more: Math.max(0, fresh.length - 10),
        manageLink: `${site.url}/account`,
        stopLink: `${site.url}/alerts/stop/${d.s.stopToken}`,
      }),
    });
    run.emailed++;
  }
  return run;
}

import { and, eq, ilike, ne, or, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { ownerSubmissions, properties } from "@/db/schema";
import { requirePermission } from "@/lib/rbac/access";

export type DuplicateHint = {
  kind: "submission" | "property";
  id: string;
  reference: string;
  label: string;
  /** Why it was flagged, in plain words for staff. */
  reasons: string[];
};

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const escapeLike = (s: string) => s.replace(/[%_\\]/g, "\\$&");

/**
 * Other submissions and listings that may be the same property: the same owner phone, or the same kind of property in the
 * same area at a close price (within 15%). These are hints for staff to check, never a decision; nothing is merged or refused.
 */
export async function possibleDuplicates(db: Db, actor: { userId: string }, submissionId: string): Promise<DuplicateHint[]> {
  await requirePermission(db, actor, "submission.view", "owner_submission");
  const [s] = await db.select().from(ownerSubmissions).where(eq(ownerSubmissions.id, submissionId));
  if (!s) return [];
  const out = new Map<string, DuplicateHint>();
  const add = (h: Omit<DuplicateHint, "reasons">, reason: string) => {
    const key = `${h.kind}:${h.id}`;
    const cur = out.get(key) ?? { ...h, reasons: [] };
    if (!cur.reasons.includes(reason)) cur.reasons.push(reason);
    out.set(key, cur);
  };
  const near = (a: number | null, b: number | null) => a !== null && b !== null && a > 0 && Math.abs(a - b) / Math.max(a, b) <= 0.15;
  const sameArea = s.neighbourhood
    ? and(ilike(ownerSubmissions.city, escapeLike(s.city)), ilike(ownerSubmissions.neighbourhood, escapeLike(s.neighbourhood)))
    : ilike(ownerSubmissions.city, escapeLike(s.city));

  const others = await db
    .select({ id: ownerSubmissions.id, reference: ownerSubmissions.reference, phone: ownerSubmissions.ownerPhone, type: ownerSubmissions.propertyType, listing: ownerSubmissions.listingType, price: ownerSubmissions.expectedPriceMinor, currency: ownerSubmissions.currency, city: ownerSubmissions.city, neighbourhood: ownerSubmissions.neighbourhood })
    .from(ownerSubmissions)
    .where(and(ne(ownerSubmissions.id, s.id), or(eq(ownerSubmissions.ownerPhone, s.ownerPhone), and(eq(ownerSubmissions.propertyType, s.propertyType), sameArea))))
    .limit(50);
  for (const o of others) {
    const label = [o.neighbourhood, o.city].filter(Boolean).join(", ");
    if (o.phone === s.ownerPhone) add({ kind: "submission", id: o.id, reference: o.reference, label }, "Same owner phone number");
    if (o.type === s.propertyType && o.listing === s.listingType && norm(o.city) === norm(s.city) && (!s.neighbourhood || norm(o.neighbourhood) === norm(s.neighbourhood))) {
      add({ kind: "submission", id: o.id, reference: o.reference, label }, o.currency === s.currency && near(o.price, s.expectedPriceMinor) ? "Same kind of property, same area, close price" : "Same kind of property in the same area");
    }
  }

  const listingArea = s.neighbourhood
    ? and(ilike(properties.city, escapeLike(s.city)), ilike(properties.neighbourhood, escapeLike(s.neighbourhood)))
    : ilike(properties.city, escapeLike(s.city));
  const listings = await db
    .select({ id: properties.id, reference: properties.reference, title: properties.title, price: properties.priceMinor, currency: properties.currency })
    .from(properties)
    .where(and(eq(properties.propertyType, s.propertyType), eq(properties.listingType, s.listingType), listingArea, sql`${properties.status} <> 'archived'`, ...(s.convertedPropertyId ? [ne(properties.id, s.convertedPropertyId)] : [])))
    .limit(20);
  for (const l of listings) {
    if (l.currency === s.currency && near(l.price, s.expectedPriceMinor)) add({ kind: "property", id: l.id, reference: l.reference, label: l.title }, "A listing of the same kind in the same area at a close price");
  }
  // Strongest first: more reasons, then a phone match.
  return [...out.values()].sort((a, b) => b.reasons.length - a.reasons.length || Number(b.reasons.includes("Same owner phone number")) - Number(a.reasons.includes("Same owner phone number"))).slice(0, 10);
}

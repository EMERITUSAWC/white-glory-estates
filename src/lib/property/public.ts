import { t, type MessageKey } from "@/lib/i18n";
import { en } from "@/lib/i18n/en";
import { and, asc, desc, eq, gte, ilike, inArray, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { properties, propertyMedia, propertyStatusHistory } from "@/db/schema";
import type { Db } from "@/db/client";
import type { Storage } from "@/lib/storage";
import { listMedia, type MediaItem } from "@/lib/media/service";
import { publicVerificationFor, type PublicVerification } from "@/lib/verification/state";
import { ALL_PROPERTY_TYPES, CATEGORIES, PROPERTY_TYPES, REGIONS, formatPrice } from "./constants";
import { LISTING_TYPES, type ListingType, type PropertyStatus } from "./lifecycle";
import { defaultCurrency, isCurrency, type Currency } from "@/lib/locale";

/**
 * Everything the public site may know about a property. These queries select named columns only, so internal fields
 * (street address, agent, who created it, deal dates, history, documents) can never reach a public page by accident.
 */

export const LIVE_STATUSES: PropertyStatus[] = ["available", "reserved", "under_negotiation"];
export const CLOSED_STATUSES: PropertyStatus[] = ["sold", "rented", "leased"];

/** The word shown on the property for people. Null means a normal available listing with nothing to flag. */
export function publicStatusLabel(s: PropertyStatus): string | null {
  switch (s) {
    case "reserved": return t("status.reserved");
    case "under_negotiation": return t("status.underOffer");
    case "sold": return t("status.sold");
    case "rented": return t("status.rented");
    case "leased": return t("status.leased");
    default: return null;
  }
}

const TYPE_LABELS = new Map(Object.values(PROPERTY_TYPES).flat().map((pt) => [pt.value, pt.label]));
/** The property type in the site's language. Falls back to the English label, then to the stored value. */
export const typeLabel = (v: string) => {
  const key = `type.${v}` as MessageKey;
  return key in en ? t(key) : (TYPE_LABELS.get(v) ?? v);
};

export type PublicPhoto = { thumb: string; medium: string; large: string; width: number | null; height: number | null; alt: string };

export type PublicCard = {
  slug: string;
  reference: string;
  title: string;
  listingType: ListingType;
  category: string;
  propertyType: string;
  propertyTypeLabel: string;
  status: PropertyStatus;
  statusLabel: string | null;
  closed: boolean;
  featured: boolean;
  price: string | null;
  priceMinor: number | null;
  currency: string;
  rentPeriod: string | null;
  region: string;
  city: string;
  neighbourhood: string;
  bedrooms: number | null;
  bathrooms: number | null;
  buildingSizeSqm: number | null;
  landSizeSqm: number | null;
  cover: PublicPhoto | null;
  /** True only when our team did every check its rules call for and a senior reviewer approved. */
  checkedByTeam: boolean;
};

export function priceText(p: { priceMinor: number | null; currency: string; rentPeriod: string | null; listingType: string }): string | null {
  if (!p.priceMinor) return null;
  const base = formatPrice(p.priceMinor, p.currency);
  if (p.listingType === "sale" || !p.rentPeriod) return base;
  const per = { month: "price.perMonth", quarter: "price.perQuarter", year: "price.perYear" } as const;
  return p.rentPeriod in per ? t(per[p.rentPeriod as keyof typeof per], { price: base }) : `${base} per ${p.rentPeriod}`;
}

export function placeText(p: { neighbourhood: string; city: string; region: string }): string {
  return [p.neighbourhood, p.city, p.region === p.city ? "" : p.region].filter(Boolean).join(", ");
}

const cardColumns = {
  id: properties.id,
  slug: properties.slug,
  reference: properties.reference,
  title: properties.title,
  listingType: properties.listingType,
  category: properties.category,
  propertyType: properties.propertyType,
  status: properties.status,
  featured: properties.featured,
  priceMinor: properties.priceMinor,
  currency: properties.currency,
  rentPeriod: properties.rentPeriod,
  region: properties.region,
  city: properties.city,
  neighbourhood: properties.neighbourhood,
  bedrooms: properties.bedrooms,
  bathrooms: properties.bathrooms,
  buildingSizeSqm: properties.buildingSizeSqm,
  landSizeSqm: properties.landSizeSqm,
  coverKey: propertyMedia.baseKey,
  coverAlt: propertyMedia.altText,
  coverW: propertyMedia.width,
  coverH: propertyMedia.height,
};

function photoFrom(storage: Storage, key: string | null, alt: string, title: string, w: number | null, h: number | null): PublicPhoto | null {
  if (!key) return null;
  return {
    thumb: storage.publicUrl(`${key}/thumb.webp`),
    medium: storage.publicUrl(`${key}/medium.webp`),
    large: storage.publicUrl(`${key}/large.webp`),
    width: w,
    height: h,
    alt: alt || `${title}`,
  };
}

type CardRow = {
  id: string; slug: string; reference: string; title: string; listingType: ListingType; category: string; propertyType: string; status: PropertyStatus; featured: boolean;
  priceMinor: number | null; currency: string; rentPeriod: string | null; region: string; city: string; neighbourhood: string;
  bedrooms: number | null; bathrooms: number | null; buildingSizeSqm: number | null; landSizeSqm: number | null;
  coverKey: string | null; coverAlt: string | null; coverW: number | null; coverH: number | null;
};

function toCard(r: CardRow, storage: Storage): PublicCard {
  return {
    slug: r.slug,
    reference: r.reference,
    title: r.title,
    listingType: r.listingType,
    category: r.category,
    propertyType: r.propertyType,
    propertyTypeLabel: typeLabel(r.propertyType),
    status: r.status,
    statusLabel: publicStatusLabel(r.status),
    closed: CLOSED_STATUSES.includes(r.status),
    featured: r.featured,
    price: priceText(r),
    priceMinor: r.priceMinor,
    currency: r.currency,
    rentPeriod: r.rentPeriod,
    region: r.region,
    city: r.city,
    neighbourhood: r.neighbourhood,
    bedrooms: r.bedrooms,
    bathrooms: r.bathrooms,
    buildingSizeSqm: r.buildingSizeSqm,
    landSizeSqm: r.landSizeSqm,
    cover: photoFrom(storage, r.coverKey, r.coverAlt ?? "", r.title, r.coverW, r.coverH),
    checkedByTeam: false,
  };
}

/** Cards for a set of rows, with the "checked by our team" flag filled in from the verification records. */
async function cardsWithChecks(db: Db, rows: CardRow[], storage: Storage): Promise<PublicCard[]> {
  const checks = await publicVerificationFor(db, rows.map((r) => r.id));
  return rows.map((r) => ({ ...toCard(r, storage), checkedByTeam: checks.get(r.id)?.checkedByTeam ?? false }));
}

export const SORTS = ["newest", "price_low", "price_high"] as const;
export type PublicSort = (typeof SORTS)[number];

export type PublicFilter = {
  listing?: ListingType;
  category?: (typeof CATEGORIES)[number];
  type?: string;
  region?: string;
  city?: string;
  q?: string;
  minPrice?: number; // major units
  maxPrice?: number;
  currency?: Currency;
  beds?: number;
  scope?: "live" | "closed";
  sort?: PublicSort;
  page?: number;
};

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
const num = (v: string | undefined) => {
  if (!v) return undefined;
  const n = Number(v.replace(/[,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 && n < 1e12 ? n : undefined;
};

/** Reads a page address's query string. Anything invalid is ignored rather than trusted, and nothing here can break a query. */
export function parsePublicFilter(raw: Raw): PublicFilter {
  const f: PublicFilter = {};
  const listing = one(raw.listing);
  if (listing && (LISTING_TYPES as readonly string[]).includes(listing)) f.listing = listing as ListingType;
  const category = one(raw.category);
  if (category && (CATEGORIES as readonly string[]).includes(category)) f.category = category as PublicFilter["category"];
  const type = one(raw.type);
  if (type && ALL_PROPERTY_TYPES.includes(type)) f.type = type;
  const region = one(raw.region);
  if (region && (REGIONS as readonly string[]).includes(region)) f.region = region;
  const city = one(raw.city);
  if (city) f.city = city.slice(0, 60);
  const q = one(raw.q);
  if (q) f.q = q.slice(0, 80);
  f.minPrice = num(one(raw.min));
  f.maxPrice = num(one(raw.max));
  if (f.minPrice === undefined) delete f.minPrice;
  if (f.maxPrice === undefined) delete f.maxPrice;
  const cur = one(raw.currency);
  const curUp = cur?.toUpperCase();
  if (isCurrency(curUp)) f.currency = curUp;
  const beds = num(one(raw.beds));
  if (beds && beds >= 1 && beds <= 10) f.beds = Math.floor(beds);
  if (one(raw.closed) === "1") f.scope = "closed";
  const sort = one(raw.sort);
  if (sort && (SORTS as readonly string[]).includes(sort)) f.sort = sort as PublicSort;
  const page = num(one(raw.page));
  if (page && page >= 1 && page <= 500) f.page = Math.floor(page);
  return f;
}

const escapeLike = (s: string) => s.replace(/[%_\\]/g, "\\$&");

export async function searchPublic(db: Db, storage: Storage, f: PublicFilter = {}, pageSize = 12) {
  const statuses = f.scope === "closed" ? CLOSED_STATUSES : LIVE_STATUSES;
  const where: SQL[] = [inArray(properties.status, statuses)];
  if (f.listing) where.push(eq(properties.listingType, f.listing));
  if (f.category) where.push(eq(properties.category, f.category));
  if (f.type) where.push(eq(properties.propertyType, f.type));
  if (f.region) where.push(eq(properties.region, f.region));
  if (f.city) where.push(ilike(properties.city, escapeLike(f.city)));
  if (f.beds) where.push(gte(properties.bedrooms, f.beds));
  if (f.minPrice !== undefined || f.maxPrice !== undefined) {
    where.push(eq(properties.currency, f.currency ?? defaultCurrency()));
    if (f.minPrice !== undefined) where.push(gte(properties.priceMinor, Math.round(f.minPrice * 100)));
    if (f.maxPrice !== undefined) where.push(lte(properties.priceMinor, Math.round(f.maxPrice * 100)));
  }
  if (f.q) {
    const like = `%${escapeLike(f.q)}%`;
    where.push(or(ilike(properties.title, like), ilike(properties.neighbourhood, like), ilike(properties.city, like), ilike(properties.reference, like), ilike(properties.description, like))!);
  }
  const page = Math.max(f.page ?? 1, 1);
  const order =
    f.sort === "price_low" ? [asc(properties.priceMinor), desc(properties.id)]
    : f.sort === "price_high" ? [desc(properties.priceMinor), desc(properties.id)]
    : [desc(properties.featured), desc(properties.createdAt), desc(properties.id)];
  const cond = and(...where);
  const [rows, [{ n }]] = await Promise.all([
    db
      .select(cardColumns)
      .from(properties)
      .leftJoin(propertyMedia, and(eq(propertyMedia.propertyId, properties.id), eq(propertyMedia.isCover, true)))
      .where(cond)
      .orderBy(...order)
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: sql<number>`count(*)::int` }).from(properties).where(cond),
  ]);
  return { items: await cardsWithChecks(db, rows, storage), total: n, page, pageSize, pages: Math.max(Math.ceil(n / pageSize), 1) };
}

export type PublicProperty = PublicCard & {
  description: string;
  features: string[];
  furnishing: string | null;
  parkingSpaces: number | null;
  land: { label: string; value: string }[];
  verification: PublicVerification;
  media: MediaItem[];
  /** Rough area only: rounded in the database to 2 decimal places (about 1 km), so the exact spot never leaves it. */
  area: { lat: number; lng: number } | null;
  postedAt: Date | null;
  updatedAt: Date;
};

const LAND_KEYS = ["plotDimensions", "landUse", "roadAccess", "utilities", "titleType"] as const;

export async function getPublicBySlug(db: Db, storage: Storage, slug: string): Promise<PublicProperty | null> {
  if (!/^[a-z0-9-]{3,200}$/.test(slug)) return null;
  const [r] = await db
    .select({
      ...cardColumns,
      id: properties.id,
      description: properties.description,
      features: properties.features,
      furnishing: properties.furnishing,
      parkingSpaces: properties.parkingSpaces,
      landDetails: properties.landDetails,
      areaLat: sql<number | null>`round(${properties.latitude}::numeric, 2)::float8`,
      areaLng: sql<number | null>`round(${properties.longitude}::numeric, 2)::float8`,
      updatedAt: properties.updatedAt,
    })
    .from(properties)
    .leftJoin(propertyMedia, and(eq(propertyMedia.propertyId, properties.id), eq(propertyMedia.isCover, true)))
    .where(and(eq(properties.slug, slug), inArray(properties.status, [...LIVE_STATUSES, ...CLOSED_STATUSES])));
  if (!r) return null;
  const [posted] = await db
    .select({ at: sql<Date | null>`min(${propertyStatusHistory.changedAt})` })
    .from(propertyStatusHistory)
    .where(and(eq(propertyStatusHistory.propertyId, r.id), eq(propertyStatusHistory.toStatus, "available")));
  const media = await listMedia(db, storage, r.id);
  const verification = (await publicVerificationFor(db, [r.id])).get(r.id)!;
  return {
    ...toCard(r, storage),
    checkedByTeam: verification.checkedByTeam,
    verification,
    description: r.description,
    features: r.features,
    furnishing: r.furnishing,
    parkingSpaces: r.parkingSpaces,
    land: LAND_KEYS.map((k) => ({ label: t(`land.${k}`), value: r.landDetails[k] ?? "" })).filter((x) => x.value),
    media,
    area: r.areaLat !== null && r.areaLng !== null ? { lat: Number(r.areaLat), lng: Number(r.areaLng) } : null,
    postedAt: posted?.at ? new Date(posted.at) : null,
    updatedAt: r.updatedAt,
  };
}

/** Other live listings of the same kind, nearest first: same city, then same region. */
export async function similarPublic(db: Db, storage: Storage, p: PublicCard, limit = 3): Promise<PublicCard[]> {
  const rows = await db
    .select({ ...cardColumns, sameCity: sql<number>`(case when lower(${properties.city}) = lower(${p.city}) then 0 else 1 end)` })
    .from(properties)
    .leftJoin(propertyMedia, and(eq(propertyMedia.propertyId, properties.id), eq(propertyMedia.isCover, true)))
    .where(and(inArray(properties.status, LIVE_STATUSES), eq(properties.listingType, p.listingType), ne(properties.slug, p.slug), eq(properties.region, p.region)))
    .orderBy(desc(properties.createdAt))
    .limit(limit * 4);
  rows.sort((a, b) => a.sameCity - b.sameCity);
  return cardsWithChecks(db, rows.slice(0, limit), storage);
}

/** Cards for specific properties, for pages such as a customer's saved list. Only properties visible on the site come back. */
export async function cardsByIds(db: Db, storage: Storage, ids: string[]): Promise<PublicCard[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select(cardColumns)
    .from(properties)
    .leftJoin(propertyMedia, and(eq(propertyMedia.propertyId, properties.id), eq(propertyMedia.isCover, true)))
    .where(and(inArray(properties.id, ids), inArray(properties.status, [...LIVE_STATUSES, ...CLOSED_STATUSES])));
  return cardsWithChecks(db, rows, storage);
}

/** The public id of a property from its public reference, for actions that are given the reference by a page. */
export async function propertyIdByReference(db: Db, reference: string): Promise<string | null> {
  const [r] = await db.select({ id: properties.id }).from(properties).where(eq(properties.reference, reference.trim().toUpperCase().slice(0, 30)));
  return r?.id ?? null;
}

export async function sitemapEntries(db: Db) {
  return db
    .select({ slug: properties.slug, updatedAt: properties.updatedAt })
    .from(properties)
    .where(inArray(properties.status, [...LIVE_STATUSES, ...CLOSED_STATUSES]))
    .orderBy(desc(properties.updatedAt));
}

/** How many live listings each region and category has, for the home page. Counts only. */
export async function publicCounts(db: Db) {
  const rows = await db
    .select({ region: properties.region, category: properties.category, listing: properties.listingType, n: sql<number>`count(*)::int` })
    .from(properties)
    .where(inArray(properties.status, LIVE_STATUSES))
    .groupBy(properties.region, properties.category, properties.listingType);
  return rows;
}

export function jsonLd(p: PublicProperty, baseUrl: string) {
  const url = `${baseUrl.replace(/\/$/, "")}/properties/${p.slug}`;
  const abs = (u: string) => (u.startsWith("http") ? u : `${baseUrl.replace(/\/$/, "")}${u}`);
  const images = p.media.filter((m) => m.kind === "photo" && m.urls).slice(0, 10).map((m) => abs(m.urls!.large));
  const sold = p.closed;
  return {
    "@context": "https://schema.org",
    "@type": "RealEstateListing",
    name: p.title,
    url,
    description: p.description.slice(0, 500),
    ...(p.postedAt ? { datePosted: p.postedAt.toISOString().slice(0, 10) } : {}),
    ...(images.length ? { image: images } : {}),
    contentLocation: {
      "@type": "Place",
      address: { "@type": "PostalAddress", addressLocality: p.city, addressRegion: p.region, addressCountry: "GH" },
    },
    ...(p.priceMinor
      ? {
          offers: {
            "@type": "Offer",
            price: (p.priceMinor / 100).toFixed(2),
            priceCurrency: p.currency,
            availability: sold ? "https://schema.org/SoldOut" : p.status === "available" ? "https://schema.org/InStock" : "https://schema.org/LimitedAvailability",
            url,
          },
        }
      : {}),
  };
}

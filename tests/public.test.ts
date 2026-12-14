import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import { LocalStorage } from "@/lib/storage";
import { changeStatus, createProperty, setFeatured } from "@/lib/property/service";
import { getPublicBySlug, jsonLd, parsePublicFilter, publicStatusLabel, searchPublic, sitemapEntries, similarPublic } from "@/lib/property/public";
import { siteSettings, safeJson, whatsappLink } from "@/lib/site";
import { addFakePhoto, makeEmployee } from "./helpers";

const storage = new LocalStorage("/tmp/wg-public-test");
const today = new Date().toISOString().slice(0, 10);
const tag = `zq${randomUUID().slice(0, 8)}`; // unique word so these tests only see their own properties
const base = {
  title: `${tag} house in Tema`,
  description: `A bright family house in a quiet street with a garden, good water supply and easy road access. ${tag}`,
  category: "residential" as const,
  propertyType: "house",
  listingType: "sale" as const,
  priceMinor: 100_000_000,
  region: "Greater Accra" as const,
  city: "Tema",
  neighbourhood: "Community 25",
  addressLine: "Plot 14 Secret Close",
  bedrooms: 3,
  bathrooms: 2,
};

let admin: { userId: string };
let agent: { userId: string };

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
  agent = { userId: (await makeEmployee("sales_lettings")).id };
});

async function make(over: Record<string, unknown> = {}, to: "draft" | "available" | "reserved" | "under_negotiation" | "sold" | "withdrawn" = "available") {
  const p = await createProperty(db, admin, { ...base, ...over });
  await addFakePhoto(p.id, admin.userId);
  if (to === "draft") return p;
  await changeStatus(db, admin, p.id, { to: "available" });
  if (to === "reserved" || to === "under_negotiation") await changeStatus(db, admin, p.id, { to });
  if (to === "sold") await changeStatus(db, agent, p.id, { to: "sold", transactionDate: today, agentUserId: agent.userId });
  if (to === "withdrawn") await changeStatus(db, admin, p.id, { to: "withdrawn", reason: "Owner changed their mind" });
  return p;
}
const find = (f = {}) => searchPublic(db, storage, { q: tag, ...f }, 50);

describe("what the public can see", () => {
  it("shows live listings and hides drafts and withdrawn properties", async () => {
    const live = await make({ title: `${tag} live` });
    const draft = await make({ title: `${tag} draft` }, "draft");
    const gone = await make({ title: `${tag} gone` }, "withdrawn");
    const slugs = (await find()).items.map((i) => i.slug);
    expect(slugs).toContain(live.slug);
    expect(slugs).not.toContain(draft.slug);
    expect(slugs).not.toContain(gone.slug);
    expect(await getPublicBySlug(db, storage, draft.slug)).toBeNull();
    expect(await getPublicBySlug(db, storage, gone.slug)).toBeNull();
  });

  it("keeps sold properties on their page with a Sold label, but out of the default list", async () => {
    const sold = await make({ title: `${tag} sold one` }, "sold");
    expect((await find()).items.map((i) => i.slug)).not.toContain(sold.slug);
    const closed = await find({ scope: "closed" });
    const row = closed.items.find((i) => i.slug === sold.slug);
    expect(row?.statusLabel).toBe("Sold");
    expect(row?.closed).toBe(true);
    const page = await getPublicBySlug(db, storage, sold.slug);
    expect(page?.statusLabel).toBe("Sold");
  });

  it("labels reserved and under-offer properties and leaves available ones unlabelled", async () => {
    const r = await make({ title: `${tag} reserved` }, "reserved");
    const u = await make({ title: `${tag} offer` }, "under_negotiation");
    const a = await make({ title: `${tag} open` });
    const items = (await find()).items;
    expect(items.find((i) => i.slug === r.slug)?.statusLabel).toBe("Reserved");
    expect(items.find((i) => i.slug === u.slug)?.statusLabel).toBe("Under offer");
    expect(items.find((i) => i.slug === a.slug)?.statusLabel).toBeNull();
    expect(publicStatusLabel("rented")).toBe("Rented");
  });

  it("never exposes internal fields", async () => {
    const p = await make({ title: `${tag} private bits` });
    const detail = await getPublicBySlug(db, storage, p.slug);
    const blob = JSON.stringify({ detail, list: (await find()).items });
    expect(blob).not.toContain("Secret Close");
    for (const key of ["addressLine", "agentUserId", "createdBy", "transactionDate", "archivedAt"]) {
      expect(blob).not.toContain(`"${key}"`);
    }
  });

  it("rejects malformed slugs without touching the database", async () => {
    expect(await getPublicBySlug(db, storage, "../etc/passwd")).toBeNull();
    expect(await getPublicBySlug(db, storage, "x")).toBeNull();
    expect(await getPublicBySlug(db, storage, "'; drop table properties; --")).toBeNull();
  });
});

describe("searching", () => {
  it("filters by listing type, region, bedrooms, price and currency", async () => {
    await make({ title: `${tag} rental flat`, listingType: "rent", rentPeriod: "month", priceMinor: 500_000, propertyType: "apartment", bedrooms: 2 });
    await make({ title: `${tag} kumasi villa`, region: "Ashanti", city: "Kumasi", bedrooms: 5, priceMinor: 900_000_000 });
    await make({ title: `${tag} dollar flat`, currency: "USD", priceMinor: 20_000_000, propertyType: "apartment", bedrooms: 1 });
    expect((await find({ listing: "rent" })).items.every((i) => i.listingType === "rent")).toBe(true);
    expect((await find({ region: "Ashanti" })).items.map((i) => i.title)).toEqual([`${tag} kumasi villa`]);
    expect((await find({ beds: 5 })).items.map((i) => i.title)).toEqual([`${tag} kumasi villa`]);
    expect((await find({ minPrice: 5_000_000 })).items.map((i) => i.title)).toEqual([`${tag} kumasi villa`]);
    expect((await find({ currency: "USD", minPrice: 1 })).items.map((i) => i.title)).toEqual([`${tag} dollar flat`]);
    expect((await find({ type: "apartment" })).items.length).toBeGreaterThanOrEqual(2);
  });

  it("treats percent signs and underscores in a search as plain text", async () => {
    const r = await searchPublic(db, storage, { q: "%" }, 50);
    expect(r.total).toBe(0);
    const u = await searchPublic(db, storage, { q: "_" }, 50);
    expect(u.total).toBe(0);
  });

  it("puts featured properties first, then newest, and sorts by price", async () => {
    const a = await make({ title: `${tag} sortA`, priceMinor: 300_000_000 });
    const b = await make({ title: `${tag} sortB`, priceMinor: 100_000 });
    await setFeatured(db, admin, a.id, true);
    const order = (await find({ q: `${tag} sort` })).items.map((i) => i.slug);
    expect(order[0]).toBe(a.slug);
    const low = (await find({ q: `${tag} sort`, sort: "price_low" })).items.map((i) => i.slug);
    expect(low[0]).toBe(b.slug);
    const high = (await find({ q: `${tag} sort`, sort: "price_high" })).items.map((i) => i.slug);
    expect(high[0]).toBe(a.slug);
  });

  it("pages results and reports the total", async () => {
    for (let n = 0; n < 5; n++) await make({ title: `${tag} pager ${n}` });
    const first = await searchPublic(db, storage, { q: `${tag} pager` }, 2);
    expect(first.total).toBe(5);
    expect(first.items).toHaveLength(2);
    expect(first.pages).toBe(3);
    const last = await searchPublic(db, storage, { q: `${tag} pager`, page: 3 }, 2);
    expect(last.items).toHaveLength(1);
    const none = await searchPublic(db, storage, { q: `${tag} pager`, page: 9 }, 2);
    expect(none.items).toHaveLength(0);
  });

  it("shows the cover photo as three sizes", async () => {
    const p = await make({ title: `${tag} cover check` });
    const card = (await find({ q: `${tag} cover check` })).items.find((i) => i.slug === p.slug)!;
    expect(card.cover?.thumb).toMatch(/thumb\.webp$/);
    expect(card.cover?.medium).toMatch(/medium\.webp$/);
    expect(card.cover?.large).toMatch(/large\.webp$/);
  });
});

describe("filter parsing", () => {
  it("accepts good values and drops bad ones", () => {
    const f = parsePublicFilter({ listing: "rent", region: "Ashanti", min: "1,000", max: "5000", beds: "3", sort: "price_low", page: "2", closed: "1", q: " villa " });
    expect(f).toMatchObject({ listing: "rent", region: "Ashanti", minPrice: 1000, maxPrice: 5000, beds: 3, sort: "price_low", page: 2, scope: "closed", q: "villa" });
    const bad = parsePublicFilter({ listing: "steal", region: "Narnia", min: "-4", max: "abc", beds: "99", sort: "random", page: "-1", type: "castle", category: "x" });
    expect(bad).toEqual({});
  });

  it("limits the search text and ignores repeated parameters beyond the first", () => {
    expect(parsePublicFilter({ q: "a".repeat(500) }).q).toHaveLength(80);
    expect(parsePublicFilter({ listing: ["sale", "rent"] }).listing).toBe("sale");
    expect(parsePublicFilter({ page: "100000" }).page).toBeUndefined();
  });
});

describe("property page data", () => {
  it("returns details, land facts and a listed date", async () => {
    const p = await make({
      title: `${tag} plot`, category: "land", propertyType: "residential_plot", bedrooms: undefined, bathrooms: undefined,
      landSizeSqm: 650, landDetails: { plotDimensions: "25 x 26 m", titleType: "Leasehold" },
    });
    const d = await getPublicBySlug(db, storage, p.slug);
    expect(d?.land.map((l) => l.label)).toContain("Plot dimensions");
    expect(d?.land.find((l) => l.value === "Leasehold")?.label).toMatch(/as stated by the owner/);
    expect(d?.postedAt).toBeInstanceOf(Date);
    expect(d?.media.length).toBe(1);
  });

  it("finds similar live properties of the same kind, newest in the same city first", async () => {
    const a = await make({ title: `${tag} sim main` });
    const same = await make({ title: `${tag} sim same city` });
    await make({ title: `${tag} sim rent`, listingType: "rent", rentPeriod: "month" });
    const card = (await find({ q: `${tag} sim main` })).items[0];
    const sim = await similarPublic(db, storage, card, 10);
    expect(sim.map((s) => s.slug)).toContain(same.slug);
    expect(sim.map((s) => s.slug)).not.toContain(a.slug);
    expect(sim.every((s) => s.listingType === "sale")).toBe(true);
  });

  it("lists exactly the public properties in the sitemap", async () => {
    const live = await make({ title: `${tag} map live` });
    const draft = await make({ title: `${tag} map draft` }, "draft");
    const slugs = (await sitemapEntries(db)).map((r) => r.slug);
    expect(slugs).toContain(live.slug);
    expect(slugs).not.toContain(draft.slug);
  });
});

describe("structured data and contact links", () => {
  it("builds listing data with availability, and marks closed deals as sold out", async () => {
    const live = await getPublicBySlug(db, storage, (await make({ title: `${tag} ld live` })).slug);
    const sold = await getPublicBySlug(db, storage, (await make({ title: `${tag} ld sold` }, "sold")).slug);
    const a = jsonLd(live!, "https://example.com");
    const s = jsonLd(sold!, "https://example.com");
    expect(a["@type"]).toBe("RealEstateListing");
    expect(a.offers?.availability).toBe("https://schema.org/InStock");
    expect(a.offers?.priceCurrency).toBe("GHS");
    expect(a.offers?.price).toBe("1000000.00");
    expect(s.offers?.availability).toBe("https://schema.org/SoldOut");
    expect(JSON.stringify(a)).not.toContain("Secret Close");
  });

  it("escapes script-closing text inside embedded JSON", () => {
    expect(safeJson({ t: "</script><script>alert(1)</script>" })).not.toContain("</script>");
  });

  it("reads contact settings only when valid, and builds a WhatsApp link", () => {
    expect(siteSettings({ PUBLIC_WHATSAPP_NUMBER: "+233 24 123 4567", PUBLIC_CONTACT_EMAIL: "hello@example.com", APP_URL: "https://x.test/" })).toMatchObject({ whatsapp: "233241234567", email: "hello@example.com", url: "https://x.test" });
    expect(siteSettings({ PUBLIC_WHATSAPP_NUMBER: "12", PUBLIC_CONTACT_EMAIL: "nope" })).toMatchObject({ whatsapp: null, email: null });
    expect(whatsappLink("233241234567", "Hi there")).toBe("https://wa.me/233241234567?text=Hi%20there");
  });
});

describe("the area map", () => {
  it("shows only the rough area, never the exact spot", async () => {
    const p = await make({ title: `${tag} mapped`, latitude: 5.603716, longitude: -0.186964 });
    const shown = await getPublicBySlug(db, storage, p.slug);
    expect(shown?.area).toEqual({ lat: 5.6, lng: -0.19 });
    expect(JSON.stringify(shown)).not.toContain("5.603716");
    expect(JSON.stringify(shown)).not.toContain("0.186964");
  });

  it("shows no map when the property has no location", async () => {
    const p = await make({ title: `${tag} unmapped` });
    expect((await getPublicBySlug(db, storage, p.slug))?.area).toBeNull();
  });
});

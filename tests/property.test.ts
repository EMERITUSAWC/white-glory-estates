import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, pool } from "@/db/client";
import { auditLog, properties, propertyStatusHistory } from "@/db/schema";
import { PermissionDenied } from "@/lib/rbac/access";
import { assignAgent, changeStatus, createProperty, EDITED_BY_SOMEONE_ELSE, getProperty, listProperties, PropertyError, setFeatured, updateProperty } from "@/lib/property/service";
import { addFakePhoto, makeEmployee } from "./helpers";

const base = {
  title: "Four bedroom house in East Legon",
  description: "A well kept four bedroom house with a garden, a boys quarters and good road access for families.",
  category: "residential" as const,
  propertyType: "house",
  listingType: "sale" as const,
  priceMinor: 250_000_000,
  region: "Greater Accra" as const,
  city: "Accra",
  neighbourhood: "East Legon",
};
const today = new Date().toISOString().slice(0, 10);

let admin: { userId: string };
let agent: { userId: string };
let acquisition: { userId: string };
let marketing: { userId: string };
let finance: { userId: string };

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
  agent = { userId: (await makeEmployee("sales_lettings")).id };
  acquisition = { userId: (await makeEmployee("acquisition")).id };
  marketing = { userId: (await makeEmployee("marketing")).id };
  finance = { userId: (await makeEmployee("finance")).id };
});

async function published(over: Record<string, unknown> = {}) {
  const p = await createProperty(db, admin, { ...base, ...over });
  await addFakePhoto(p.id, admin.userId);
  await changeStatus(db, admin, p.id, { to: "available" });
  return p;
}

describe("creating properties", () => {
  it("gives each property a permanent unique reference, slug and a draft status with history", async () => {
    const a = await createProperty(db, acquisition, base);
    const b = await createProperty(db, acquisition, base);
    expect(a.reference).toMatch(/^WG-\d{6}$/);
    expect(a.reference).not.toBe(b.reference);
    expect(a.slug).toContain(a.reference.toLowerCase());
    expect(a.status).toBe("draft");
    const full = await getProperty(db, admin, a.id);
    expect(full?.history).toHaveLength(1);
    expect(full?.history[0].toStatus).toBe("draft");
  });

  it("refuses staff who cannot create, and logs the refusal", async () => {
    await expect(createProperty(db, finance, base)).rejects.toBeInstanceOf(PermissionDenied);
    const { rows } = await pool.query("select 1 from audit_log where actor_user_id = $1 and action = 'denied:property.create'", [finance.userId]);
    expect(rows.length).toBe(1);
  });

  it("rejects a type that does not belong to the category, and rent without a period", async () => {
    await expect(createProperty(db, admin, { ...base, propertyType: "warehouse" })).rejects.toThrow(/does not belong/);
    await expect(createProperty(db, admin, { ...base, listingType: "rent" })).rejects.toThrow(/per month/);
  });

  it("never lets the reference or web address change", async () => {
    const p = await createProperty(db, admin, base);
    await expect(pool.query("update properties set reference = 'WG-000001' where id = $1", [p.id])).rejects.toThrow(/can never change/);
    await expect(pool.query("update properties set slug = 'x' where id = $1", [p.id])).rejects.toThrow(/can never change/);
    const edited = await updateProperty(db, admin, p.id, { title: "A completely new title for the house" });
    expect(edited.slug).toBe(p.slug);
  });
});

describe("publishing", () => {
  it("will not publish a property that has no photo", async () => {
    const p = await createProperty(db, admin, base);
    await expect(changeStatus(db, admin, p.id, { to: "available" })).rejects.toThrow(/at least one photo/);
    await addFakePhoto(p.id, admin.userId);
    expect((await changeStatus(db, admin, p.id, { to: "available" })).status).toBe("available");
  });

  it("will not publish a property that has no price or a short description", async () => {
    const p = await createProperty(db, admin, { ...base, priceMinor: null, description: "short" });
    await expect(changeStatus(db, admin, p.id, { to: "available" })).rejects.toThrow(/a price.*description/);
  });

  it("lets marketing publish but not mark a property sold", async () => {
    const p = await createProperty(db, admin, base);
    await addFakePhoto(p.id, admin.userId);
    await changeStatus(db, marketing, p.id, { to: "available" });
    await expect(changeStatus(db, marketing, p.id, { to: "sold", transactionDate: today, agentUserId: agent.userId })).rejects.toBeInstanceOf(PermissionDenied);
  });

  it("only features available properties", async () => {
    const draft = await createProperty(db, admin, base);
    await expect(setFeatured(db, admin, draft.id, true)).rejects.toThrow(/available/);
    const live = await published();
    await setFeatured(db, admin, live.id, true);
    expect((await getProperty(db, admin, live.id))?.featured).toBe(true);
  });
});

describe("selling, renting, leasing and the archive", () => {
  it("moves a Sold property into the Sold archive with date, agent and history, keeping the record", async () => {
    const p = await published();
    await setFeatured(db, admin, p.id, true);
    const sold = await changeStatus(db, agent, p.id, { to: "sold", transactionDate: today, agentUserId: agent.userId, reason: "Cash buyer" });
    expect(sold.status).toBe("sold");
    expect(sold.transactionDate).toBe(today);
    expect(sold.agentUserId).toBe(agent.userId);
    expect(sold.archivedAt).not.toBeNull();
    expect(sold.featured).toBe(false);
    const archive = await listProperties(db, admin, { archive: "sold" });
    expect(archive.rows.map((r) => r.id)).toContain(p.id);
    const active = await listProperties(db, admin, { status: ["available", "reserved", "under_negotiation"] });
    expect(active.rows.map((r) => r.id)).not.toContain(p.id);
    const full = await getProperty(db, admin, p.id);
    expect(full?.history.map((h) => h.toStatus)).toEqual(["sold", "available", "draft"]);
    expect(full?.archiveSection).toBe("sold");
  });

  it("needs a deal date, an agent and a type-matched status", async () => {
    const p = await published();
    await expect(changeStatus(db, admin, p.id, { to: "sold", agentUserId: agent.userId })).rejects.toThrow(/date/);
    await expect(changeStatus(db, admin, p.id, { to: "sold", transactionDate: "2999-01-01", agentUserId: agent.userId })).rejects.toThrow(/future/);
    await expect(changeStatus(db, admin, p.id, { to: "sold", transactionDate: today })).rejects.toThrow(/agent/);
    await expect(changeStatus(db, admin, p.id, { to: "rented", transactionDate: today, agentUserId: agent.userId })).rejects.toThrow(PropertyError);
  });

  it("archives Rented and Leased properties in their own sections", async () => {
    const r = await published({ listingType: "rent", rentPeriod: "month", priceMinor: 500_000 });
    await changeStatus(db, admin, r.id, { to: "rented", transactionDate: today, agentUserId: agent.userId });
    const l = await published({ listingType: "lease", rentPeriod: "year", priceMinor: 9_000_000 });
    await changeStatus(db, admin, l.id, { to: "leased", transactionDate: today, agentUserId: agent.userId });
    expect((await listProperties(db, admin, { archive: "rented" })).rows.map((x) => x.id)).toContain(r.id);
    expect((await listProperties(db, admin, { archive: "leased" })).rows.map((x) => x.id)).toContain(l.id);
    expect((await listProperties(db, admin, { archive: "sold" })).rows.map((x) => x.id)).not.toContain(r.id);
  });

  it("needs a reason to withdraw, then shows it in the Withdrawn archive", async () => {
    const p = await published();
    await expect(changeStatus(db, admin, p.id, { to: "withdrawn" })).rejects.toThrow(/reason/);
    await changeStatus(db, admin, p.id, { to: "withdrawn", reason: "Owner changed their mind" });
    expect((await listProperties(db, admin, { archive: "withdrawn" })).rows.map((x) => x.id)).toContain(p.id);
  });

  it("restores a mistaken sale only for staff who may restore, and logs it", async () => {
    const p = await published();
    await changeStatus(db, admin, p.id, { to: "sold", transactionDate: today, agentUserId: agent.userId });
    await expect(changeStatus(db, agent, p.id, { to: "available" })).rejects.toBeInstanceOf(PermissionDenied);
    const back = await changeStatus(db, admin, p.id, { to: "available", reason: "Sold by mistake" });
    expect(back.status).toBe("available");
    expect(back.archivedAt).toBeNull();
    expect(back.transactionDate).toBeNull();
    const full = await getProperty(db, admin, p.id);
    expect(full?.history[0]).toMatchObject({ fromStatus: "sold", toStatus: "available", reason: "Sold by mistake" });
    const logged = await db.select().from(auditLog).where(eq(auditLog.entityId, p.id));
    expect(logged.filter((a) => a.action === "property.status_changed")).toHaveLength(3);
  });

  it("refuses price changes on archived records until restored", async () => {
    const p = await published();
    await changeStatus(db, admin, p.id, { to: "sold", transactionDate: today, agentUserId: agent.userId });
    await expect(updateProperty(db, admin, p.id, { priceMinor: 1 })).rejects.toThrow(/Restore/);
  });
});

describe("records are never deleted", () => {
  it("the database refuses DELETE, TRUNCATE and edits to history", async () => {
    const p = await published();
    await expect(pool.query("delete from properties where id = $1", [p.id])).rejects.toThrow(/kept permanently/);
    await expect(pool.query("truncate properties cascade")).rejects.toThrow();
    await expect(pool.query("update property_status_history set reason = 'x'")).rejects.toThrow(/kept permanently/);
    await expect(pool.query("delete from property_status_history")).rejects.toThrow(/kept permanently/);
    const rows = await db.select().from(properties).where(eq(properties.id, p.id));
    expect(rows).toHaveLength(1);
    expect((await db.select().from(propertyStatusHistory).where(eq(propertyStatusHistory.propertyId, p.id))).length).toBeGreaterThan(0);
  });
});

describe("agents, price audit and search", () => {
  it("only active staff can be assigned as agent; price changes are audited with before and after", async () => {
    const p = await published();
    await assignAgent(db, admin, p.id, agent.userId);
    await pool.query("update users set status = 'suspended' where id = $1", [marketing.userId]);
    await expect(assignAgent(db, admin, p.id, marketing.userId)).rejects.toThrow(/active staff/);
    await pool.query("update users set status = 'active' where id = $1", [marketing.userId]);
    await updateProperty(db, admin, p.id, { priceMinor: 300_000_000 });
    const { rows } = await pool.query("select before, after from audit_log where entity_id = $1 and action = 'property.price_changed'", [p.id]);
    expect(rows[0].before.priceMinor).toBe(250_000_000);
    expect(rows[0].after.priceMinor).toBe(300_000_000);
  });

  it("filters by archive date, location and search text, and treats % in search as plain text", async () => {
    const p = await published({ neighbourhood: "Cantonments", city: "Accra" });
    await changeStatus(db, admin, p.id, { to: "sold", transactionDate: today, agentUserId: agent.userId });
    const hit = await listProperties(db, admin, { archive: "sold", dateFrom: today, dateTo: today, q: "cantonments" });
    expect(hit.rows.map((r) => r.id)).toContain(p.id);
    const miss = await listProperties(db, admin, { archive: "sold", dateFrom: "2000-01-01", dateTo: "2000-01-02" });
    expect(miss.rows.map((r) => r.id)).not.toContain(p.id);
    const wild = await listProperties(db, admin, { q: "%" });
    expect(wild.total).toBe(0);
    await expect(listProperties(db, finance, { q: "x" })).resolves.toBeDefined();
  });
});

describe("two people editing at once", () => {
  it("saves when nobody else changed the property since the form was opened", async () => {
    const p = await createProperty(db, admin, base);
    // A brand new row carries the database clock, which is finer than JavaScript's. That must still match.
    const edited = await updateProperty(db, admin, p.id, { title: "First edit of a newly made property" }, { expectedVersion: p.updatedAt.toISOString() });
    expect(edited.title).toBe("First edit of a newly made property");
  });
  it("refuses a save from a form opened before someone else's save", async () => {
    const p = await createProperty(db, admin, base);
    const opened = p.updatedAt.toISOString();
    await updateProperty(db, admin, p.id, { title: "Colleague changed the title first" }, { expectedVersion: opened });
    await expect(updateProperty(db, admin, p.id, { title: "My older change" }, { expectedVersion: opened })).rejects.toThrow(EDITED_BY_SOMEONE_ELSE);
    const [row] = await db.select().from(properties).where(eq(properties.id, p.id));
    expect(row.title).toBe("Colleague changed the title first");
  });
  it("two saves from the same opened form at the same moment: only one lands", async () => {
    const p = await createProperty(db, admin, base);
    const opened = p.updatedAt.toISOString();
    const r = await Promise.allSettled([
      updateProperty(db, admin, p.id, { title: "Parallel save number one here" }, { expectedVersion: opened }),
      updateProperty(db, admin, p.id, { title: "Parallel save number two here" }, { expectedVersion: opened }),
    ]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });
  it("a nonsense version is refused rather than ignored", async () => {
    const p = await createProperty(db, admin, base);
    await expect(updateProperty(db, admin, p.id, { title: "Should not save this title" }, { expectedVersion: "yesterday" })).rejects.toThrow(PropertyError);
  });
});

describe("map location", () => {
  it("needs both latitude and longitude, or neither", async () => {
    await expect(createProperty(db, admin, { ...base, latitude: 5.6 })).rejects.toThrow(PropertyError);
    await expect(createProperty(db, admin, { ...base, longitude: -0.18 })).rejects.toThrow(PropertyError);
    const p = await createProperty(db, admin, { ...base, latitude: 5.6037, longitude: -0.187 });
    expect(p.latitude).toBe(5.6037);
    expect(p.longitude).toBe(-0.187);
  });

  it("refuses places that cannot exist", async () => {
    await expect(createProperty(db, admin, { ...base, latitude: 95, longitude: 0 })).rejects.toThrow(PropertyError);
    await expect(createProperty(db, admin, { ...base, latitude: 0, longitude: 200 })).rejects.toThrow(PropertyError);
    await expect(createProperty(db, admin, { ...base, latitude: Number.NaN, longitude: 0 })).rejects.toThrow(PropertyError);
  });

  it("can clear a location again", async () => {
    const p = await createProperty(db, admin, { ...base, latitude: 5.6, longitude: -0.2 });
    const cleared = await updateProperty(db, admin, p.id, { latitude: null, longitude: null });
    expect(cleared.latitude).toBeNull();
  });
});

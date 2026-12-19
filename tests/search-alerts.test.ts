import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import { notifications, savedSearches, users } from "@/db/schema";
import { LocalStorage } from "@/lib/storage";
import { changeStatus, createProperty } from "@/lib/property/service";
import { registerCustomer, closeAccount, CustomerError } from "@/lib/customer/service";
import { alertFilter, describeSearch, listSearches, MAX_ALERTS, processSearchAlerts, saveSearch, stopSearchByToken } from "@/lib/customer/alerts";
import { parsePublicFilter } from "@/lib/property/public";
import { addFakePhoto, makeEmployee } from "./helpers";

const storage = new LocalStorage("/tmp/wg-alerts-test");
const tag = `al${randomUUID().slice(0, 8)}`;
const PW = "a long and private passphrase 42";
let admin: { userId: string };

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
});

async function customer(verified = true) {
  const email = `${randomUUID().slice(0, 8)}@example.com`;
  const { userId } = await registerCustomer(db, { name: "Abena Owusu", email, password: PW, consent: true } as never, { ip: `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` });
  if (verified) await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, userId));
  return { userId, email };
}
async function listing(over: Record<string, unknown> = {}) {
  const p = await createProperty(db, admin, {
    title: `${tag} house ${Math.random()}`, description: `A bright family house in a quiet street with a garden and easy road access. ${tag}`,
    category: "residential", propertyType: "house", listingType: "sale", priceMinor: 100_000_000, region: "Ashanti", city: "Kumasi", ...over,
  });
  await addFakePhoto(p.id, admin.userId);
  await changeStatus(db, admin, p.id, { to: "available" });
  return p;
}
const backdate = (id: string, hours: number) => db.update(savedSearches).set({ lastCheckedAt: new Date(Date.now() - hours * 3600_000) }).where(eq(savedSearches.id, id));

describe("saved-search email alerts", () => {
  it("keeps only the search fields, and describes them plainly", () => {
    const f = alertFilter(parsePublicFilter({ listing: "sale", type: "house", region: "Ashanti", max: "500000", currency: "GHS", page: "3", sort: "price_low" }));
    expect(f).toEqual({ listing: "sale", type: "house", region: "Ashanti", max: 500000, currency: "GHS" });
    expect(describeSearch(f)).toBe("House for sale, in Ashanti, up to GHS 500,000");
  });

  it("needs a confirmed email and at least one thing to search for, and does not save the same search twice", async () => {
    const unconfirmed = await customer(false);
    await expect(saveSearch(db, unconfirmed.userId, { region: "Ashanti" })).rejects.toThrow(/Confirm your email/);
    const c = await customer();
    await expect(saveSearch(db, c.userId, {})).rejects.toBeInstanceOf(CustomerError);
    const a = await saveSearch(db, c.userId, { region: "Ashanti", sort: "price_low" });
    const b = await saveSearch(db, c.userId, { region: "Ashanti", page: 2 });
    expect(b.id).toBe(a.id);
    for (let i = 1; i < MAX_ALERTS; i++) await saveSearch(db, c.userId, { region: "Ashanti", beds: i });
    await expect(saveSearch(db, c.userId, { region: "Volta" })).rejects.toThrow(/up to/);
  });

  it("emails new matching listings once, and not listings from before the last check", async () => {
    const c = await customer();
    await listing({ city: `Old${tag}` });
    const s = await saveSearch(db, c.userId, { city: `New${tag}` });
    await backdate(s.id, 25);
    const fresh = await listing({ city: `New${tag}` });
    await listing({ city: `Other${tag}` });
    const run = await processSearchAlerts(db, storage);
    expect(run.emailed).toBeGreaterThanOrEqual(1);
    const mails = await db.select().from(notifications).where(and(eq(notifications.entityType, "saved_search"), eq(notifications.entityId, s.id)));
    expect(mails).toHaveLength(1);
    expect(mails[0].toAddress).toBe(c.email);
    expect(mails[0].body).toContain(fresh.slug);
    expect(mails[0].body).toContain("/alerts/stop/");
    // A second run straight away sends nothing more: the search is not due again for about a day.
    await processSearchAlerts(db, storage);
    expect(await db.select().from(notifications).where(and(eq(notifications.entityType, "saved_search"), eq(notifications.entityId, s.id)))).toHaveLength(1);
  });

  it("stops by the link in the email, and when the account is closed", async () => {
    const c = await customer();
    const s = await saveSearch(db, c.userId, { region: "Volta" });
    await stopSearchByToken(db, "not-a-token");
    expect(await listSearches(db, c.userId)).toHaveLength(1);
    await stopSearchByToken(db, s.stopToken);
    expect(await listSearches(db, c.userId)).toHaveLength(0);
    const d = await customer();
    await saveSearch(db, d.userId, { region: "Volta" });
    await closeAccount(db, d.userId, PW);
    expect(await listSearches(db, d.userId)).toHaveLength(0);
  });
});

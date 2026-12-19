import { beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { propertyMedia } from "@/db/schema";
import { LocalStorage } from "@/lib/storage";
import { changeStatus, createProperty } from "@/lib/property/service";
import { FlyerError, flyerData, flyerPdf } from "@/lib/property/flyer";
import { addFakePhoto, makeEmployee } from "./helpers";

const storage = new LocalStorage("/tmp/wg-flyer-test");
const tag = `fl${Math.random().toString(36).slice(2, 8)}`;
let admin: { userId: string }, team: { userId: string };

beforeAll(async () => {
  admin = { userId: (await makeEmployee("super_admin")).id };
  team = { userId: (await makeEmployee("customer_relations")).id };
});

async function property(publish: boolean) {
  const p = await createProperty(db, admin, {
    title: `${tag} four-bedroom house with garden`, description: `A bright family house in a quiet street with a garden, borehole water and easy road access. ${tag}`,
    category: "residential", propertyType: "house", listingType: "sale", priceMinor: 250_000_000, region: "Greater Accra", city: "Accra",
    neighbourhood: "East Legon", addressLine: "Plot 7 Secret Lane", bedrooms: 4, bathrooms: 3, features: ["Borehole", "Boys' quarters"],
  });
  const mediaId = await addFakePhoto(p.id, admin.userId);
  const [m] = await db.select().from(propertyMedia).where(eq(propertyMedia.id, mediaId));
  const webp = await sharp({ create: { width: 800, height: 500, channels: 3, background: { r: 40, g: 90, b: 60 } } }).webp().toBuffer();
  await storage.put("public", `${m.baseKey}/large.webp`, webp);
  if (publish) await changeStatus(db, admin, p.id, { to: "available" });
  return p;
}
const text = (b: Uint8Array) => Buffer.from(b).toString("latin1");

describe("property flyer", () => {
  it("makes a one-page PDF with the photo, price and contact, and never the street address", async () => {
    const p = await property(true);
    const d = await flyerData(db, storage, team, p.id);
    expect(d.photo?.width).toBe(800);
    const pdf = text(flyerPdf(d));
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("/Subtype /Image");
    expect(pdf).toContain("/Filter /DCTDecode");
    expect(pdf).toContain("GHS 2,500,000.00");
    expect(pdf).toContain(p.reference);
    expect(pdf).toContain("4 bedrooms");
    expect(pdf).not.toContain("Secret Lane");
    const xref = Number(pdf.match(/startxref\n(\d+)/)![1]);
    const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    offsets.forEach((o, i) => expect(pdf.slice(o).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });

  it("is refused for a property that is not live on the website", async () => {
    const p = await property(false);
    await expect(flyerData(db, storage, team, p.id)).rejects.toBeInstanceOf(FlyerError);
  });
});

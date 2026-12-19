import { and, asc, desc, eq } from "drizzle-orm";
import sharp from "sharp";
import type { Db } from "@/db/client";
import { properties, propertyMedia } from "@/db/schema";
import type { Storage } from "@/lib/storage";
import { requirePermission } from "@/lib/rbac/access";
import { t } from "@/lib/i18n";
import { formatNumber } from "@/lib/locale";
import { siteSettings } from "@/lib/site";
import { A4, PdfDocument, wrap } from "@/lib/pdf/simple";
import { documentMoney } from "@/lib/finance/document-pdf";
import { getPublicBySlug, placeText, type PublicProperty } from "./public";

export class FlyerError extends Error {}

export type FlyerData = {
  property: PublicProperty;
  photo: { jpeg: Uint8Array; width: number; height: number } | null;
  url: string;
  contact: { whatsapp: string | null; email: string | null };
};

/** A JPEG the PDF can hold, from the stored WebP. Kept to 1400 pixels wide so the file stays small enough for WhatsApp. */
export async function photoForPdf(webp: Buffer): Promise<{ jpeg: Uint8Array; width: number; height: number }> {
  const { data, info } = await sharp(webp).rotate().resize({ width: 1400, withoutEnlargement: true }).flatten({ background: "#ffffff" }).toColourspace("srgb").jpeg({ quality: 78 }).toBuffer({ resolveWithObject: true });
  return { jpeg: new Uint8Array(data), width: info.width, height: info.height };
}

/**
 * Everything the one-page flyer shows. It is built from the public listing, so it never holds the street address,
 * the owner's details or anything else kept off the website. Only properties that are live on the site can have one.
 */
export async function flyerData(db: Db, storage: Storage, actor: { userId: string }, propertyId: string): Promise<FlyerData> {
  await requirePermission(db, actor, "property.view", "property");
  const [row] = await db.select({ slug: properties.slug }).from(properties).where(eq(properties.id, propertyId));
  if (!row) throw new FlyerError("That property was not found.");
  const p = await getPublicBySlug(db, storage, row.slug);
  if (!p || p.closed) throw new FlyerError("A flyer can only be made for a property that is live on the website. Publish it first.");
  const [cover] = await db
    .select({ baseKey: propertyMedia.baseKey })
    .from(propertyMedia)
    .where(and(eq(propertyMedia.propertyId, propertyId), eq(propertyMedia.kind, "photo")))
    .orderBy(desc(propertyMedia.isCover), asc(propertyMedia.sortOrder), asc(propertyMedia.createdAt))
    .limit(1);
  let photo: FlyerData["photo"] = null;
  if (cover?.baseKey) {
    const body = await storage.get("public", `${cover.baseKey}/large.webp`);
    if (body) photo = await photoForPdf(body);
  }
  const site = siteSettings();
  return { property: p, photo, url: `${site.url}/properties/${p.slug}`, contact: { whatsapp: site.whatsapp ?? null, email: site.email ?? null } };
}

const FOREST: [number, number, number] = [31, 68, 48];
const GOLD: [number, number, number] = [216, 189, 138];
const IVORY: [number, number, number] = [250, 246, 236];
const SOFT: [number, number, number] = [96, 96, 96];
const LEFT = 48;
const RIGHT = A4.width - 48;
const WIDTH = RIGHT - LEFT;

function priceLine(p: PublicProperty): string | null {
  if (!p.priceMinor) return null;
  const base = documentMoney(p.priceMinor, p.currency);
  const per = { month: "price.perMonth", quarter: "price.perQuarter", year: "price.perYear" } as const;
  return p.listingType !== "sale" && p.rentPeriod && p.rentPeriod in per ? t(per[p.rentPeriod as keyof typeof per], { price: base }) : base;
}

export function flyerPdf(d: FlyerData): Uint8Array {
  const p = d.property;
  const site = siteSettings();
  const pdf = new PdfDocument({ title: `${p.reference} ${p.title}`, author: site.name });
  pdf.rect(0, 0, A4.width, 78, FOREST);
  pdf.text(LEFT, 24, site.name, { size: 15, bold: true, color: IVORY });
  const kind = p.listingType === "sale" ? t("flyer.forSale") : p.listingType === "rent" ? t("flyer.forRent") : t("flyer.forLease");
  pdf.text(RIGHT, 26, kind.toUpperCase(), { size: 12, bold: true, color: GOLD, align: "right" });
  pdf.text(LEFT, 48, p.reference, { size: 9, color: GOLD });

  let y = 96;
  if (d.photo) {
    pdf.image(d.photo.jpeg, d.photo, LEFT, y, WIDTH, 290);
    y += 306;
  }
  y = pdf.paragraph(LEFT, y, WIDTH, p.title, { size: 20, bold: true, color: FOREST, lineGap: 1.2 });
  const place = placeText(p);
  if (place) {
    pdf.text(LEFT, y + 2, place, { size: 11, color: SOFT });
    y += 20;
  }
  const price = priceLine(p);
  if (price) {
    pdf.text(LEFT, y + 6, price, { size: 18, bold: true });
    y += 34;
  }

  const facts = [
    p.propertyTypeLabel,
    p.bedrooms ? t("flyer.beds", { n: p.bedrooms }) : null,
    p.bathrooms ? t("flyer.baths", { n: p.bathrooms }) : null,
    p.buildingSizeSqm ? `${formatNumber(p.buildingSizeSqm)} m2` : null,
    p.landSizeSqm ? t("flyer.land", { size: formatNumber(p.landSizeSqm) }) : null,
  ].filter(Boolean) as string[];
  pdf.line(LEFT, y, RIGHT, y, GOLD, 0.75);
  pdf.text(LEFT, y + 9, facts.join("   |   "), { size: 10.5, bold: true });
  y += 30;
  pdf.line(LEFT, y - 4, RIGHT, y - 4, GOLD, 0.75);

  // Keep everything above the contact footer: the features and badge get their room first, the description fills what is left.
  const footTop = A4.height - 120;
  const features = p.features.slice(0, 10);
  const below = (features.length ? 26 + Math.ceil(features.length / 2) * 15 : 0) + (p.checkedByTeam ? 18 : 0) + 16;
  const description = p.description.replace(/\s+/g, " ").trim();
  if (description) {
    const lineHeight = 10 * 1.4;
    const room = Math.max(0, Math.floor((footTop - below - (y + 6)) / lineHeight));
    const lines = wrap(description, WIDTH, 10);
    const shown = lines.slice(0, room);
    if (shown.length && shown.length < lines.length) shown[shown.length - 1] = `${shown[shown.length - 1].replace(/\s+\S*$/, "")}...`;
    shown.forEach((l, i) => pdf.text(LEFT, y + 6 + i * lineHeight, l, { size: 10 }));
    y += 6 + shown.length * lineHeight;
  }
  if (features.length) {
    y += 8;
    pdf.text(LEFT, y, t("prop.features"), { size: 11, bold: true, color: FOREST });
    y += 18;
    features.forEach((f, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      pdf.text(LEFT + col * (WIDTH / 2), y + row * 15, `- ${f}`.slice(0, 48), { size: 9.5 });
    });
    y += Math.ceil(features.length / 2) * 15;
  }
  if (p.checkedByTeam) {
    y += 8;
    pdf.text(LEFT, y, t("checks.badge"), { size: 10, bold: true, color: FOREST });
  }

  // Footer with how to get in touch. Contact details come from the site's own settings, never from the listing.
  pdf.rect(0, footTop, A4.width, 120, IVORY);
  pdf.line(LEFT, footTop + 14, RIGHT, footTop + 14, GOLD, 0.75);
  pdf.text(LEFT, footTop + 26, t("flyer.viewing"), { size: 12, bold: true, color: FOREST });
  const lines = [
    d.contact.whatsapp ? t("flyer.whatsapp", { number: `+${d.contact.whatsapp}` }) : null,
    d.contact.email ? t("flyer.email", { email: d.contact.email }) : null,
    t("flyer.online", { url: d.url.replace(/^https?:\/\//, "") }),
  ].filter(Boolean) as string[];
  lines.forEach((l, i) => pdf.text(LEFT, footTop + 48 + i * 15, l, { size: 10 }));
  pdf.text(LEFT, footTop + 98, t("flyer.note", { reference: p.reference }), { size: 8, color: SOFT });
  return pdf.toBytes();
}

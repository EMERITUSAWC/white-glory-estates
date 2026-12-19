import { and, eq, gte, min, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { appointments, enquiries, properties, propertyStatusHistory } from "@/db/schema";
import { requirePermission } from "@/lib/rbac/access";
import { formatCalendarDate, formatDate } from "@/lib/locale";
import { siteSettings } from "@/lib/site";
import { A4, PdfDocument } from "@/lib/pdf/simple";
import { documentMoney } from "@/lib/finance/document-pdf";
import { SOURCE_LABELS, type EnquirySource } from "@/lib/enquiry/constants";
import { STATUS_LABELS, type PropertyStatus } from "./lifecycle";

export class OwnerReportError extends Error {}

/**
 * What the agency has done for an owner's listing, in numbers they can check: how long it has been on the market,
 * how many people asked about it, and how many viewings took place. It never names the people who enquired.
 */
export type OwnerReport = {
  generatedAt: Date;
  property: { reference: string; title: string; status: PropertyStatus; priceMinor: number | null; currency: string; listingType: string };
  listedOn: Date | null;
  daysListed: number | null;
  enquiries: { total: number; last30: number; bySource: { source: EnquirySource; n: number }[] };
  viewings: { completed: number; upcoming: number; cancelled: number; noShow: number };
  weekly: { weekStart: string; enquiries: number }[];
};

const DAY = 86_400_000;

export async function ownerReportData(db: Db, actor: { userId: string }, propertyId: string, now = new Date()): Promise<OwnerReport> {
  await requirePermission(db, actor, "enquiry.view", "property");
  const [p] = await db.select().from(properties).where(eq(properties.id, propertyId));
  if (!p) throw new OwnerReportError("That property was not found.");
  const [listed] = await db
    .select({ at: min(propertyStatusHistory.changedAt) })
    .from(propertyStatusHistory)
    .where(and(eq(propertyStatusHistory.propertyId, propertyId), eq(propertyStatusHistory.toStatus, "available")));
  const listedOn = listed?.at ? new Date(listed.at) : null;
  const real = and(eq(enquiries.propertyId, propertyId), ne(enquiries.status, "spam"));
  const bySource = await db.select({ source: enquiries.source, n: sql<string>`count(*)` }).from(enquiries).where(real).groupBy(enquiries.source);
  const total = bySource.reduce((a, r) => a + Number(r.n), 0);
  const since30 = new Date(now.getTime() - 30 * DAY);
  const [recent] = await db.select({ n: sql<string>`count(*)` }).from(enquiries).where(and(real, gte(enquiries.createdAt, since30)));
  const visits = await db.select({ status: appointments.status, upcoming: sql<boolean>`${appointments.scheduledAt} > ${now}`, n: sql<string>`count(*)` }).from(appointments).where(eq(appointments.propertyId, propertyId)).groupBy(appointments.status, sql`2`);
  const count = (status: string, upcoming?: boolean) => visits.filter((v) => v.status === status && (upcoming === undefined || v.upcoming === upcoming)).reduce((a, v) => a + Number(v.n), 0);
  // Enquiries per week for the last 8 weeks, oldest first, weeks starting on Monday (UTC).
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7)));
  const from = new Date(monday.getTime() - 7 * 7 * DAY);
  const weeks = await db
    .select({ week: sql<string>`to_char(date_trunc('week', ${enquiries.createdAt} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`, n: sql<string>`count(*)` })
    .from(enquiries)
    .where(and(real, gte(enquiries.createdAt, from)))
    .groupBy(sql`1`);
  const weekly = Array.from({ length: 8 }, (_, i) => {
    const start = new Date(from.getTime() + i * 7 * DAY).toISOString().slice(0, 10);
    return { weekStart: start, enquiries: Number(weeks.find((w) => w.week === start)?.n ?? 0) };
  });
  return {
    generatedAt: now,
    property: { reference: p.reference, title: p.title, status: p.status, priceMinor: p.priceMinor, currency: p.currency, listingType: p.listingType },
    listedOn,
    daysListed: listedOn ? Math.max(0, Math.floor((now.getTime() - listedOn.getTime()) / DAY)) : null,
    enquiries: { total, last30: Number(recent?.n ?? 0), bySource: bySource.map((r) => ({ source: r.source, n: Number(r.n) })).sort((a, b) => b.n - a.n) },
    viewings: { completed: count("completed"), upcoming: count("scheduled", true), cancelled: count("cancelled"), noShow: count("no_show") },
    weekly,
  };
}

const FOREST: [number, number, number] = [31, 68, 48];
const GOLD: [number, number, number] = [216, 189, 138];
const IVORY: [number, number, number] = [250, 246, 236];
const SOFT: [number, number, number] = [96, 96, 96];
const LEFT = 48;
const RIGHT = A4.width - 48;
const WIDTH = RIGHT - LEFT;

export function ownerReportPdf(r: OwnerReport): Uint8Array {
  const site = siteSettings();
  const pdf = new PdfDocument({ title: `Listing report ${r.property.reference}`, author: site.name });
  pdf.rect(0, 0, A4.width, 84, FOREST);
  pdf.text(LEFT, 26, site.name, { size: 15, bold: true, color: IVORY });
  pdf.text(LEFT, 52, `Listing report for ${r.property.reference}`, { size: 10, color: GOLD });
  pdf.text(RIGHT, 52, formatDate(r.generatedAt, "long"), { size: 10, color: GOLD, align: "right" });

  let y = 108;
  y = pdf.paragraph(LEFT, y, WIDTH, r.property.title, { size: 18, bold: true, color: FOREST, lineGap: 1.2 });
  const price = r.property.priceMinor ? documentMoney(r.property.priceMinor, r.property.currency) : "No price set";
  pdf.text(LEFT, y + 4, `${STATUS_LABELS[r.property.status]}  |  ${price}`, { size: 11, color: SOFT });
  y += 34;

  // Four headline numbers.
  const boxes: [string, string][] = [
    [r.daysListed === null ? "Not yet listed" : String(r.daysListed), r.daysListed === null ? "" : r.listedOn ? `days on the market, since ${formatDate(r.listedOn, "short")}` : "days on the market"],
    [String(r.enquiries.total), "enquiries in total"],
    [String(r.enquiries.last30), "enquiries in the last 30 days"],
    [String(r.viewings.completed), "viewings held"],
  ];
  const bw = (WIDTH - 3 * 10) / 4;
  boxes.forEach(([big, small], i) => {
    const x = LEFT + i * (bw + 10);
    pdf.rect(x, y, bw, 74, IVORY);
    pdf.text(x + 10, y + 10, big, { size: big.length > 6 ? 12 : 24, bold: true, color: FOREST });
    pdf.paragraph(x + 10, y + 42, bw - 20, small, { size: 8.5, color: SOFT, lineGap: 1.2 });
  });
  y += 96;

  // Enquiries per week, as simple bars.
  pdf.text(LEFT, y, "Enquiries per week, last 8 weeks", { size: 11, bold: true, color: FOREST });
  y += 22;
  const max = Math.max(1, ...r.weekly.map((w) => w.enquiries));
  const chartH = 110;
  const slot = WIDTH / r.weekly.length;
  r.weekly.forEach((w, i) => {
    const h = (w.enquiries / max) * chartH;
    const x = LEFT + i * slot + slot * 0.2;
    if (h > 0) pdf.rect(x, y + chartH - h, slot * 0.6, h, FOREST);
    pdf.text(x + slot * 0.3, y + chartH - h - 14, String(w.enquiries), { size: 9, align: "center" });
    pdf.text(x + slot * 0.3, y + chartH + 6, formatCalendarDate(w.weekStart, "short").replace(/\s\d{4}$/, ""), { size: 8, color: SOFT, align: "center" });
  });
  pdf.line(LEFT, y + chartH, RIGHT, y + chartH, [200, 200, 200], 0.5);
  y += chartH + 36;

  pdf.text(LEFT, y, "Where enquiries came from", { size: 11, bold: true, color: FOREST });
  y += 20;
  if (r.enquiries.bySource.length === 0) {
    pdf.text(LEFT, y, "No enquiries yet.", { size: 10, color: SOFT });
    y += 18;
  }
  for (const s of r.enquiries.bySource) {
    pdf.text(LEFT, y, SOURCE_LABELS[s.source] ?? s.source, { size: 10 });
    pdf.text(RIGHT, y, String(s.n), { size: 10, bold: true, align: "right" });
    y += 18;
    pdf.line(LEFT, y - 5, RIGHT, y - 5, [225, 225, 225], 0.5);
  }
  y += 14;
  pdf.text(LEFT, y, "Viewings", { size: 11, bold: true, color: FOREST });
  y += 20;
  for (const [label, n] of [["Held", r.viewings.completed], ["Booked and still to come", r.viewings.upcoming], ["Cancelled", r.viewings.cancelled], ["Did not turn up", r.viewings.noShow]] as const) {
    pdf.text(LEFT, y, label, { size: 10 });
    pdf.text(RIGHT, y, String(n), { size: 10, bold: true, align: "right" });
    y += 18;
    pdf.line(LEFT, y - 5, RIGHT, y - 5, [225, 225, 225], 0.5);
  }

  const foot = A4.height - 60;
  pdf.line(LEFT, foot - 10, RIGHT, foot - 10, GOLD, 0.75);
  pdf.paragraph(LEFT, foot, WIDTH, "Counts come from the agency's records on the day shown above. Spam is left out. The names and contact details of people who enquired are kept private.", { size: 8, color: SOFT });
  return pdf.toBytes();
}

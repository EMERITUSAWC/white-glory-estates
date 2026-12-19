import { currencyInfo, formatCalendarDate, formatDate, localeSettings } from "@/lib/locale";
import { siteSettings } from "@/lib/site";
import { PdfDocument, A4 } from "@/lib/pdf/simple";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "./constants";

/** Invoice and receipt layout. Kept apart from the database code so it can be checked on its own. */

/** Company details printed on every invoice and receipt. Set them in the environment; empty ones are left off. */
export function businessDetails(env: Record<string, string | undefined> = process.env) {
  const site = siteSettings(env);
  const clean = (v: string | undefined, max = 200) => (v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  return {
    name: site.name,
    address: clean(env.BUSINESS_ADDRESS),
    phone: clean(env.BUSINESS_PHONE, 40),
    email: site.email ?? "",
    tin: clean(env.BUSINESS_TIN, 40),
    registration: clean(env.BUSINESS_REGISTRATION_NUMBER, 60),
  };
}

/** Money for a printed document. Uses the currency code (GHS, USD) because the built-in PDF fonts cannot draw the cedi sign. */
export function documentMoney(minor: number, currency: string, locale = localeSettings().locale): string {
  const digits = currencyInfo(currency).shownDigits;
  const major = (minor / 100).toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${currency} ${major}`;
}

/** The invoice number for a deal. One invoice per deal, numbered from the deal's own reference so it never changes. */
export function invoiceNumber(dealReference: string): string {
  return dealReference.replace(/^DEAL-/, "INV-");
}

const KIND_WORD: Record<string, string> = { sale: "Sale", rent: "Rental", lease: "Lease" };

export type InvoiceData = {
  number: string;
  issuedOn: Date;
  deal: { reference: string; kind: string; clientName: string; dealDate: string; currency: string; valueMinor: number; basis: "percent" | "fixed"; rateBp: number | null; commissionMinor: number; voided: boolean; voidReason: string | null };
  property: { reference: string; title: string };
  receivedMinor: number;
  balanceMinor: number;
};

export type ReceiptData = {
  number: string;
  issuedOn: Date;
  payment: { amountMinor: number; receivedOn: string; method: PaymentMethod; reference: string; voided: boolean; voidReason: string | null };
  deal: { reference: string; clientName: string; currency: string; commissionMinor: number; invoiceNumber: string };
  property: { reference: string; title: string };
  /** Paid on this deal up to and including this payment, voided payments left out. */
  paidToDateMinor: number;
  balanceAfterMinor: number;
};

// ---------------------------------------------------------------- drawing

const FOREST: [number, number, number] = [31, 68, 48];
const GOLD: [number, number, number] = [216, 189, 138];
const IVORY: [number, number, number] = [250, 246, 236];
const SOFT: [number, number, number] = [96, 96, 96];
const RED: [number, number, number] = [170, 30, 30];
const LEFT = 48;
const RIGHT = A4.width - 48;

function header(pdf: PdfDocument, title: string, number: string, issuedOn: Date, biz: ReturnType<typeof businessDetails>): number {
  pdf.rect(0, 0, A4.width, 96, FOREST);
  pdf.text(LEFT, 30, biz.name, { size: 17, bold: true, color: IVORY });
  pdf.text(LEFT, 56, [biz.address, biz.phone, biz.email].filter(Boolean).join("  |  "), { size: 9, color: GOLD });
  pdf.text(RIGHT, 30, title, { size: 17, bold: true, color: IVORY, align: "right" });
  pdf.text(RIGHT, 56, number, { size: 10, color: GOLD, align: "right" });
  let y = 116;
  const ids = [biz.tin && `TIN: ${biz.tin}`, biz.registration && `Registration: ${biz.registration}`].filter(Boolean).join("   ");
  if (ids) {
    pdf.text(LEFT, y, ids, { size: 9, color: SOFT });
  }
  pdf.text(RIGHT, y, `Issued ${formatDate(issuedOn, "long")}`, { size: 9, color: SOFT, align: "right" });
  y += 30;
  return y;
}

function voidBanner(pdf: PdfDocument, y: number, what: string, reason: string | null): number {
  pdf.rect(LEFT, y, RIGHT - LEFT, 44, [253, 236, 236]);
  pdf.text(LEFT + 12, y + 8, `VOID: this ${what} was cancelled and must not be used.`, { size: 11, bold: true, color: RED });
  if (reason) pdf.text(LEFT + 12, y + 26, `Reason: ${reason}`.slice(0, 110), { size: 9, color: RED });
  return y + 60;
}

function rows(pdf: PdfDocument, y: number, items: [string, string, boolean?][]): number {
  for (const [label, value, strong] of items) {
    pdf.text(LEFT, y, label, { size: 10, color: SOFT, bold: !!strong });
    pdf.text(RIGHT, y, value, { size: strong ? 12 : 10, bold: !!strong, align: "right" });
    y += strong ? 26 : 20;
    pdf.line(LEFT, y - 7, RIGHT, y - 7, [225, 225, 225], 0.5);
  }
  return y;
}

function footer(pdf: PdfDocument, lines: string[]): void {
  let y = A4.height - 48 - lines.length * 12;
  pdf.line(LEFT, y - 10, RIGHT, y - 10, GOLD, 0.75);
  for (const l of lines) y = pdf.paragraph(LEFT, y, RIGHT - LEFT, l, { size: 8, color: SOFT, lineGap: 1.3 });
}

const SAFETY = "We never change our payment details by email, SMS or WhatsApp. Before you pay, confirm the account with us by phone or in person.";

export function invoicePdf(data: InvoiceData, biz = businessDetails()): Uint8Array {
  const pdf = new PdfDocument({ title: `Invoice ${data.number}`, author: biz.name });
  const cur = data.deal.currency;
  let y = header(pdf, "INVOICE", data.number, data.issuedOn, biz);
  if (data.deal.voided) y = voidBanner(pdf, y, "invoice", data.deal.voidReason);
  pdf.text(LEFT, y, "Billed to", { size: 9, color: SOFT });
  pdf.text(LEFT, y + 14, data.deal.clientName, { size: 12, bold: true });
  pdf.text(RIGHT, y, "For", { size: 9, color: SOFT, align: "right" });
  pdf.text(RIGHT, y + 14, `${data.property.reference}  ${data.property.title}`.slice(0, 70), { size: 10, align: "right" });
  y += 54;
  const rate = data.deal.basis === "percent" && data.deal.rateBp ? `${(data.deal.rateBp / 100).toLocaleString(localeSettings().locale, { maximumFractionDigits: 2 })}% of the agreed value` : "Agreed fixed fee";
  y = rows(pdf, y, [
    ["Service", `Agency commission: ${KIND_WORD[data.deal.kind] ?? data.deal.kind}`],
    ["Deal", `${data.deal.reference}, agreed ${formatCalendarDate(data.deal.dealDate)}`],
    ["Agreed value", documentMoney(data.deal.valueMinor, cur)],
    ["Commission basis", rate],
    ["Commission", documentMoney(data.deal.commissionMinor, cur), true],
    ["Paid so far", documentMoney(data.receivedMinor, cur)],
    ["Balance due", documentMoney(data.deal.voided ? 0 : data.balanceMinor, cur), true],
  ]);
  if (!data.deal.voided && data.balanceMinor <= 0) pdf.text(LEFT, y + 6, "Paid in full. Thank you.", { size: 11, bold: true, color: FOREST });
  footer(pdf, [`Quote ${data.number} when you pay. ${SAFETY}`, "This invoice covers the agency's commission only."]);
  return pdf.toBytes();
}

export function receiptPdf(data: ReceiptData, biz = businessDetails()): Uint8Array {
  const pdf = new PdfDocument({ title: `Receipt ${data.number}`, author: biz.name });
  const cur = data.deal.currency;
  let y = header(pdf, "RECEIPT", data.number, data.issuedOn, biz);
  if (data.payment.voided) y = voidBanner(pdf, y, "receipt", data.payment.voidReason);
  pdf.text(LEFT, y, "Received from", { size: 9, color: SOFT });
  pdf.text(LEFT, y + 14, data.deal.clientName, { size: 12, bold: true });
  pdf.text(RIGHT, y, "Amount received", { size: 9, color: SOFT, align: "right" });
  pdf.text(RIGHT, y + 12, documentMoney(data.payment.amountMinor, cur), { size: 18, bold: true, color: FOREST, align: "right" });
  y += 60;
  y = rows(pdf, y, [
    ["Date received", formatCalendarDate(data.payment.receivedOn)],
    ["Paid by", PAYMENT_METHOD_LABELS[data.payment.method] ?? data.payment.method],
    ...(data.payment.reference ? [["Payment reference", data.payment.reference.slice(0, 80)] as [string, string]] : []),
    ["For", `Agency commission on ${data.property.reference}  ${data.property.title}`.slice(0, 80)],
    ["Invoice", `${data.deal.invoiceNumber} (deal ${data.deal.reference})`],
    ["Commission", documentMoney(data.deal.commissionMinor, cur)],
    ["Paid to date", documentMoney(data.paidToDateMinor, cur)],
    ["Balance after this payment", documentMoney(data.balanceAfterMinor, cur), true],
  ]);
  footer(pdf, [`Keep this receipt. ${SAFETY}`, "This receipt confirms money received for the agency's commission only."]);
  return pdf.toBytes();
}

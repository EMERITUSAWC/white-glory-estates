export const PAYMENT_METHODS = ["cash", "bank_transfer", "mobile_money", "cheque", "card"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  bank_transfer: "Bank transfer",
  mobile_money: "Mobile money",
  cheque: "Cheque",
  card: "Card",
};

export const COMMISSION_BASES = ["percent", "fixed"] as const;
export type CommissionBasis = (typeof COMMISSION_BASES)[number];

export const EXPENSE_CATEGORIES = ["marketing", "photography", "transport", "office", "staff_costs", "software", "legal", "utilities", "other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const EXPENSE_LABELS: Record<ExpenseCategory, string> = {
  marketing: "Marketing and adverts",
  photography: "Photography and video",
  transport: "Transport and fuel",
  office: "Office and supplies",
  staff_costs: "Staff costs",
  software: "Software and subscriptions",
  legal: "Legal and registration fees",
  utilities: "Rent, power, water and internet",
  other: "Other",
};

/** Money is stored as whole pesewas (or cents) so no rounding drift can creep into totals. */
export const MAX_MINOR = 100_000_000_000_00; // 100 billion major units, far above any real deal

export function formatMoney(minor: number, currency: string): string {
  const major = minor / 100;
  const text = major.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${currency === "USD" ? "US$" : "GH₵"}${text}`;
}

/** Turns "1,250.50" or "GH₵1250" into whole minor units. Returns null for anything that is not a plain positive amount. */
export function parseMoney(raw: string): number | null {
  const t = raw.replace(/GH₵|US\$|GHS|USD|\s|,/gi, "");
  if (!/^\d{1,13}(\.\d{1,2})?$/.test(t)) return null;
  const [w, f = ""] = t.split(".");
  const minor = Number(w) * 100 + Number(f.padEnd(2, "0"));
  return minor > 0 && minor <= MAX_MINOR ? minor : null;
}

/** "5" or "2.5" per cent into basis points (1 bp = 0.01%). */
export function parsePercentToBp(raw: string): number | null {
  const t = raw.replace(/%|\s/g, "");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  const bp = Math.round(Number(t) * 100);
  return bp >= 1 && bp <= 10000 ? bp : null;
}

export const bpText = (bp: number) => `${(bp / 100).toFixed(bp % 100 === 0 ? 0 : 2)}%`;

/** Month in Accra time (UTC) as YYYY-MM. */
export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

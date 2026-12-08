import type { PermissionCode } from "@/lib/rbac/permissions";

export const PROPERTY_STATUSES = [
  "draft", "pending_approval", "available", "reserved", "under_negotiation",
  "sold", "rented", "leased", "withdrawn", "expired", "archived",
] as const;
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];

export const LISTING_TYPES = ["sale", "rent", "lease"] as const;
export type ListingType = (typeof LISTING_TYPES)[number];

export const STATUS_LABELS: Record<PropertyStatus, string> = {
  draft: "Draft",
  pending_approval: "Pending approval",
  available: "Available",
  reserved: "Reserved",
  under_negotiation: "Under negotiation",
  sold: "Sold",
  rented: "Rented",
  leased: "Leased",
  withdrawn: "Withdrawn",
  expired: "Expired",
  archived: "Archived",
};

const LIVE: PropertyStatus[] = ["available", "reserved", "under_negotiation"];
const CLOSED_DEAL: PropertyStatus[] = ["sold", "rented", "leased"];
/** Statuses that take a property out of the active listings and into an archive. */
const REMOVED: PropertyStatus[] = [...CLOSED_DEAL, "withdrawn", "expired", "archived"];

const NEXT: Record<PropertyStatus, PropertyStatus[]> = {
  draft: ["pending_approval", "available", "archived"],
  pending_approval: ["draft", "available", "archived"],
  available: ["reserved", "under_negotiation", "sold", "rented", "leased", "withdrawn", "expired", "draft"],
  reserved: ["available", "under_negotiation", "sold", "rented", "leased", "withdrawn"],
  under_negotiation: ["available", "reserved", "sold", "rented", "leased", "withdrawn"],
  sold: ["available", "draft"],
  rented: ["available", "draft"],
  leased: ["available", "draft"],
  withdrawn: ["available", "draft", "archived"],
  expired: ["available", "draft", "archived"],
  archived: ["draft", "available"],
};

export function terminalStatusFor(type: ListingType): "sold" | "rented" | "leased" {
  return type === "sale" ? "sold" : type === "rent" ? "rented" : "leased";
}

export function isClosedDeal(s: PropertyStatus): boolean {
  return CLOSED_DEAL.includes(s);
}

export function canTransition(from: PropertyStatus, to: PropertyStatus, type: ListingType): boolean {
  if (!NEXT[from].includes(to)) return false;
  if (isClosedDeal(to)) return to === terminalStatusFor(type);
  return true;
}

export function isRemovedFromActiveListings(s: PropertyStatus): boolean {
  return REMOVED.includes(s);
}

export function isLive(s: PropertyStatus): boolean {
  return LIVE.includes(s);
}

/** Sold, rented and leased pages stay online with a label so the SEO record is kept. Other non-live statuses are private. */
export function isPubliclyVisible(s: PropertyStatus): boolean {
  return LIVE.includes(s) || CLOSED_DEAL.includes(s);
}

export type ArchiveSection = "sold" | "rented" | "leased" | "withdrawn";
export function archiveSection(s: PropertyStatus): ArchiveSection | null {
  return s === "sold" || s === "rented" || s === "leased" || s === "withdrawn" ? s : null;
}

export function requiredPermission(from: PropertyStatus, to: PropertyStatus): PermissionCode {
  if (REMOVED.includes(from) && !REMOVED.includes(to)) return "property.restore";
  if (REMOVED.includes(to)) return "property.archive";
  if (to === "available" || (from === "available" && to === "draft")) return "property.publish";
  return "property.edit";
}

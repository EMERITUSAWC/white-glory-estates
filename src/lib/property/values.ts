import type { properties } from "@/db/schema";

/** Turns a property row into the plain strings a form needs. Price is shown in whole cedis or dollars, not pesewas or cents. */
export function propertyToValues(p: typeof properties.$inferSelect): Record<string, string> {
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const land = p.landDetails ?? {};
  return {
    version: p.updatedAt.toISOString(),
    title: p.title,
    description: p.description,
    category: p.category,
    propertyType: p.propertyType,
    listingType: p.listingType,
    price: p.priceMinor ? String(p.priceMinor / 100) : "",
    currency: p.currency,
    rentPeriod: s(p.rentPeriod),
    region: p.region,
    city: p.city,
    neighbourhood: p.neighbourhood,
    addressLine: p.addressLine,
    latitude: s(p.latitude),
    longitude: s(p.longitude),
    bedrooms: s(p.bedrooms),
    bathrooms: s(p.bathrooms),
    parkingSpaces: s(p.parkingSpaces),
    buildingSizeSqm: s(p.buildingSizeSqm),
    landSizeSqm: s(p.landSizeSqm),
    furnishing: s(p.furnishing),
    features: (p.features ?? []).join(", "),
    plotDimensions: land.plotDimensions ?? "",
    landUse: land.landUse ?? "",
    roadAccess: land.roadAccess ?? "",
    utilities: land.utilities ?? "",
    titleType: land.titleType ?? "",
    agentUserId: s(p.agentUserId),
  };
}

export const CATEGORIES = ["residential", "land", "commercial"] as const;
export type Category = (typeof CATEGORIES)[number];

export const PROPERTY_TYPES: Record<Category, { value: string; label: string }[]> = {
  residential: [
    ["house", "House"], ["apartment", "Apartment"], ["flat", "Flat"], ["studio", "Studio"],
    ["self_contained", "Self-contained unit"], ["townhouse", "Townhouse"], ["duplex", "Duplex"],
    ["penthouse", "Penthouse"], ["villa", "Villa"], ["luxury_residence", "Luxury residence"],
    ["short_stay", "Short-stay accommodation"],
  ].map(([value, label]) => ({ value, label })),
  land: [
    ["residential_plot", "Residential plot"], ["commercial_land", "Commercial land"],
    ["agricultural_land", "Agricultural land"], ["industrial_land", "Industrial land"],
    ["development_land", "Development land"], ["investment_land", "Investment land"],
  ].map(([value, label]) => ({ value, label })),
  commercial: [
    ["office", "Office"], ["shop", "Shop"], ["retail_space", "Retail space"], ["warehouse", "Warehouse"],
    ["industrial_building", "Industrial building"], ["commercial_building", "Commercial building"],
    ["event_space", "Event space"], ["mixed_use", "Mixed-use development"],
  ].map(([value, label]) => ({ value, label })),
};

export const ALL_PROPERTY_TYPES = Object.values(PROPERTY_TYPES).flat().map((t) => t.value);

export const REGIONS = [
  "Greater Accra", "Ashanti", "Western", "Western North", "Central", "Eastern", "Volta", "Oti",
  "Northern", "Savannah", "North East", "Upper East", "Upper West", "Bono", "Bono East", "Ahafo",
] as const;

export const FURNISHING = ["unfurnished", "semi_furnished", "furnished"] as const;
export const CURRENCIES = ["GHS", "USD"] as const;
export const RENT_PERIODS = ["month", "quarter", "year"] as const;

export function formatPrice(minor: number, currency: string): string {
  const major = minor / 100;
  const symbol = currency === "USD" ? "US$" : "GH₵";
  return `${symbol}${major.toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

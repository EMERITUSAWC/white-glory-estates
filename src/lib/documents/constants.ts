export const DOCUMENT_TYPES = [
  "title_deed",
  "indenture",
  "land_title_certificate",
  "site_plan",
  "survey_plan",
  "search_report",
  "owner_id",
  "authority_letter",
  "tax_clearance",
  "building_permit",
  "utility_bill",
  "other",
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_LABELS: Record<DocumentType, string> = {
  title_deed: "Title deed",
  indenture: "Indenture or lease",
  land_title_certificate: "Land title certificate",
  site_plan: "Site plan",
  survey_plan: "Survey plan",
  search_report: "Lands Commission search report",
  owner_id: "Owner identification",
  authority_letter: "Letter or power of attorney",
  tax_clearance: "Tax clearance or rates receipt",
  building_permit: "Building permit",
  utility_bill: "Utility bill",
  other: "Other",
};

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;

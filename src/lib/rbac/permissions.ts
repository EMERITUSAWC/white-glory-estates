/**
 * Permission catalogue. Codes are "module.action". Roles are granted sets of these.
 * New modules add their codes here and in ROLE_GRANTS below.
 */
export const PERMISSIONS = {
  "property.view": "See property records, including internal fields",
  "property.create": "Create property records",
  "property.edit": "Edit property records and change prices",
  "property.publish": "Publish or unpublish a property",
  "property.archive": "Change status to sold, rented, leased or withdrawn",
  "property.restore": "Restore an archived property",
  "media.manage": "Upload and manage public property media",
  "document.view": "Open private property documents such as title deeds and owner IDs",
  "document.upload": "Upload private property documents and mark them removed",
  "submission.view": "See owner submissions",
  "submission.review": "Review and contact owners about submissions",
  "submission.approve": "Approve or reject a submission for publication",
  "verification.view": "See verification records and documents",
  "verification.review": "Record document reviews and inspection results",
  "verification.approve": "Make the verification decision",
  "enquiry.view": "See enquiries and leads",
  "enquiry.manage": "Update, note and follow up enquiries",
  "enquiry.assign": "Assign leads to agents and departments",
  "appointment.manage": "Schedule and update inspections",
  "finance.view": "See financial records",
  "finance.manage": "Record transactions, commissions and expenses",
  "report.export": "Export reports",
  "content.manage": "Edit website pages and put the About and Contact pages live",
  "legal.publish": "Put the privacy policy and terms of use live, or take them down",
  "employee.view": "See employee profiles",
  "employee.manage": "Create, suspend and deactivate employees",
  "role.manage": "Change roles and permissions",
  "settings.manage": "Change system settings",
  "audit.view": "Read the audit log",
} as const;

export type PermissionCode = keyof typeof PERMISSIONS;
export const ALL_PERMISSION_CODES = Object.keys(PERMISSIONS) as PermissionCode[];

export const DEPARTMENTS = [
  { code: "super_admin", name: "Super Administrator", description: "Complete platform control" },
  { code: "general_management", name: "General Management", description: "Business operations, staff oversight and performance" },
  { code: "acquisition", name: "Property Acquisition", description: "Owner onboarding, sourcing and new submissions" },
  { code: "sales_lettings", name: "Sales and Lettings", description: "Sales, rentals, leasing, negotiations and conversions" },
  { code: "verification", name: "Property Verification", description: "Document review, inspections and verification records" },
  { code: "marketing", name: "Marketing", description: "Photography, video, content, social media and campaigns" },
  { code: "customer_relations", name: "Customer Relations", description: "Enquiries, follow-ups and customer satisfaction" },
  { code: "finance", name: "Finance", description: "Revenue, commissions, expenses and financial reports" },
  { code: "property_management", name: "Property Management", description: "Landlord relationships, tenants and lease records" },
] as const;

export type DepartmentCode = (typeof DEPARTMENTS)[number]["code"];

/** One system role per department. Super Administrator receives every permission. */
export const ROLE_GRANTS: Record<DepartmentCode, PermissionCode[]> = {
  super_admin: ALL_PERMISSION_CODES,
  general_management: [
    "property.view", "property.edit", "property.publish", "property.archive", "property.restore", "document.view",
    "submission.view", "submission.approve", "verification.view", "enquiry.view", "enquiry.assign",
    "appointment.manage", "finance.view", "report.export", "employee.view", "audit.view", "content.manage", "legal.publish",
  ],
  acquisition: [
    "property.view", "property.create", "property.edit", "document.view", "document.upload",
    "submission.view", "submission.review", "enquiry.view",
  ],
  sales_lettings: [
    "property.view", "property.edit", "property.archive", "enquiry.view", "enquiry.manage", "appointment.manage",
  ],
  verification: [
    "property.view", "document.view", "document.upload", "submission.view", "verification.view",
    "verification.review", "verification.approve", "appointment.manage",
  ],
  marketing: [
    "property.view", "property.edit", "property.publish", "media.manage", "content.manage",
  ],
  customer_relations: [
    "property.view", "enquiry.view", "enquiry.manage", "enquiry.assign", "appointment.manage",
  ],
  finance: [
    "property.view", "finance.view", "finance.manage", "report.export",
  ],
  property_management: [
    "property.view", "property.edit", "enquiry.view", "enquiry.manage",
  ],
};

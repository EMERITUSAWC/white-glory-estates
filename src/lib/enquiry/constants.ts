export const ENQUIRY_STATUSES = ["new", "contacted", "viewing_booked", "negotiating", "won", "lost", "spam"] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

export const ENQUIRY_STATUS_LABELS: Record<EnquiryStatus, string> = {
  new: "New",
  contacted: "Contacted",
  viewing_booked: "Viewing booked",
  negotiating: "Negotiating",
  won: "Won",
  lost: "Lost",
  spam: "Spam",
};

/** Where an enquiry can go from each status. Won is final. */
export const ENQUIRY_FLOW: Record<EnquiryStatus, EnquiryStatus[]> = {
  new: ["contacted", "viewing_booked", "lost", "spam"],
  contacted: ["viewing_booked", "negotiating", "lost", "spam"],
  viewing_booked: ["contacted", "negotiating", "lost"],
  negotiating: ["viewing_booked", "won", "lost"],
  won: [],
  lost: ["contacted"],
  spam: ["new"],
};

export const OPEN_ENQUIRY_STATUSES: EnquiryStatus[] = ["new", "contacted", "viewing_booked", "negotiating"];

export const CONTACT_METHODS = ["phone", "whatsapp", "email"] as const;
export type ContactMethod = (typeof CONTACT_METHODS)[number];
export const CONTACT_LABELS: Record<ContactMethod, string> = { phone: "Phone call", whatsapp: "WhatsApp", email: "Email" };

export const ENQUIRY_SOURCES = ["website", "phone", "walk_in", "whatsapp", "other"] as const;
export type EnquirySource = (typeof ENQUIRY_SOURCES)[number];
export const SOURCE_LABELS: Record<EnquirySource, string> = {
  website: "Website form",
  phone: "Phone call",
  walk_in: "Walked in",
  whatsapp: "WhatsApp",
  other: "Other",
};
/** Sources a staff member can record by hand. The website form is the only automatic one. */
export const STAFF_SOURCES = ["phone", "walk_in", "whatsapp", "other"] as const;

export const APPOINTMENT_STATUSES = ["scheduled", "completed", "cancelled", "no_show"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
export const APPOINTMENT_LABELS: Record<AppointmentStatus, string> = {
  scheduled: "Scheduled",
  completed: "Done",
  cancelled: "Cancelled",
  no_show: "Did not come",
};

export const ENQUIRY_CONSENT_VERSION = "2026-12-v1";
export const ENQUIRY_CONSENT_TEXT =
  "I agree that White Glory Estates and Properties may keep the details I have given here and use them to reply to this enquiry and arrange a viewing. They are shared only with the staff who need them.";

/** A new enquiry that nobody has answered for this long is flagged on the staff screens. */
export const WAITING_HOURS = 24;

/** True when a moment is more than the given number of hours ago. Kept here so screens do not read the clock themselves. */
export function olderThanHours(d: Date, hours: number): boolean {
  return Date.now() - d.getTime() > hours * 3600_000;
}
export function hasStarted(d: Date): boolean {
  return d.getTime() <= Date.now();
}

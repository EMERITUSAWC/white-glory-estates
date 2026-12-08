export const ACCOUNT_CONSENT_VERSION = "2026-12-v1";
export const ACCOUNT_CONSENT_TEXT =
  "I agree that White Glory Estates and Properties may keep my name, email, phone number, the properties I save and the enquiries I send, to run my account and reply to me. I can ask for a copy, or close the account, at any time.";

export const MAX_SAVED = 100;

/** What a customer is told about an enquiry. Staff steps are folded into plain words, and spam is never shown as such. */
export function customerEnquiryLabel(status: string): string {
  switch (status) {
    case "new": return "Received";
    case "contacted": return "We are in touch";
    case "viewing_booked": return "Viewing booked";
    case "negotiating": return "In discussion";
    case "won": return "Completed";
    default: return "Closed";
  }
}

export const DELETED_EMAIL_DOMAIN = "deleted.invalid";

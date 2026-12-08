export const RELATIONSHIPS = ["owner", "family_member", "caretaker_or_agent", "developer", "other"] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];
export const RELATIONSHIP_LABELS: Record<Relationship, string> = {
  owner: "I am the owner",
  family_member: "I am a family member of the owner",
  caretaker_or_agent: "I look after it or act for the owner",
  developer: "I am the developer or seller of the project",
  other: "Something else",
};

export const SUBMISSION_STATUSES = ["new", "contacted", "in_review", "accepted", "declined"] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

/** What staff see. */
export const SUBMISSION_STATUS_LABELS: Record<SubmissionStatus, string> = {
  new: "New",
  contacted: "Owner contacted",
  in_review: "In review",
  accepted: "Accepted",
  declined: "Declined",
};

/** What the owner sees on the tracking page. Plain words, and nothing about internal notes. */
export const OWNER_STATUS_TEXT: Record<SubmissionStatus, { title: string; body: string }> = {
  new: { title: "Received", body: "We have your details. A member of our team will contact you." },
  contacted: { title: "We have been in touch", body: "Our team has tried to reach you. Please keep your phone on. If we missed you, call or message us." },
  in_review: { title: "Being reviewed", body: "Our team is looking at your property and the documents we need. We will tell you what happens next." },
  accepted: { title: "Accepted", body: "We have taken your property on and are preparing it. Our team will confirm photos, price and listing details with you before anything is published." },
  declined: { title: "Not taken on", body: "We are not able to list this property. Our team will tell you why when they contact you." },
};

export const CONSENT_VERSION = "2026-12-v1";
export const CONSENT_TEXT =
  "I agree that White Glory Estates and Properties may keep the details I have given here, use them to assess my property and contact me, and share them inside the company with the staff who need them. I understand that nothing is published without my agreement.";

/** Statuses a submission can move to, from each current status. */
export const SUBMISSION_FLOW: Record<SubmissionStatus, SubmissionStatus[]> = {
  new: ["contacted", "in_review", "declined"],
  contacted: ["in_review", "declined"],
  in_review: ["contacted", "accepted", "declined"],
  accepted: [],
  declined: ["in_review"],
};

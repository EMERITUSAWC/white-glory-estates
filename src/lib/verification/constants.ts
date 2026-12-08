/**
 * Four separate facts, plus a decision. A document being uploaded proves none of them.
 * Nothing here ever says a property is "legally verified".
 */
export const VERIFICATION_STEPS = ["documents_received", "documents_reviewed", "inspected", "independent_check", "decision"] as const;
export type VerificationStep = (typeof VERIFICATION_STEPS)[number];

export const VERIFICATION_RESULTS = ["completed", "issue_found", "reset", "approved", "rejected", "more_work"] as const;
export type VerificationResult = (typeof VERIFICATION_RESULTS)[number];

export const CHECKER_TYPES = ["lawyer", "surveyor", "lands_commission", "other_registry"] as const;
export type CheckerType = (typeof CHECKER_TYPES)[number];
export const CHECKER_LABELS: Record<CheckerType, string> = {
  lawyer: "A licensed lawyer",
  surveyor: "A licensed surveyor",
  lands_commission: "The Lands Commission",
  other_registry: "Another official registry",
};

export const STEP_LABELS: Record<VerificationStep, string> = {
  documents_received: "Documents received",
  documents_reviewed: "Documents reviewed by our team",
  inspected: "Inspected by our team",
  independent_check: "Independent legal or title check",
  decision: "Verification decision",
};

export const STEP_HELP: Record<VerificationStep, string> = {
  documents_received: "Record that the documents have reached us and are in the private vault. This says nothing about whether they are genuine.",
  documents_reviewed: "Record that a member of our team has read the documents and what was looked at. This is not a legal opinion.",
  inspected: "Record that someone from our team visited the property, when, and what they found.",
  independent_check: "Record this only when a licensed lawyer, a licensed surveyor or an official registry such as the Lands Commission has actually checked the title or land. We do not do this check ourselves.",
  decision: "A senior reviewer approves, rejects or asks for more work, based on the records above.",
};

/** Which results each step may carry. The database enforces the same table. */
export const ALLOWED_RESULTS: Record<VerificationStep, VerificationResult[]> = {
  documents_received: ["completed", "issue_found", "reset"],
  documents_reviewed: ["completed", "issue_found", "reset"],
  inspected: ["completed", "issue_found", "reset"],
  independent_check: ["completed", "issue_found", "reset"],
  decision: ["approved", "rejected", "more_work"],
};

export const FACT_STEPS = ["documents_received", "documents_reviewed", "inspected", "independent_check"] as const;
export type FactStep = (typeof FACT_STEPS)[number];

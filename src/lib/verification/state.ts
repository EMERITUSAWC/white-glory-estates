import { desc, eq, inArray } from "drizzle-orm";
import { verificationRecords } from "@/db/schema";
import type { Db } from "@/db/client";
import { FACT_STEPS, type CheckerType, type FactStep, type VerificationResult, type VerificationStep } from "./constants";

export type VerificationRecord = typeof verificationRecords.$inferSelect;

export type VerificationState = {
  /** The newest record of each of the four facts, or undefined when nothing was ever recorded. */
  facts: Record<FactStep, VerificationRecord | undefined>;
  /** The newest decision, whether or not it still stands. */
  decision: VerificationRecord | undefined;
  /** True only when the newest decision is "approved" and no fact has been recorded since. */
  approvalStands: boolean;
};

const done = (r: VerificationRecord | undefined) => r?.result === "completed";

/** Works out where verification stands from the full list of records, newest first. Pure, so it is easy to test. */
export function stateFromRecords(recordsNewestFirst: VerificationRecord[]): VerificationState {
  const facts = {} as Record<FactStep, VerificationRecord | undefined>;
  for (const step of FACT_STEPS) facts[step] = recordsNewestFirst.find((r) => r.step === step);
  const decision = recordsNewestFirst.find((r) => r.step === "decision");
  const newestFact = Math.max(0, ...FACT_STEPS.map((s) => facts[s]?.performedAt.getTime() ?? 0));
  const approvalStands = decision?.result === "approved" && decision.performedAt.getTime() > newestFact;
  return { facts, decision, approvalStands };
}

export const isDone = done;

export async function loadRecords(db: Db, propertyId: string): Promise<VerificationRecord[]> {
  return db.select().from(verificationRecords).where(eq(verificationRecords.propertyId, propertyId)).orderBy(desc(verificationRecords.performedAt), desc(verificationRecords.id));
}

export async function loadState(db: Db, propertyId: string): Promise<VerificationState> {
  return stateFromRecords(await loadRecords(db, propertyId));
}

/** What the public may see: only things that actually happened, never names, notes or references. */
export type PublicVerification = {
  /** The team has done every check its rules call for, and a senior reviewer approved. */
  checkedByTeam: boolean;
  items: { step: FactStep; label: string; detail: string }[];
};

const dateText = (d: Date | string) =>
  (typeof d === "string" ? new Date(`${d}T12:00:00Z`) : d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Accra" });

const CHECKER_PUBLIC: Record<CheckerType, string> = {
  lawyer: "a licensed lawyer",
  surveyor: "a licensed surveyor",
  lands_commission: "the Lands Commission",
  other_registry: "an official registry",
};

export function publicFromState(s: VerificationState): PublicVerification {
  const items: PublicVerification["items"] = [];
  const r = s.facts;
  if (done(r.documents_received)) items.push({ step: "documents_received", label: "Documents received", detail: `We received documents for this property on ${dateText(r.documents_received!.performedAt)}.` });
  if (done(r.documents_reviewed)) items.push({ step: "documents_reviewed", label: "Documents reviewed by our team", detail: `A member of our team read the documents on ${dateText(r.documents_reviewed!.performedAt)}. This is not a legal opinion.` });
  if (done(r.inspected)) items.push({ step: "inspected", label: "Inspected by our team", detail: `Someone from our team visited the property on ${dateText(r.inspected!.eventDate ?? r.inspected!.performedAt)}.` });
  if (done(r.independent_check)) {
    const c = r.independent_check!;
    items.push({ step: "independent_check", label: "Independent legal or title check", detail: `${CHECKER_PUBLIC[c.checkerType as CheckerType] ?? "An outside professional"} reported on ${dateText(c.eventDate ?? c.performedAt)}.`.replace(/^./, (x) => x.toUpperCase()) });
  }
  return { checkedByTeam: s.approvalStands, items };
}

/** Public summaries for many properties at once (listing pages). */
export async function publicVerificationFor(db: Db, propertyIds: string[]): Promise<Map<string, PublicVerification>> {
  const out = new Map<string, PublicVerification>();
  if (!propertyIds.length) return out;
  const rows = await db.select().from(verificationRecords).where(inArray(verificationRecords.propertyId, propertyIds)).orderBy(desc(verificationRecords.performedAt), desc(verificationRecords.id));
  const by = new Map<string, VerificationRecord[]>();
  for (const r of rows) (by.get(r.propertyId) ?? by.set(r.propertyId, []).get(r.propertyId)!).push(r);
  for (const id of propertyIds) out.set(id, publicFromState(stateFromRecords(by.get(id) ?? [])));
  return out;
}

export type { VerificationResult, VerificationStep };

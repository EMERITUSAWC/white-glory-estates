import { and, eq, isNull, sql } from "drizzle-orm";
import { properties, propertyDocuments, verificationRecords } from "@/db/schema";
import type { Db } from "@/db/client";
import { writeAudit } from "@/lib/audit";
import { can, requirePermission, type Actor } from "@/lib/rbac/access";
import { CHECKER_TYPES, FACT_STEPS, STEP_LABELS, type CheckerType, type FactStep } from "./constants";
import { isDone, loadRecords, stateFromRecords, type VerificationRecord } from "./state";

export class VerificationError extends Error {}

export type FactInput = {
  step: FactStep;
  result: "completed" | "issue_found" | "reset";
  note?: string;
  /** Inspection date, or the date the independent check was done (YYYY-MM-DD). */
  eventDate?: string;
  checkerType?: CheckerType;
  checkerName?: string;
  checkerRef?: string;
};

const today = () => new Date().toISOString().slice(0, 10);
const CLOSED = ["sold", "rented", "leased"];

async function openProperty(db: Db, propertyId: string) {
  const [p] = await db.select({ id: properties.id, category: properties.category, status: properties.status }).from(properties).where(eq(properties.id, propertyId));
  if (!p) throw new VerificationError("Property not found.");
  if (CLOSED.includes(p.status)) throw new VerificationError("This deal is closed. Its verification record can no longer change.");
  return p;
}

/** Records one thing our team has done (or found, or taken back). Nothing is ever edited: a correction is a new record. */
export async function recordFact(db: Db, actor: Actor, propertyId: string, input: FactInput) {
  await requirePermission(db, actor, "verification.review", "verification");
  if (!(FACT_STEPS as readonly string[]).includes(input.step)) throw new VerificationError("Unknown verification step.");
  if (!["completed", "issue_found", "reset"].includes(input.result)) throw new VerificationError("Unknown result.");
  await openProperty(db, propertyId);
  const note = (input.note ?? "").trim().slice(0, 2000);
  const needsNote = !(input.step === "documents_received" && input.result === "completed");
  if (needsNote && note.length < 10) throw new VerificationError(input.result === "completed" ? "Write what was done and what was found, in at least a sentence." : "Write what the problem is, or why you are taking this back.");

  const state = stateFromRecords(await loadRecords(db, propertyId));
  const label = STEP_LABELS[input.step];

  if (input.result === "reset" && !isDone(state.facts[input.step])) throw new VerificationError(`${label} is not recorded as done, so there is nothing to take back.`);

  let eventDate: string | null = null;
  let checkerType: CheckerType | null = null;
  let checkerName: string | null = null;
  let checkerRef: string | null = null;

  if (input.result === "completed") {
    if (input.step === "documents_received") {
      const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(propertyDocuments).where(and(eq(propertyDocuments.propertyId, propertyId), isNull(propertyDocuments.removedAt)));
      if (n < 1) throw new VerificationError("Upload the documents to the private vault first. There is nothing on file for this property.");
    }
    if (input.step === "documents_reviewed" && !isDone(state.facts.documents_received)) throw new VerificationError("Record that the documents were received before recording that they were reviewed.");
    if (input.step === "inspected" || input.step === "independent_check") {
      if (!input.eventDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.eventDate) || Number.isNaN(Date.parse(input.eventDate))) {
        throw new VerificationError(input.step === "inspected" ? "Enter the date of the inspection." : "Enter the date of the independent check.");
      }
      if (input.eventDate > today()) throw new VerificationError("That date is in the future.");
      eventDate = input.eventDate;
    }
    if (input.step === "independent_check") {
      if (!input.checkerType || !CHECKER_TYPES.includes(input.checkerType)) throw new VerificationError("Say who did the check: a lawyer, a surveyor or an official registry. If nobody did, do not record it.");
      checkerName = (input.checkerName ?? "").trim().slice(0, 150);
      if (checkerName.length < 2) throw new VerificationError("Enter the name of the lawyer, surveyor or registry office.");
      checkerType = input.checkerType;
      checkerRef = (input.checkerRef ?? "").trim().slice(0, 100) || null;
    }
  }

  const [row] = await db
    .insert(verificationRecords)
    .values({ propertyId, step: input.step, result: input.result, note, eventDate, checkerType, checkerName, checkerRef, performedBy: actor.userId })
    .returning();
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: `verification.${input.step}.${input.result}`,
    entityType: "property",
    entityId: propertyId,
    after: { recordId: row.id, step: input.step, result: input.result, eventDate },
  });
  return row;
}

export type DecisionInput = { result: "approved" | "rejected" | "more_work"; note: string };

/** What must be true before a property can be approved. Returns plain-language gaps. */
export function approvalGaps(state: ReturnType<typeof stateFromRecords>, category: string): string[] {
  const gaps: string[] = [];
  if (!isDone(state.facts.documents_received)) gaps.push("documents received");
  if (!isDone(state.facts.documents_reviewed)) gaps.push("documents reviewed");
  if (!isDone(state.facts.inspected)) gaps.push("an inspection");
  if (category === "land" && !isDone(state.facts.independent_check)) gaps.push("an independent legal or title check (required for land)");
  return gaps;
}

export async function recordDecision(db: Db, actor: Actor, propertyId: string, input: DecisionInput) {
  await requirePermission(db, actor, "verification.approve", "verification");
  if (!["approved", "rejected", "more_work"].includes(input.result)) throw new VerificationError("Choose approve, reject or ask for more work.");
  const p = await openProperty(db, propertyId);
  const note = (input.note ?? "").trim().slice(0, 2000);
  if (note.length < 10) throw new VerificationError("Write the reason for your decision in at least a sentence.");

  const state = stateFromRecords(await loadRecords(db, propertyId));
  let selfApproved = false;
  if (input.result === "approved") {
    const gaps = approvalGaps(state, p.category);
    if (gaps.length) throw new VerificationError(`Cannot approve yet. Still needed: ${gaps.join(", ")}.`);
    const workedOnIt = [state.facts.documents_reviewed, state.facts.inspected, state.facts.independent_check].some((r: VerificationRecord | undefined) => r?.result === "completed" && r.performedBy === actor.userId);
    if (workedOnIt) {
      // A second pair of eyes is the point of the decision. Only a Super Administrator may sign off their own work, and it is marked on the record.
      if (!(await can(db, actor.userId, "role.manage"))) throw new VerificationError("A different senior reviewer must approve this. You recorded part of the checks yourself.");
      selfApproved = true;
    }
  }
  const [row] = await db.insert(verificationRecords).values({ propertyId, step: "decision", result: input.result, note, selfApproved, performedBy: actor.userId }).returning();
  await writeAudit(db, { actorUserId: actor.userId, action: `verification.decision.${input.result}`, entityType: "property", entityId: propertyId, after: { recordId: row.id, selfApproved } });
  return row;
}

/** Everything recorded for a property, newest first, plus where it stands. For staff with verification.view. */
export async function getVerification(db: Db, actor: Actor, propertyId: string) {
  await requirePermission(db, actor, "verification.view", "verification");
  const records = await loadRecords(db, propertyId);
  return { records, state: stateFromRecords(records) };
}

/** True when a senior reviewer has rejected this property and nothing has changed that decision since. */
export async function isRejected(db: Db, propertyId: string): Promise<boolean> {
  const records = await loadRecords(db, propertyId);
  return stateFromRecords(records).decision?.result === "rejected";
}

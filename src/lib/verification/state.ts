import { desc, eq, inArray } from "drizzle-orm";
import { verificationRecords } from "@/db/schema";
import type { Db } from "@/db/client";
import { FACT_STEPS, type CheckerType, type FactStep, type VerificationResult, type VerificationStep } from "./constants";
import { formatCalendarDate, formatDate } from "@/lib/locale";
import { t, type MessageKey } from "@/lib/i18n";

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

const dateText = (d: Date | string) => (typeof d === "string" ? formatCalendarDate(d) : formatDate(d, "long"));

const CHECKER_KEY: Record<CheckerType, MessageKey> = {
  lawyer: "checker.lawyer",
  surveyor: "checker.surveyor",
  lands_commission: "checker.lands_commission",
  other_registry: "checker.other_registry",
};

export function publicFromState(s: VerificationState): PublicVerification {
  const items: PublicVerification["items"] = [];
  const r = s.facts;
  if (done(r.documents_received)) items.push({ step: "documents_received", label: t("check.received"), detail: t("check.receivedDetail", { date: dateText(r.documents_received!.performedAt) }) });
  if (done(r.documents_reviewed)) items.push({ step: "documents_reviewed", label: t("check.reviewed"), detail: t("check.reviewedDetail", { date: dateText(r.documents_reviewed!.performedAt) }) });
  if (done(r.inspected)) items.push({ step: "inspected", label: t("check.inspected"), detail: t("check.inspectedDetail", { date: dateText(r.inspected!.eventDate ?? r.inspected!.performedAt) }) });
  if (done(r.independent_check)) {
    const c = r.independent_check!;
    const checker = t(CHECKER_KEY[c.checkerType as CheckerType] ?? "checker.other");
    items.push({ step: "independent_check", label: t("check.independent"), detail: t("check.independentDetail", { checker, date: dateText(c.eventDate ?? c.performedAt) }) });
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

"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { PermissionDenied } from "@/lib/rbac/access";
import { FACT_STEPS, type CheckerType, type FactStep } from "@/lib/verification/constants";
import { VerificationError, recordDecision, recordFact } from "@/lib/verification/service";

export type VerState = { error?: string; ok?: string; step?: string; values?: Record<string, string> } | undefined;

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

async function actor() {
  const userId = await currentUserId();
  if (!userId) redirect("/staff/login");
  return { userId };
}

function fail(e: unknown, step: string, values: Record<string, string>): VerState {
  if (e instanceof PermissionDenied) return { error: "Your role is not allowed to do that.", step, values };
  if (e instanceof VerificationError) return { error: e.message, step, values };
  console.error(e);
  return { error: "Something went wrong. Nothing was saved.", step, values };
}

export async function recordFactAction(propertyId: string, step: FactStep, _: VerState, f: FormData): Promise<VerState> {
  const values = Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
  try {
    if (!FACT_STEPS.includes(step)) return { error: "Unknown step.", step, values };
    const result = text(f, "result");
    if (!["completed", "issue_found", "reset"].includes(result)) return { error: "Choose what you are recording.", step, values };
    await recordFact(db, await actor(), propertyId, {
      step,
      result: result as "completed" | "issue_found" | "reset",
      note: text(f, "note"),
      eventDate: text(f, "eventDate") || undefined,
      checkerType: (text(f, "checkerType") || undefined) as CheckerType | undefined,
      checkerName: text(f, "checkerName") || undefined,
      checkerRef: text(f, "checkerRef") || undefined,
    });
    revalidatePath(`/staff/properties/${propertyId}`);
    return { ok: "Recorded.", step };
  } catch (e) {
    return fail(e, step, values);
  }
}

export async function recordDecisionAction(propertyId: string, _: VerState, f: FormData): Promise<VerState> {
  const values = Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
  try {
    const result = text(f, "result");
    if (!["approved", "rejected", "more_work"].includes(result)) return { error: "Choose approve, reject or ask for more work.", step: "decision", values };
    await recordDecision(db, await actor(), propertyId, { result: result as "approved" | "rejected" | "more_work", note: text(f, "note") });
    revalidatePath(`/staff/properties/${propertyId}`);
    return { ok: "Decision recorded.", step: "decision" };
  } catch (e) {
    return fail(e, "decision", values);
  }
}

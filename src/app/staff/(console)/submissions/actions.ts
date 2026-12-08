"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { PermissionDenied } from "@/lib/rbac/access";
import { PropertyError } from "@/lib/property/service";
import { SUBMISSION_STATUSES, type SubmissionStatus } from "@/lib/submission/constants";
import { SubmissionError, addSubmissionNote, changeSubmissionStatus } from "@/lib/submission/service";

export type SubState = { error?: string; ok?: string; value?: string } | undefined;

async function actor() {
  const userId = await currentUserId();
  if (!userId) redirect("/staff/login");
  return { userId };
}

function fail(e: unknown, value?: string): SubState {
  if (e instanceof PermissionDenied) return { error: "Your role is not allowed to do that.", value };
  if (e instanceof SubmissionError || e instanceof PropertyError) return { error: e.message, value };
  console.error(e);
  return { error: "Something went wrong. Nothing was saved.", value };
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function addNoteAction(id: string, _: SubState, f: FormData): Promise<SubState> {
  const note = text(f, "note");
  try {
    await addSubmissionNote(db, await actor(), id, note);
    revalidatePath(`/staff/submissions/${id}`);
    return { ok: "Note added." };
  } catch (e) {
    return fail(e, note);
  }
}

export async function changeStatusAction(id: string, _: SubState, f: FormData): Promise<SubState> {
  const to = text(f, "to") as SubmissionStatus;
  const value = text(f, "note") || text(f, "reason");
  try {
    if (!SUBMISSION_STATUSES.includes(to)) return { error: "Choose what to do with this submission.", value };
    const r = await changeSubmissionStatus(db, await actor(), id, to, { note: text(f, "note"), reason: text(f, "reason") });
    revalidatePath(`/staff/submissions/${id}`);
    revalidatePath("/staff/submissions");
    return { ok: to === "accepted" ? `Accepted. A draft property${r.propertyReference ? ` (${r.propertyReference})` : ""} was created.` : "Saved." };
  } catch (e) {
    return fail(e, value);
  }
}

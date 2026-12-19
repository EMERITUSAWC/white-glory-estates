"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { PermissionDenied } from "@/lib/rbac/access";
import { ENQUIRY_STATUSES, type EnquiryStatus } from "@/lib/enquiry/constants";
import { EnquiryError, addEnquiryNote, assignEnquiry, changeEnquiryStatus, createStaffEnquiry, scheduleAppointment, updateAppointment } from "@/lib/enquiry/service";
import { localInputToUtc } from "@/lib/locale";

export type EnqState = { error?: string; ok?: string; value?: string; values?: Record<string, string> } | undefined;

async function actor() {
  const userId = await currentUserId();
  if (!userId) redirect("/staff/login");
  return { userId };
}

function fail(e: unknown, value?: string): EnqState {
  if (e instanceof PermissionDenied) return { error: "Your role is not allowed to do that.", value };
  if (e instanceof EnquiryError) return { error: e.message, value };
  console.error(e);
  return { error: "Something went wrong. Nothing was saved.", value };
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const refresh = (id: string) => {
  revalidatePath(`/staff/enquiries/${id}`);
  revalidatePath("/staff/enquiries");
  revalidatePath("/staff/appointments");
  revalidatePath("/staff/dashboard");
};

export async function addNoteAction(id: string, _: EnqState, f: FormData): Promise<EnqState> {
  const note = text(f, "note");
  try {
    await addEnquiryNote(db, await actor(), id, note);
    refresh(id);
    return { ok: "Note added." };
  } catch (e) {
    return fail(e, note);
  }
}

export async function changeStatusAction(id: string, _: EnqState, f: FormData): Promise<EnqState> {
  const to = text(f, "to") as EnquiryStatus;
  const value = text(f, "note") || text(f, "reason");
  try {
    if (!ENQUIRY_STATUSES.includes(to)) return { error: "Choose the next step first.", value };
    await changeEnquiryStatus(db, await actor(), id, to, { note: text(f, "note"), reason: text(f, "reason") });
    refresh(id);
    return { ok: "Saved." };
  } catch (e) {
    return fail(e, value);
  }
}

export async function assignAction(id: string, _: EnqState, f: FormData): Promise<EnqState> {
  try {
    await assignEnquiry(db, await actor(), id, text(f, "userId") || null);
    refresh(id);
    return { ok: "Saved." };
  } catch (e) {
    return fail(e);
  }
}

export async function scheduleAction(id: string, _: EnqState, f: FormData): Promise<EnqState> {
  const values = { when: text(f, "when"), duration: text(f, "duration"), agent: text(f, "agent"), note: text(f, "note") };
  try {
    // The time typed in the form is clock time in the agency's time zone (APP_TIME_ZONE, default Accra).
    const scheduledAt = localInputToUtc(values.when);
    if (!scheduledAt) return { error: "Choose the date and time of the viewing.", values };
    await scheduleAppointment(db, await actor(), id, { scheduledAt, durationMinutes: Number(values.duration) || 45, agentUserId: values.agent, note: values.note });
    refresh(id);
    return { ok: "Viewing booked." };
  } catch (e) {
    return { ...fail(e), values };
  }
}

export async function appointmentAction(appointmentId: string, enquiryId: string, to: "completed" | "cancelled" | "no_show", _: EnqState, f: FormData): Promise<EnqState> {
  try {
    await updateAppointment(db, await actor(), appointmentId, to, { reason: text(f, "reason"), note: text(f, "note") });
    refresh(enquiryId);
    return { ok: "Saved." };
  } catch (e) {
    return fail(e);
  }
}

export async function createEnquiryAction(_: EnqState, f: FormData): Promise<EnqState> {
  const values: Record<string, string> = {};
  for (const [k, v] of f.entries()) if (typeof v === "string") values[k] = v.slice(0, 2100);
  let id: string;
  try {
    const r = await createStaffEnquiry(db, await actor(), {
      name: text(f, "name"),
      phone: text(f, "phone"),
      email: text(f, "email"),
      message: text(f, "message"),
      preferredContact: text(f, "preferredContact") as "phone",
      source: text(f, "source") as "phone",
      propertyReference: text(f, "propertyReference") || undefined,
    });
    id = r.id;
  } catch (e) {
    return { ...fail(e), values };
  }
  revalidatePath("/staff/enquiries");
  redirect(`/staff/enquiries/${id}`);
}

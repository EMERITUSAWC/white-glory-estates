"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { PermissionDenied, setEmployeeStatus } from "@/lib/rbac/access";
import { addTeamMember, changeRole, issueTemporaryPassword, TeamError } from "@/lib/rbac/team";
import { resetTwoFactor } from "@/lib/auth/twofactor";

export type AddState = { error?: string; values?: Record<string, string>; created?: { name: string; email: string; temporaryPassword: string } } | undefined;
export type RowState = { error?: string; ok?: string; temporaryPassword?: string } | undefined;

const ip = async () => (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;

async function actor() {
  const userId = await currentUserId();
  if (!userId) redirect("/staff/login");
  return { userId };
}

function problem(e: unknown): string {
  if (e instanceof PermissionDenied) return "Your role is not allowed to do that.";
  if (e instanceof TeamError) return e.message;
  if (e instanceof Error && /own account|your own/i.test(e.message)) return e.message;
  return "That did not work. Nothing was changed.";
}

const text = (form: FormData, name: string, max: number) => (typeof form.get(name) === "string" ? (form.get(name) as string).slice(0, max) : "");

export async function addPersonAction(_: AddState, form: FormData): Promise<AddState> {
  const a = await actor();
  const values = { fullName: text(form, "fullName", 120), email: text(form, "email", 200), roleCode: text(form, "roleCode", 60), jobTitle: text(form, "jobTitle", 120), phone: text(form, "phone", 40) };
  try {
    const { temporaryPassword } = await addTeamMember(db, a, values);
    revalidatePath("/staff/team");
    return { created: { name: values.fullName.trim(), email: values.email.trim(), temporaryPassword } };
  } catch (e) {
    return { error: problem(e), values };
  }
}

export async function changeRoleAction(userId: string, _: RowState, form: FormData): Promise<RowState> {
  const a = await actor();
  try {
    await changeRole(db, a, userId, text(form, "roleCode", 60));
  } catch (e) {
    return { error: problem(e) };
  }
  revalidatePath("/staff/team");
  return { ok: "Role saved." };
}

export async function statusAction(userId: string, status: "active" | "suspended" | "deactivated", _: RowState, _form: FormData): Promise<RowState> {
  const a = await actor();
  try {
    await setEmployeeStatus(db, a, userId, status);
  } catch (e) {
    return { error: problem(e) };
  }
  revalidatePath("/staff/team");
  return { ok: status === "active" ? "Back on the team." : status === "suspended" ? "Suspended. Their sessions ended." : "Deactivated. Their sessions ended." };
}

export async function temporaryPasswordAction(userId: string, _: RowState, _form: FormData): Promise<RowState> {
  const a = await actor();
  try {
    const { temporaryPassword } = await issueTemporaryPassword(db, a, userId, await ip());
    revalidatePath("/staff/team");
    return { temporaryPassword };
  } catch (e) {
    return { error: problem(e) };
  }
}

export async function resetTwoFactorAction(userId: string, _: RowState, _form: FormData): Promise<RowState> {
  const a = await actor();
  try {
    await resetTwoFactor(db, a, userId, await ip());
  } catch (e) {
    return { error: problem(e) };
  }
  revalidatePath("/staff/team");
  return { ok: "Two-factor sign-in reset. They will set it up again at their next sign-in." };
}

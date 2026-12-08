"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { currentUserId, sessionUserId } from "@/lib/auth/cookies";
import { PermissionDenied } from "@/lib/rbac/access";
import { beginSetup, confirmSetup, regenerateRecoveryCodes, resetTwoFactor } from "@/lib/auth/twofactor";

export type SetupState = { secret?: string; uri?: string; error?: string } | undefined;
export type CodesState = { recoveryCodes?: string[]; error?: string } | undefined;
export type ResetState = { error?: string } | undefined;

const ip = async () => (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;

async function me() {
  const userId = await sessionUserId();
  if (!userId) redirect("/staff/login");
  return userId;
}

export async function startSetupAction(): Promise<SetupState> {
  const userId = await me();
  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
  try {
    return await beginSetup(db, { userId }, u.email);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not start the setup." };
  }
}

export async function confirmSetupAction(_: CodesState, form: FormData): Promise<CodesState> {
  const userId = await me();
  const result = await confirmSetup(db, { userId }, String(form.get("code") ?? "").slice(0, 20), { ip: await ip() });
  if (!result.ok) return { error: result.message };
  // No revalidatePath here: refreshing the page would swap the setup panel away and the new recovery codes with it.
  return { recoveryCodes: result.recoveryCodes };
}

export async function newRecoveryCodesAction(_: CodesState, form: FormData): Promise<CodesState> {
  const userId = await me();
  const result = await regenerateRecoveryCodes(db, { userId }, String(form.get("code") ?? "").slice(0, 20), { ip: await ip() });
  if (!result.ok) return { error: result.message };
  revalidatePath("/staff/security");
  return { recoveryCodes: result.recoveryCodes };
}

export async function resetAction(targetUserId: string, _: ResetState, _form: FormData): Promise<ResetState> {
  const userId = await currentUserId();
  if (!userId) redirect("/staff/login");
  try {
    await resetTwoFactor(db, { userId }, targetUserId, await ip());
  } catch (e) {
    if (e instanceof PermissionDenied) return { error: "Your role is not allowed to do that." };
    return { error: e instanceof Error ? e.message : "Could not reset." };
  }
  redirect("/staff/security?notice=reset");
}

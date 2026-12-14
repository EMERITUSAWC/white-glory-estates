"use server";

import { cookies, headers } from "next/headers";
import { checkHuman } from "@/lib/security/turnstile";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db/client";
import { login } from "@/lib/auth/login";
import { createSession, revokeSession } from "@/lib/auth/session";
import { ACCOUNT_COOKIE, currentCustomerId } from "@/lib/auth/cookies";
import { propertyIdByReference } from "@/lib/property/public";
import { sendEmailConfirmation, confirmEmailToken } from "@/lib/customer/verify";
import { CustomerError, changePassword, closeAccount, registerCustomer, saveProperty, unsaveProperty, updateProfile } from "@/lib/customer/service";

export type AccState = { error?: string; ok?: string; values?: Record<string, string> } | undefined;

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const TOO_QUICK = "Please take a moment to check your details, then send the form again.";

async function meta() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null, userAgent: h.get("user-agent") };
}

/** Only a path on this site is followed after sign-in. Anything else goes to the account page. */
function safeNext(raw: string): string {
  return /^\/(?!\/|\\)[\w\-./?=&%]*$/.test(raw) && !raw.startsWith("/staff") ? raw : "/account";
}

async function setCookie(token: string, expiresAt: Date) {
  (await cookies()).set(ACCOUNT_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: expiresAt });
}

function fail(e: unknown, values?: Record<string, string>): AccState {
  if (e instanceof CustomerError) return { error: e.message, values };
  console.error(e);
  return { error: "Something went wrong. Nothing was saved.", values };
}

export async function signUpAction(_: AccState, f: FormData): Promise<AccState> {
  const values: Record<string, string> = { name: text(f, "name"), email: text(f, "email"), phone: text(f, "phone"), next: text(f, "next"), consent: f.get("consent") === "yes" ? "yes" : "" };
  const started = Number(text(f, "t"));
  if (text(f, "website") !== "" || !Number.isFinite(started) || Date.now() - started < 3000) return { error: TOO_QUICK, values };
  const password = String(f.get("password") ?? "");
  if (password !== String(f.get("password2") ?? "")) return { error: "The two passwords are not the same.", values };
  const m = await meta();
  const human = await checkHuman(f, m.ip, "sign_up");
  if (human) return { error: human, values };
  try {
    const { userId } = await registerCustomer(db, { name: values.name, email: values.email, phone: values.phone, password, consent: f.get("consent") === "yes" ? true : (false as unknown as true) }, { ip: m.ip });
    const s = await createSession(db, userId, m);
    await setCookie(s.token, s.expiresAt);
  } catch (e) {
    return fail(e, values);
  }
  redirect(safeNext(values.next));
}

const signInSchema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(200) });

export async function signInAction(_: AccState, f: FormData): Promise<AccState> {
  const values = { email: text(f, "email").slice(0, 254), next: text(f, "next") };
  const parsed = signInSchema.safeParse({ email: f.get("email"), password: f.get("password") });
  if (!parsed.success) return { error: "Enter your email and password.", values };
  const m = await meta();
  const r = await login(db, { ...parsed.data, ...m, expectKind: "customer" });
  if (!r.ok) return { error: r.message, values };
  await setCookie(r.token, r.expiresAt);
  redirect(safeNext(values.next));
}

export async function signOutAction() {
  const jar = await cookies();
  const token = jar.get(ACCOUNT_COOKIE)?.value;
  if (token) await revokeSession(db, token);
  jar.delete(ACCOUNT_COOKIE);
  redirect("/account/login");
}

async function me(): Promise<string> {
  const id = await currentCustomerId();
  if (!id) redirect("/account/login");
  return id;
}

/** Save or remove a property from a page that knows only the public reference. Signed-out visitors are sent to sign in. */
export async function toggleSaveAction(reference: string, back: string, saving: boolean) {
  const id = await currentCustomerId();
  if (!id) redirect(`/account/login?next=${encodeURIComponent(safeNext(back))}`);
  const propertyId = await propertyIdByReference(db, reference);
  if (propertyId) {
    try {
      if (saving) await saveProperty(db, id, propertyId);
      else await unsaveProperty(db, id, propertyId);
    } catch (e) {
      if (!(e instanceof CustomerError)) throw e;
    }
  }
  revalidatePath("/account");
  revalidatePath(safeNext(back));
}

export async function updateProfileAction(_: AccState, f: FormData): Promise<AccState> {
  try {
    await updateProfile(db, await me(), { name: text(f, "name"), phone: text(f, "phone") });
    revalidatePath("/account/settings");
    return { ok: "Saved." };
  } catch (e) {
    return fail(e, { name: text(f, "name"), phone: text(f, "phone") });
  }
}

export async function changePasswordAction(_: AccState, f: FormData): Promise<AccState> {
  const id = await me();
  const next = String(f.get("next") ?? "");
  if (next !== String(f.get("next2") ?? "")) return { error: "The two new passwords are not the same." };
  try {
    await changePassword(db, id, String(f.get("current") ?? ""), next);
  } catch (e) {
    return fail(e);
  }
  // Every session was ended, this one included. Sign this device straight back in so the person is not thrown out.
  const m = await meta();
  const s = await createSession(db, id, m);
  await setCookie(s.token, s.expiresAt);
  return { ok: "Password changed. Other devices have been signed out." };
}

export async function closeAccountAction(_: AccState, f: FormData): Promise<AccState> {
  const id = await me();
  if (f.get("confirm") !== "yes") return { error: "Tick the box to confirm you want to close the account." };
  try {
    await closeAccount(db, id, String(f.get("password") ?? ""));
  } catch (e) {
    return fail(e);
  }
  (await cookies()).delete(ACCOUNT_COOKIE);
  redirect("/account/login?closed=1");
}

/** Sends the "confirm your email" link again for the signed-in customer. */
export async function resendConfirmationAction(_: AccState): Promise<AccState> {
  const id = await me();
  try {
    const sent = await sendEmailConfirmation(db, id);
    return sent ? { ok: "We have sent a new link. Check your inbox and spam folder." } : { error: "We could not send another link just now. Please try again in an hour." };
  } catch (e) {
    return fail(e);
  }
}

/** Confirms an email from the link. A button press, not just opening the link, so email scanners that open links do not confirm by accident. */
export async function confirmEmailAction(token: string, _: AccState): Promise<AccState> {
  const ok = await confirmEmailToken(db, token);
  return ok ? { ok: "Thank you. Your email address is confirmed." } : { error: "This link has expired or has already been used. Sign in and ask for a new one." };
}

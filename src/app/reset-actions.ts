"use server";

import { headers } from "next/headers";
import { db } from "@/db/client";
import { checkHuman } from "@/lib/security/turnstile";
import { requestPasswordReset, resetPasswordWithToken, ResetError, type AccountKind } from "@/lib/auth/reset";

export type ResetState = { error?: string; ok?: string; done?: boolean; email?: string } | undefined;

async function clientIp() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null;
}

async function request(kind: AccountKind, f: FormData): Promise<ResetState> {
  const email = String(f.get("email") ?? "").trim().slice(0, 254);
  if (!email) return { error: "Enter the email you use to sign in.", email };
  const ip = await clientIp();
  const human = await checkHuman(f, ip, "password_reset");
  if (human) return { error: human, email };
  try {
    return { ok: await requestPasswordReset(db, { email, kind, ip }) };
  } catch (e) {
    console.error(e);
    return { error: "Something went wrong. Please try again in a few minutes.", email };
  }
}

async function setPassword(kind: AccountKind, token: string, f: FormData): Promise<ResetState> {
  const password = String(f.get("password") ?? "");
  if (password !== String(f.get("password2") ?? "")) return { error: "The two passwords are not the same." };
  try {
    await resetPasswordWithToken(db, { token, kind, password, ip: await clientIp() });
    return { done: true, ok: "Your password is set, and every device was signed out. You can sign in now." };
  } catch (e) {
    if (e instanceof ResetError) return { error: e.message };
    console.error(e);
    return { error: "Something went wrong. Nothing was changed." };
  }
}

export async function requestCustomerReset(_: ResetState, f: FormData) {
  return request("customer", f);
}
export async function requestStaffReset(_: ResetState, f: FormData) {
  return request("employee", f);
}
export async function setCustomerPassword(token: string, _: ResetState, f: FormData) {
  return setPassword("customer", token, f);
}
export async function setStaffPassword(token: string, _: ResetState, f: FormData) {
  return setPassword("employee", token, f);
}

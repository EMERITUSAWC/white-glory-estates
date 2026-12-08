"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { SESSION_COOKIE, sessionUserId } from "@/lib/auth/cookies";
import { createSession } from "@/lib/auth/session";
import { changeOwnPassword } from "@/lib/rbac/team";

export type PasswordState = { error?: string } | undefined;

export async function changePasswordAction(_: PasswordState, form: FormData): Promise<PasswordState> {
  const userId = await sessionUserId();
  if (!userId) redirect("/staff/login");
  const str = (n: string) => (typeof form.get(n) === "string" ? (form.get(n) as string).slice(0, 200) : "");
  const next = str("next");
  if (next !== str("again")) return { error: "The two new passwords are not the same." };
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const result = await changeOwnPassword(db, userId, { current: str("current"), next }, ip);
  if (!result.ok) return { error: result.message };
  // Every old session ended, including this one, so sign this person straight back in on a fresh one.
  const session = await createSession(db, userId, { ip, userAgent: h.get("user-agent") });
  (await cookies()).set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: session.expiresAt,
  });
  redirect("/staff/dashboard");
}

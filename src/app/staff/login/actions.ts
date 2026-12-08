"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db/client";
import { completeSecondFactor, staffSignIn } from "@/lib/auth/twofactor";
import { CHALLENGE_COOKIE, CHALLENGE_SECONDS, readChallenge, signChallenge } from "@/lib/auth/challenge";
import { revokeSession } from "@/lib/auth/session";
import { SESSION_COOKIE } from "@/lib/auth/cookies";

const schema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(200) });

export type SignInState = { error?: string; email?: string };

const sessionCookie = (expires: Date) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  expires,
});

const clientIp = (h: Headers) => h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;

export async function signIn(_: SignInState | undefined, form: FormData): Promise<SignInState> {
  const typedEmail = typeof form.get("email") === "string" ? (form.get("email") as string).slice(0, 254) : "";
  const parsed = schema.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: "Enter your email and password.", email: typedEmail };
  const h = await headers();
  const result = await staffSignIn(db, { ...parsed.data, ip: clientIp(h), userAgent: h.get("user-agent") });
  if (!result.ok) return { error: result.message, email: typedEmail };
  const jar = await cookies();
  if (result.step === "second_factor") {
    jar.set(CHALLENGE_COOKIE, signChallenge(result.userId), { ...sessionCookie(new Date(Date.now() + CHALLENGE_SECONDS * 1000)), path: "/staff" });
    redirect("/staff/login/code");
  }
  jar.set(SESSION_COOKIE, result.token, sessionCookie(result.expiresAt));
  redirect("/staff/dashboard");
}

export type CodeState = { error?: string };

export async function submitCode(_: CodeState | undefined, form: FormData): Promise<CodeState> {
  const jar = await cookies();
  const challenge = readChallenge(jar.get(CHALLENGE_COOKIE)?.value ?? "");
  if (!challenge) {
    jar.delete({ name: CHALLENGE_COOKIE, path: "/staff" });
    redirect("/staff/login");
  }
  const code = typeof form.get("code") === "string" ? (form.get("code") as string).slice(0, 40) : "";
  const h = await headers();
  const result = await completeSecondFactor(db, challenge.userId, code, { ip: clientIp(h), userAgent: h.get("user-agent") });
  if (!result.ok) return { error: result.message };
  jar.delete({ name: CHALLENGE_COOKIE, path: "/staff" });
  jar.set(SESSION_COOKIE, result.token, sessionCookie(result.expiresAt));
  redirect(result.usedRecoveryCode ? "/staff/security?notice=recovery_used" : "/staff/dashboard");
}

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await revokeSession(db, token);
  jar.delete(SESSION_COOKIE);
  redirect("/staff/login");
}

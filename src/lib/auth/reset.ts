import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { customers, employees, passwordResetTokens, users } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { hashPassword, passwordProblem } from "@/lib/auth/password";
import { revokeAllSessions } from "@/lib/auth/session";
import { hashAddress, takeRateLimit } from "@/lib/rate-limit";
import { siteSettings } from "@/lib/site";
import { RESET_TOKEN_MINUTES } from "@/lib/notify/constants";
import { enqueue } from "@/lib/notify/outbox";
import { passwordChanged, passwordReset } from "@/lib/notify/templates";

export class ResetError extends Error {}

export type AccountKind = "employee" | "customer";

/** The same answer whether or not the email has an account, so the form cannot be used to find out who is registered. */
export const RESET_SENT = "If that email has an account with us, we have sent a link to set a new password. It works for one hour.";
export const RESET_LINK_BAD = "This link has expired or has already been used. Ask for a new one.";

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

const resetPath = (kind: AccountKind) => (kind === "employee" ? "/staff/reset" : "/account/reset");

async function displayName(db: Db, userId: string, kind: AccountKind): Promise<string> {
  if (kind === "employee") {
    const [e] = await db.select({ name: employees.fullName }).from(employees).where(eq(employees.userId, userId));
    return e?.name ?? "";
  }
  const [c] = await db.select({ name: customers.fullName }).from(customers).where(eq(customers.userId, userId));
  return c?.name ?? "";
}

/**
 * Starts a reset. Sends a one-time link by email when the address belongs to an active account of that kind.
 * Always returns the same message. Limited per address and per email, so it cannot be used to flood an inbox.
 */
export async function requestPasswordReset(db: Db, input: { email: string; kind: AccountKind; ip?: string | null }): Promise<string> {
  const email = input.email.trim().slice(0, 254);
  const ipHash = hashAddress(input.ip);
  const okIp = await takeRateLimit(db, `reset:ip:${ipHash}`, 5, 3600);
  const okEmail = okIp && (await takeRateLimit(db, `reset:email:${hashAddress(email.toLowerCase())}`, 3, 3600));
  if (!okIp || !okEmail || !email.includes("@")) return RESET_SENT;

  const [user] = await db
    .select({ id: users.id, email: users.email, kind: users.kind, status: users.status })
    .from(users)
    .where(sql`lower(${users.email}) = lower(${email})`)
    .limit(1);
  if (!user || user.kind !== input.kind || user.status !== "active") {
    await writeAudit(db, { action: "auth.reset_requested", entityType: "user", outcome: "refused", after: { reason: user ? "not_eligible" : "unknown_email", kind: input.kind }, ip: ipHash });
    return RESET_SENT;
  }

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + RESET_TOKEN_MINUTES * 60_000);
  const [row] = await db.insert(passwordResetTokens).values({ userId: user.id, tokenHash: hashToken(token), expiresAt, ipHash }).returning({ id: passwordResetTokens.id });
  const link = `${siteSettings().url}${resetPath(input.kind)}/${token}`;
  await enqueue(db, {
    channel: "email",
    to: user.email,
    message: passwordReset({ name: await displayName(db, user.id, input.kind), link, minutes: RESET_TOKEN_MINUTES }),
    entityType: "password_reset",
    entityId: row.id,
    userId: user.id,
  });
  await writeAudit(db, { actorUserId: user.id, action: "auth.reset_requested", entityType: "user", entityId: user.id, ip: ipHash });
  return RESET_SENT;
}

async function liveToken(db: Db, token: string, kind: AccountKind) {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return null;
  const [t] = await db
    .select({ id: passwordResetTokens.id, userId: passwordResetTokens.userId })
    .from(passwordResetTokens)
    .innerJoin(users, eq(users.id, passwordResetTokens.userId))
    .where(
      and(
        eq(passwordResetTokens.tokenHash, hashToken(token)),
        isNull(passwordResetTokens.usedAt),
        gt(passwordResetTokens.expiresAt, new Date()),
        eq(users.status, "active"),
        eq(users.kind, kind),
      ),
    )
    .limit(1);
  return t ?? null;
}

/** True while the link can still be used. Used to show the form or the "expired" message. */
export async function resetLinkIsLive(db: Db, token: string, kind: AccountKind): Promise<boolean> {
  return (await liveToken(db, token, kind)) !== null;
}

/**
 * Sets the new password. The token is marked used in the same step that checks it, so a link opened twice at once works only once.
 * Every session is ended, a failed-login lock is cleared, and a "your password was changed" email is queued.
 */
export async function resetPasswordWithToken(db: Db, input: { token: string; kind: AccountKind; password: string; ip?: string | null }): Promise<{ userId: string }> {
  const problem = passwordProblem(input.password);
  if (problem) throw new ResetError(problem);
  const t = await liveToken(db, input.token, input.kind);
  if (!t) throw new ResetError(RESET_LINK_BAD);
  const passwordHash = await hashPassword(input.password);
  const ipHash = hashAddress(input.ip);

  const done = await db.transaction(async (tx) => {
    const used = await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.id, t.id), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, new Date())))
      .returning({ id: passwordResetTokens.id });
    if (used.length === 0) return false;
    await tx
      .update(users)
      .set({ passwordHash, failedLogins: 0, lockedUntil: null, mustChangePassword: false, updatedAt: new Date() })
      .where(and(eq(users.id, t.userId), eq(users.status, "active")));
    // Other links for the same person stop working too.
    await tx.update(passwordResetTokens).set({ usedAt: new Date() }).where(and(eq(passwordResetTokens.userId, t.userId), isNull(passwordResetTokens.usedAt)));
    return true;
  });
  if (!done) throw new ResetError(RESET_LINK_BAD);

  await revokeAllSessions(db, t.userId);
  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, t.userId));
  if (u) {
    await enqueue(db, { channel: "email", to: u.email, message: passwordChanged({ name: await displayName(db, t.userId, input.kind) }), entityType: "user", entityId: t.userId, userId: t.userId });
  }
  await writeAudit(db, { actorUserId: t.userId, action: "auth.password_reset", entityType: "user", entityId: t.userId, ip: ipHash });
  return { userId: t.userId };
}

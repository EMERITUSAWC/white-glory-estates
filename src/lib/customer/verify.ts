import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Db } from "@/db/client";
import { customers, emailVerificationTokens, users } from "@/db/schema";
import { writeAudit } from "@/lib/audit";
import { takeRateLimit } from "@/lib/rate-limit";
import { siteSettings } from "@/lib/site";
import { enqueue } from "@/lib/notify/outbox";
import { confirmEmail } from "@/lib/notify/templates";
import { DELETED_EMAIL_DOMAIN } from "./constants";

export const CONFIRM_HOURS = 48;
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/**
 * Queues a "confirm your email" link for a customer who has not confirmed yet. Limited to 3 an hour per account.
 * Returns false when nothing was sent (already confirmed, closed account or limit reached).
 */
export async function sendEmailConfirmation(db: Db, userId: string): Promise<boolean> {
  const [u] = await db
    .select({ email: users.email, verified: users.emailVerifiedAt, status: users.status, kind: users.kind, name: customers.fullName, closedAt: customers.closedAt })
    .from(users)
    .innerJoin(customers, eq(customers.userId, users.id))
    .where(eq(users.id, userId));
  if (!u || u.kind !== "customer" || u.status !== "active" || u.verified || u.closedAt || u.email.endsWith(`@${DELETED_EMAIL_DOMAIN}`)) return false;
  if (!(await takeRateLimit(db, `confirm:user:${userId}`, 3, 3600))) return false;
  const token = randomBytes(32).toString("base64url");
  const [row] = await db
    .insert(emailVerificationTokens)
    .values({ userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + CONFIRM_HOURS * 3600_000) })
    .returning({ id: emailVerificationTokens.id });
  await enqueue(db, {
    channel: "email",
    to: u.email,
    message: confirmEmail({ name: u.name, link: `${siteSettings().url}/account/confirm/${token}`, hours: CONFIRM_HOURS }),
    entityType: "email_confirmation",
    entityId: row.id,
    userId,
  });
  return true;
}

/** Confirms the address the link was sent to. Works once; a link for an address that has since changed does nothing. */
export async function confirmEmailToken(db: Db, token: string): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return false;
  const userId = await db.transaction(async (tx) => {
    const [t] = await tx
      .update(emailVerificationTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(emailVerificationTokens.tokenHash, hashToken(token)), isNull(emailVerificationTokens.usedAt), gt(emailVerificationTokens.expiresAt, new Date())))
      .returning({ userId: emailVerificationTokens.userId, createdAt: emailVerificationTokens.createdAt });
    if (!t) return null;
    const done = await tx
      .update(users)
      .set({ emailVerifiedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(users.id, t.userId), eq(users.status, "active"), eq(users.kind, "customer"), isNull(users.emailVerifiedAt)))
      .returning({ id: users.id });
    return done.length ? t.userId : null;
  });
  if (!userId) return false;
  await writeAudit(db, { actorUserId: userId, action: "customer.email_confirmed", entityType: "customer", entityId: userId });
  return true;
}

import { eq, sql } from "drizzle-orm";
import { users } from "@/db/schema";
import type { Db } from "@/db/client";
import { hashPassword, verifyPassword } from "./password";
import { createSession } from "./session";
import { writeAudit } from "@/lib/audit";

export const GENERIC_LOGIN_ERROR = "Email or password is not correct.";
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

let dummyHash: Promise<string> | undefined;

export type LoginResult =
  | { ok: true; token: string; expiresAt: Date; userId: string }
  | { ok: false; message: string };

export type CredentialsResult = { ok: true; userId: string } | { ok: false; message: string };

export type LoginInput = { email: string; password: string; ip?: string | null; userAgent?: string | null; expectKind?: "employee" | "customer" };

/** Checks credentials and issues a session. See checkCredentials for the rules. */
export async function login(db: Db, input: LoginInput): Promise<LoginResult> {
  const checked = await checkCredentials(db, input);
  if (!checked.ok) return checked;
  const session = await createSession(db, checked.userId, { ip: input.ip, userAgent: input.userAgent });
  await writeAudit(db, { actorUserId: checked.userId, action: "auth.login", entityType: "user", entityId: checked.userId, ip: input.ip });
  return { ok: true, userId: checked.userId, ...session };
}

/**
 * Checks credentials without opening a session. Unknown emails still run a password hash so timing does not
 * reveal which emails exist. Every failure gives the same message, and repeated failures lock the account.
 */
export async function checkCredentials(db: Db, input: LoginInput): Promise<CredentialsResult> {
  const email = input.email.trim();
  const [user] = await db.select().from(users).where(sql`lower(${users.email}) = lower(${email})`).limit(1);

  if (!user) {
    dummyHash ??= hashPassword("not-a-real-password-for-timing");
    await verifyPassword(await dummyHash, input.password);
    await writeAudit(db, { action: "auth.login", entityType: "user", outcome: "failed", after: { reason: "unknown_email" }, ip: input.ip });
    return { ok: false, message: GENERIC_LOGIN_ERROR };
  }

  const locked = user.lockedUntil && user.lockedUntil.getTime() > Date.now();
  const passwordOk = await verifyPassword(user.passwordHash, input.password);

  const wrongDoor = input.expectKind !== undefined && user.kind !== input.expectKind; // a customer at the staff door, or staff at the customer door

  if (locked || user.status !== "active" || !passwordOk || wrongDoor) {
    if (!passwordOk && !locked) {
      const failures = user.failedLogins + 1;
      await db
        .update(users)
        .set({
          failedLogins: failures,
          lockedUntil: failures >= MAX_FAILURES ? new Date(Date.now() + LOCK_MINUTES * 60_000) : user.lockedUntil,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));
    }
    await writeAudit(db, {
      actorUserId: user.id,
      action: "auth.login",
      entityType: "user",
      entityId: user.id,
      outcome: "failed",
      after: { reason: locked ? "locked" : user.status !== "active" ? user.status : wrongDoor && passwordOk ? "wrong_door" : "bad_password" },
      ip: input.ip,
    });
    return { ok: false, message: GENERIC_LOGIN_ERROR };
  }

  await db.update(users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, user.id));
  return { ok: true, userId: user.id };
}

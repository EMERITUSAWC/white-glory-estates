import { createHmac, randomInt, randomBytes } from "node:crypto";
import { and, eq, isNull, or, lt, sql } from "drizzle-orm";
import { employees, userRecoveryCodes, userTotp, users } from "@/db/schema";
import type { Db } from "@/db/client";
import { writeAudit } from "@/lib/audit";
import { assertCanManage, requirePermission, type Actor } from "@/lib/rbac/access";
import { isRateLimited, recordRateEvent } from "@/lib/rate-limit";
import { checkCredentials, GENERIC_LOGIN_ERROR, type LoginInput } from "./login";
import { createSession, revokeAllSessions } from "./session";
import { decryptSecret, encryptSecret, appKey } from "./secretbox";
import { base32Encode, otpauthUri, verifyTotp } from "./totp";

export const ISSUER = "White Glory";
const RECOVERY_CODE_COUNT = 10;
const MAX_FAILED_CODES = 5;
const FAILED_WINDOW_SECONDS = 600;
export const SECOND_FACTOR_ERROR = "That code did not work. Check the code and try again.";
export const TOO_MANY_ERROR = "Too many wrong codes. Wait ten minutes and try again.";

export type Policy = "off" | "optional" | "required";
type Env = NodeJS.ProcessEnv;
type Opts = { now?: number; env?: Env; ip?: string | null };

/** STAFF_2FA decides it: off, optional or required. Without it, required in production and optional elsewhere. */
export function twoFactorPolicy(env: Env = process.env): Policy {
  const v = env.STAFF_2FA;
  if (v === "off" || v === "optional" || v === "required") return v;
  return env.NODE_ENV === "production" ? "required" : "optional";
}

export async function isEnabled(db: Db, userId: string): Promise<boolean> {
  const [row] = await db.select({ at: userTotp.enabledAt }).from(userTotp).where(eq(userTotp.userId, userId));
  return !!row?.at;
}

/** True when staff must have a second factor and this person has not set one up yet. */
export async function mustSetUp(db: Db, userId: string, env: Env = process.env): Promise<boolean> {
  return twoFactorPolicy(env) === "required" && !(await isEnabled(db, userId));
}

function newRecoveryCode(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789"; // no look-alikes: i, l, o, 0, 1
  const pick = () => alphabet[randomInt(alphabet.length)];
  const part = () => Array.from({ length: 5 }, pick).join("");
  return `${part()}-${part()}`;
}

function recoveryHash(code: string, env: Env): string {
  const normal = code.toLowerCase().replace(/[^a-z0-9]/g, "");
  return createHmac("sha256", appKey("recovery", env)).update(normal).digest("hex");
}

async function writeRecoveryCodes(db: Db, userId: string, env: Env): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
  await db.delete(userRecoveryCodes).where(eq(userRecoveryCodes.userId, userId));
  await db.insert(userRecoveryCodes).values(codes.map((c) => ({ userId, codeHash: recoveryHash(c, env) })));
  return codes;
}

/** Makes a fresh secret for the person. It does nothing until confirmSetup is given a code from the app. */
export async function beginSetup(db: Db, actor: Actor, account: string, env: Env = process.env): Promise<{ secret: string; uri: string }> {
  if (await isEnabled(db, actor.userId)) throw new Error("Two-factor sign-in is already switched on.");
  const secret = randomBytes(20);
  const secretEnc = encryptSecret(secret, env);
  await db
    .insert(userTotp)
    .values({ userId: actor.userId, secretEnc })
    .onConflictDoUpdate({ target: userTotp.userId, set: { secretEnc, createdAt: new Date() } });
  return { secret: base32Encode(secret), uri: otpauthUri({ secret, account, issuer: ISSUER }) };
}

export type SetupResult = { ok: true; recoveryCodes: string[] } | { ok: false; message: string };

export async function confirmSetup(db: Db, actor: Actor, code: string, opts: Opts = {}): Promise<SetupResult> {
  const env = opts.env ?? process.env;
  const now = opts.now ?? Date.now();
  const key = `2fa-setup:${actor.userId}`;
  if (await isRateLimited(db, key, MAX_FAILED_CODES, FAILED_WINDOW_SECONDS)) return { ok: false, message: TOO_MANY_ERROR };
  const [row] = await db.select().from(userTotp).where(eq(userTotp.userId, actor.userId));
  if (!row || row.enabledAt) return { ok: false, message: "Start the setup again to get a new key." };
  const check = verifyTotp(decryptSecret(row.secretEnc, env), code, now);
  if (!check.ok) {
    await recordRateEvent(db, key);
    await writeAudit(db, { actorUserId: actor.userId, action: "auth.second_factor_setup", entityType: "user", entityId: actor.userId, outcome: "failed", ip: opts.ip });
    return { ok: false, message: SECOND_FACTOR_ERROR };
  }
  await db.update(userTotp).set({ enabledAt: new Date(now), lastUsedStep: check.step }).where(eq(userTotp.userId, actor.userId));
  const recoveryCodes = await writeRecoveryCodes(db, actor.userId, env);
  await writeAudit(db, { actorUserId: actor.userId, action: "auth.second_factor_setup", entityType: "user", entityId: actor.userId, ip: opts.ip });
  return { ok: true, recoveryCodes };
}

export type CheckResult = { ok: true; usedRecoveryCode: boolean } | { ok: false; message: string };

/**
 * Accepts either an authenticator code or a recovery code. A code from the app works once. A recovery code
 * works once. Five wrong guesses in ten minutes stop all guessing for that person, right answers included.
 */
export async function verifySecondFactor(db: Db, userId: string, input: string, opts: Opts = {}): Promise<CheckResult> {
  const env = opts.env ?? process.env;
  const now = opts.now ?? Date.now();
  const audit = (outcome: "ok" | "failed", reason?: string) =>
    writeAudit(db, { actorUserId: userId, action: "auth.second_factor", entityType: "user", entityId: userId, outcome, after: reason ? { reason } : undefined, ip: opts.ip });
  const key = `2fa:${userId}`;

  if (await isRateLimited(db, key, MAX_FAILED_CODES, FAILED_WINDOW_SECONDS)) {
    await audit("failed", "rate_limited");
    return { ok: false, message: TOO_MANY_ERROR };
  }
  const [row] = await db.select().from(userTotp).where(eq(userTotp.userId, userId));
  const fail = async (reason: string): Promise<CheckResult> => {
    await recordRateEvent(db, key);
    await audit("failed", reason);
    return { ok: false, message: SECOND_FACTOR_ERROR };
  };
  if (!row?.enabledAt) return fail("not_enabled");

  const compact = input.replace(/\s/g, "");
  if (/^\d{6}$/.test(compact)) {
    const check = verifyTotp(decryptSecret(row.secretEnc, env), compact, now, { lastUsedStep: row.lastUsedStep });
    if (!check.ok) return fail("bad_code");
    // One statement, so two requests with the same code cannot both win.
    const won = await db
      .update(userTotp)
      .set({ lastUsedStep: check.step })
      .where(and(eq(userTotp.userId, userId), or(isNull(userTotp.lastUsedStep), lt(userTotp.lastUsedStep, check.step))))
      .returning({ id: userTotp.userId });
    if (won.length === 0) return fail("replayed_code");
    await audit("ok");
    return { ok: true, usedRecoveryCode: false };
  }

  const used = await db
    .update(userRecoveryCodes)
    .set({ usedAt: new Date(now) })
    .where(and(eq(userRecoveryCodes.userId, userId), eq(userRecoveryCodes.codeHash, recoveryHash(input, env)), isNull(userRecoveryCodes.usedAt)))
    .returning({ id: userRecoveryCodes.id });
  if (used.length === 0) return fail("bad_recovery_code");
  await audit("ok", "recovery_code");
  return { ok: true, usedRecoveryCode: true };
}

export async function recoveryCodesLeft(db: Db, userId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(userRecoveryCodes)
    .where(and(eq(userRecoveryCodes.userId, userId), isNull(userRecoveryCodes.usedAt)));
  return r.n;
}

/** Replaces all recovery codes. Needs a current authenticator code, so a stolen session alone cannot do it. */
export async function regenerateRecoveryCodes(db: Db, actor: Actor, code: string, opts: Opts = {}): Promise<SetupResult> {
  const env = opts.env ?? process.env;
  if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) return { ok: false, message: "Enter the 6 digit code from your authenticator app." };
  const check = await verifySecondFactor(db, actor.userId, code, opts);
  if (!check.ok) return check;
  const recoveryCodes = await writeRecoveryCodes(db, actor.userId, env);
  await writeAudit(db, { actorUserId: actor.userId, action: "auth.recovery_codes_replaced", entityType: "user", entityId: actor.userId, ip: opts.ip });
  return { ok: true, recoveryCodes };
}

/** Removes someone's second factor so they can set it up again. Needs employee.manage, and never on yourself. */
export async function resetTwoFactor(db: Db, actor: Actor, targetUserId: string, ip?: string | null): Promise<void> {
  await requirePermission(db, actor, "employee.manage", "user");
  if (actor.userId === targetUserId) throw new Error("You cannot reset your own two-factor sign-in. Ask a colleague who manages staff.");
  await assertCanManage(db, actor, targetUserId);
  await db.delete(userRecoveryCodes).where(eq(userRecoveryCodes.userId, targetUserId));
  await db.delete(userTotp).where(eq(userTotp.userId, targetUserId));
  await revokeAllSessions(db, targetUserId);
  await writeAudit(db, { actorUserId: actor.userId, action: "auth.second_factor_reset", entityType: "user", entityId: targetUserId, ip });
}

export type StaffSignIn =
  | { ok: true; step: "session"; token: string; expiresAt: Date; userId: string }
  | { ok: true; step: "second_factor"; userId: string }
  | { ok: false; message: string };

/** Password first. If the person has a second factor, no session exists until it is given too. */
export async function staffSignIn(db: Db, input: Omit<LoginInput, "expectKind">): Promise<StaffSignIn> {
  const checked = await checkCredentials(db, { ...input, expectKind: "employee" });
  if (!checked.ok) return { ok: false, message: checked.message || GENERIC_LOGIN_ERROR };
  if (await isEnabled(db, checked.userId)) return { ok: true, step: "second_factor", userId: checked.userId };
  const session = await createSession(db, checked.userId, { ip: input.ip, userAgent: input.userAgent });
  await writeAudit(db, { actorUserId: checked.userId, action: "auth.login", entityType: "user", entityId: checked.userId, ip: input.ip });
  return { ok: true, step: "session", userId: checked.userId, ...session };
}

export type CompleteResult = { ok: true; token: string; expiresAt: Date; userId: string; usedRecoveryCode: boolean } | { ok: false; message: string };

export async function completeSecondFactor(db: Db, userId: string, input: string, opts: Opts & { userAgent?: string | null } = {}): Promise<CompleteResult> {
  const check = await verifySecondFactor(db, userId, input, opts);
  if (!check.ok) return check;
  const session = await createSession(db, userId, { ip: opts.ip, userAgent: opts.userAgent });
  await writeAudit(db, { actorUserId: userId, action: "auth.login", entityType: "user", entityId: userId, after: { secondFactor: true }, ip: opts.ip });
  return { ok: true, userId, usedRecoveryCode: check.usedRecoveryCode, ...session };
}


export type StaffTwoFactorRow = { userId: string; name: string; email: string; status: string; enabled: boolean };

/** Every employee and whether their second factor is on. For the people who manage staff. */
export async function staffTwoFactorOverview(db: Db, actor: Actor): Promise<StaffTwoFactorRow[]> {
  await requirePermission(db, actor, "employee.manage", "user");
  const rows = await db
    .select({ userId: users.id, name: employees.fullName, email: users.email, status: users.status, at: userTotp.enabledAt })
    .from(employees)
    .innerJoin(users, eq(users.id, employees.userId))
    .leftJoin(userTotp, eq(userTotp.userId, users.id))
    .orderBy(employees.fullName);
  return rows.map(({ at, ...r }) => ({ ...r, enabled: !!at }));
}

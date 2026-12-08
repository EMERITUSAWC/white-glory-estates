import { randomInt } from "node:crypto";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { departments, employees, roles, userTotp, users } from "@/db/schema";
import type { Db } from "@/db/client";
import { writeAudit } from "@/lib/audit";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/auth/password";
import { revokeAllSessions } from "@/lib/auth/session";
import { isRateLimited, recordRateEvent } from "@/lib/rate-limit";
import { assertCanManage, assertNotLastSuperAdmin, getPermissions, requirePermission, rolePowers, TeamError, type Actor } from "./access";
import type { PermissionCode } from "./permissions";

export { TeamError };

const PASSWORD_TRIES = 5;
const PASSWORD_WINDOW_SECONDS = 600;

/** 16 characters from an alphabet without look-alikes, shown in groups of four: about 79 bits, easy to read out loud. */
export function newTemporaryPassword(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const group = () => Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join("");
  return `${group()}-${group()}-${group()}-${group()}`;
}

/** True while a person is still on a temporary password someone else set for them. */
export async function mustChangePassword(db: Db, userId: string): Promise<boolean> {
  const [u] = await db.select({ flag: users.mustChangePassword }).from(users).where(eq(users.id, userId));
  return !!u?.flag;
}

export type RoleOption = { id: string; code: string; name: string; department: string };

/** Roles this person may hand out: only those whose powers they already hold themselves. */
export async function assignableRoles(db: Db, actor: Actor): Promise<RoleOption[]> {
  await requirePermission(db, actor, "employee.manage", "employee");
  const mine = await getPermissions(db, actor.userId);
  const all = await db
    .select({ id: roles.id, code: roles.code, name: roles.name, department: departments.name })
    .from(roles)
    .innerJoin(departments, eq(departments.id, roles.departmentId))
    .orderBy(asc(departments.name), asc(roles.name));
  const out: RoleOption[] = [];
  for (const r of all) {
    const powers = await rolePowers(db, r.id);
    if ([...powers].every((p) => mine.has(p as PermissionCode))) out.push(r);
  }
  return out;
}

async function pickRole(db: Db, actor: Actor, roleCode: string): Promise<RoleOption> {
  const [role] = await db
    .select({ id: roles.id, code: roles.code, name: roles.name, department: departments.name })
    .from(roles)
    .innerJoin(departments, eq(departments.id, roles.departmentId))
    .where(eq(roles.code, roleCode));
  if (!role) throw new TeamError("Choose a role from the list.");
  const mine = await getPermissions(db, actor.userId);
  for (const p of await rolePowers(db, role.id)) {
    if (!mine.has(p as PermissionCode)) throw new TeamError("You can only give roles whose powers you already have.");
  }
  return role;
}

export type TeamMember = {
  userId: string;
  name: string;
  email: string;
  jobTitle: string;
  roleCode: string;
  roleName: string;
  department: string;
  status: "active" | "suspended" | "deactivated";
  lastLoginAt: Date | null;
  mustChangePassword: boolean;
  twoFactor: boolean;
};

/** Everyone on the staff, with their role, status and sign-in state. Customers are never included. */
export async function listTeam(db: Db, actor: Actor): Promise<TeamMember[]> {
  await requirePermission(db, actor, "employee.manage", "employee");
  const rows = await db
    .select({
      userId: users.id,
      name: employees.fullName,
      email: users.email,
      jobTitle: employees.jobTitle,
      roleCode: roles.code,
      roleName: roles.name,
      department: departments.name,
      status: users.status,
      lastLoginAt: users.lastLoginAt,
      mustChangePassword: users.mustChangePassword,
      totpAt: userTotp.enabledAt,
    })
    .from(employees)
    .innerJoin(users, eq(users.id, employees.userId))
    .innerJoin(roles, eq(roles.id, employees.roleId))
    .innerJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(userTotp, and(eq(userTotp.userId, users.id), isNotNull(userTotp.enabledAt)))
    .where(eq(users.kind, "employee"))
    .orderBy(asc(employees.fullName));
  return rows.map(({ totpAt, ...r }) => ({ ...r, twoFactor: !!totpAt }));
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type NewMember = { email: string; fullName: string; roleCode: string; jobTitle?: string; phone?: string };

/**
 * Adds a staff account with a temporary password that is shown once. The person must choose their own password
 * the first time they sign in, so nobody but them ever knows it.
 */
export async function addTeamMember(db: Db, actor: Actor, input: NewMember): Promise<{ userId: string; temporaryPassword: string }> {
  await requirePermission(db, actor, "employee.manage", "employee");
  const email = input.email.trim();
  const fullName = input.fullName.trim();
  if (!EMAIL.test(email) || email.length > 200) throw new TeamError("Enter a valid email address.");
  if (!fullName || fullName.length > 120) throw new TeamError("Enter the person's full name.");
  const role = await pickRole(db, actor, input.roleCode);
  const temporaryPassword = newTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  let userId: string;
  try {
    userId = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({ email, passwordHash, kind: "employee", emailVerifiedAt: new Date(), mustChangePassword: true })
        .returning({ id: users.id });
      const [dept] = await tx.select({ id: roles.departmentId }).from(roles).where(eq(roles.id, role.id));
      await tx.insert(employees).values({
        userId: u.id,
        fullName,
        phone: input.phone?.trim() || null,
        jobTitle: input.jobTitle?.trim().slice(0, 120) ?? "",
        departmentId: dept.id!,
        roleId: role.id,
      });
      return u.id;
    });
  } catch (e) {
    if (typeof e === "object" && e && ("code" in e || "cause" in e)) {
      const code = (e as { code?: string }).code ?? (e as { cause?: { code?: string } }).cause?.code;
      if (code === "23505") throw new TeamError("That email already has an account.");
    }
    throw e;
  }
  await writeAudit(db, { actorUserId: actor.userId, action: "employee.created", entityType: "employee", entityId: userId, after: { role: role.code, email } });
  return { userId, temporaryPassword };
}

/** Moves a person to another role (and its department). Not yourself, and never the last Super Administrator. */
export async function changeRole(db: Db, actor: Actor, userId: string, roleCode: string): Promise<void> {
  await requirePermission(db, actor, "employee.manage", "employee");
  if (actor.userId === userId) throw new TeamError("You cannot change your own role.");
  const target = await assertCanManage(db, actor, userId);
  const role = await pickRole(db, actor, roleCode);
  if (role.code === target.roleCode) return;
  if (role.code !== "super_admin") await assertNotLastSuperAdmin(db, target);
  const [dept] = await db.select({ id: roles.departmentId }).from(roles).where(eq(roles.id, role.id));
  await db.update(employees).set({ roleId: role.id, departmentId: dept.id! }).where(eq(employees.userId, userId));
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: "employee.role_changed",
    entityType: "employee",
    entityId: userId,
    before: { role: target.roleCode },
    after: { role: role.code },
  });
}

/**
 * For someone who forgot their password: a fresh temporary one, shown once. Ends their sessions, clears a lock,
 * and forces them to pick their own at the next sign-in. It does not bypass two-factor.
 */
export async function issueTemporaryPassword(db: Db, actor: Actor, userId: string, ip?: string | null): Promise<{ temporaryPassword: string }> {
  await requirePermission(db, actor, "employee.manage", "employee");
  if (actor.userId === userId) throw new TeamError("Change your own password from your security page.");
  await assertCanManage(db, actor, userId);
  const temporaryPassword = newTemporaryPassword();
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(temporaryPassword), mustChangePassword: true, failedLogins: 0, lockedUntil: null, updatedAt: new Date() })
    .where(eq(users.id, userId));
  await revokeAllSessions(db, userId);
  await writeAudit(db, { actorUserId: actor.userId, action: "auth.temporary_password_issued", entityType: "user", entityId: userId, ip });
  return { temporaryPassword };
}

export type ChangePasswordResult = { ok: true } | { ok: false; message: string };

/**
 * Your own password. Needs the current one (wrong tries are counted, so a stolen session cannot guess it), ends every
 * session, and clears the "must change" flag. The caller signs the person in again with a fresh session.
 */
export async function changeOwnPassword(db: Db, userId: string, input: { current: string; next: string }, ip?: string | null): Promise<ChangePasswordResult> {
  const key = `pw:${userId}`;
  if (await isRateLimited(db, key, PASSWORD_TRIES, PASSWORD_WINDOW_SECONDS)) return { ok: false, message: "Too many wrong attempts. Wait ten minutes and try again." };
  const [u] = await db.select({ hash: users.passwordHash }).from(users).where(and(eq(users.id, userId), eq(users.kind, "employee"), eq(users.status, "active")));
  if (!u) return { ok: false, message: "Your current password is not correct." };
  if (!(await verifyPassword(u.hash, input.current))) {
    await recordRateEvent(db, key);
    return { ok: false, message: "Your current password is not correct." };
  }
  const problem = passwordProblem(input.next);
  if (problem) return { ok: false, message: problem };
  if (input.next === input.current) return { ok: false, message: "Choose a password you have not just used." };
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(input.next), mustChangePassword: false, failedLogins: 0, lockedUntil: null, updatedAt: new Date() })
    .where(eq(users.id, userId));
  await revokeAllSessions(db, userId);
  await writeAudit(db, { actorUserId: userId, action: "auth.password_changed", entityType: "user", entityId: userId, ip });
  return { ok: true };
}

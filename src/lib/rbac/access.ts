import { and, eq, ne } from "drizzle-orm";
import { employees, permissions, rolePermissions, roles, users } from "@/db/schema";
import type { Db } from "@/db/client";
import { writeAudit } from "@/lib/audit";
import { revokeAllSessions } from "@/lib/auth/session";
import { hashPassword, passwordProblem } from "@/lib/auth/password";
import { permissionIds } from "./seed";
import type { PermissionCode } from "./permissions";

export type Actor = { userId: string };

/** The permissions an active employee holds through their role. Customers and inactive users hold none. */
export async function getPermissions(db: Db, userId: string): Promise<Set<PermissionCode>> {
  const rows = await db
    .select({ code: permissions.code })
    .from(users)
    .innerJoin(employees, eq(employees.userId, users.id))
    .innerJoin(rolePermissions, eq(rolePermissions.roleId, employees.roleId))
    .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
    .where(and(eq(users.id, userId), eq(users.status, "active"), eq(users.kind, "employee")));
  return new Set(rows.map((r) => r.code as PermissionCode));
}

export async function can(db: Db, userId: string, code: PermissionCode): Promise<boolean> {
  return (await getPermissions(db, userId)).has(code);
}

export class PermissionDenied extends Error {
  constructor(public code: PermissionCode) {
    super(`Missing permission: ${code}`);
  }
}

/** Throws PermissionDenied and records the refusal in the audit log. */
export async function requirePermission(db: Db, actor: Actor, code: PermissionCode, entityType = "permission"): Promise<void> {
  if (await can(db, actor.userId, code)) return;
  await writeAudit(db, { actorUserId: actor.userId, action: `denied:${code}`, entityType, outcome: "refused" });
  throw new PermissionDenied(code);
}

/** Replace the permission set of a role. Needs role.manage. System roles stay editable by Super Administrator only. */
export async function setRolePermissions(db: Db, actor: Actor, roleCode: string, codes: PermissionCode[]): Promise<void> {
  await requirePermission(db, actor, "role.manage", "role");
  const [role] = await db.select().from(roles).where(eq(roles.code, roleCode));
  if (!role) throw new Error(`Unknown role: ${roleCode}`);
  const before = await db
    .select({ code: permissions.code })
    .from(rolePermissions)
    .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
    .where(eq(rolePermissions.roleId, role.id));
  const ids = await permissionIds(db, [...new Set(codes)]);
  await db.transaction(async (tx) => {
    await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, role.id));
    if (ids.length) await tx.insert(rolePermissions).values(ids.map((permissionId) => ({ roleId: role.id, permissionId })));
  });
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: "role.permissions_changed",
    entityType: "role",
    entityId: role.id,
    before: before.map((b) => b.code).sort(),
    after: [...new Set(codes)].sort(),
  });
}

export async function createEmployee(
  db: Db,
  actor: Actor,
  input: { email: string; password: string; fullName: string; roleCode: string; jobTitle?: string; phone?: string },
): Promise<{ userId: string }> {
  await requirePermission(db, actor, "employee.manage", "employee");
  const problem = passwordProblem(input.password);
  if (problem) throw new Error(problem);
  const [role] = await db.select().from(roles).where(eq(roles.code, input.roleCode));
  if (!role || !role.departmentId) throw new Error(`Unknown role: ${input.roleCode}`);
  const passwordHash = await hashPassword(input.password);
  const userId = await db.transaction(async (tx) => {
    const [u] = await tx
      .insert(users)
      .values({ email: input.email.trim(), passwordHash, kind: "employee", emailVerifiedAt: new Date() })
      .returning({ id: users.id });
    await tx.insert(employees).values({
      userId: u.id,
      fullName: input.fullName,
      phone: input.phone,
      jobTitle: input.jobTitle ?? "",
      departmentId: role.departmentId!,
      roleId: role.id,
    });
    return u.id;
  });
  await writeAudit(db, { actorUserId: actor.userId, action: "employee.created", entityType: "employee", entityId: userId, after: { role: input.roleCode } });
  return { userId };
}

/** A problem the person can fix or should be told about in plain words. */
export class TeamError extends Error {}

/** The permissions a role holds. */
export async function rolePowers(db: Db, roleId: string): Promise<Set<string>> {
  const rows = await db
    .select({ code: permissions.code })
    .from(rolePermissions)
    .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
    .where(eq(rolePermissions.roleId, roleId));
  return new Set(rows.map((r) => r.code));
}

/** Loads a staff member, or says plainly that the account is not one (customers are never managed here). */
async function staffTarget(db: Db, userId: string) {
  const [row] = await db
    .select({ userId: users.id, status: users.status, roleId: employees.roleId, roleCode: roles.code })
    .from(users)
    .innerJoin(employees, eq(employees.userId, users.id))
    .innerJoin(roles, eq(roles.id, employees.roleId))
    .where(and(eq(users.id, userId), eq(users.kind, "employee")));
  if (!row) throw new TeamError("That is not a staff account.");
  return row;
}

/** Nobody can manage a person who holds powers they lack, so a small manager role cannot reach a Super Administrator. */
export async function assertCanManage(db: Db, actor: Actor, targetUserId: string): Promise<Awaited<ReturnType<typeof staffTarget>>> {
  const target = await staffTarget(db, targetUserId);
  const mine = await getPermissions(db, actor.userId);
  for (const code of await rolePowers(db, target.roleId)) {
    if (!mine.has(code as PermissionCode)) throw new TeamError("You cannot manage someone with more powers than you.");
  }
  return target;
}

/** The business must never be left without an active Super Administrator. */
export async function assertNotLastSuperAdmin(db: Db, target: { userId: string; roleCode: string; status: string }): Promise<void> {
  if (target.roleCode !== "super_admin" || target.status !== "active") return;
  const [other] = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(employees, eq(employees.userId, users.id))
    .innerJoin(roles, eq(roles.id, employees.roleId))
    .where(and(eq(roles.code, "super_admin"), eq(users.status, "active"), eq(users.kind, "employee"), ne(users.id, target.userId)))
    .limit(1);
  if (!other) throw new TeamError("There must always be one active Super Administrator.");
}

export async function setEmployeeStatus(db: Db, actor: Actor, userId: string, status: "active" | "suspended" | "deactivated"): Promise<void> {
  await requirePermission(db, actor, "employee.manage", "employee");
  if (actor.userId === userId && status !== "active") throw new Error("You cannot suspend or deactivate your own account.");
  const target = await assertCanManage(db, actor, userId);
  if (status !== "active") await assertNotLastSuperAdmin(db, target);
  await db.update(users).set({ status, updatedAt: new Date() }).where(eq(users.id, userId));
  if (status !== "active") await revokeAllSessions(db, userId);
  await writeAudit(db, { actorUserId: actor.userId, action: `employee.${status}`, entityType: "employee", entityId: userId, before: { status: target.status }, after: { status } });
}

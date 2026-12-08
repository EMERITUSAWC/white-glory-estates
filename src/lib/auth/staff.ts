import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { departments, employees, roles, users } from "@/db/schema";
import { sessionUserId } from "./cookies";
import { mustSetUp } from "./twofactor";
import { mustChangePassword } from "@/lib/rbac/team";
import { getPermissions } from "@/lib/rbac/access";
import type { PermissionCode } from "@/lib/rbac/permissions";

/** For staff pages: returns the signed-in employee or sends them to the login page. */
export async function requireStaff(need?: PermissionCode, opts: { allowWithoutTwoFactor?: boolean; allowTemporaryPassword?: boolean } = {}) {
  const userId = await sessionUserId();
  if (!userId) redirect("/staff/login");
  // Someone on a temporary password must choose their own before anything else.
  if (!opts.allowTemporaryPassword && (await mustChangePassword(db, userId))) redirect("/staff/password");
  // Staff must use a second factor: until this person has set one up, the only page open to them is the security page.
  if (!opts.allowWithoutTwoFactor && (await mustSetUp(db, userId))) redirect("/staff/security");
  const [row] = await db
    .select({ name: employees.fullName, email: users.email, dept: departments.name, role: roles.name })
    .from(employees)
    .innerJoin(users, eq(users.id, employees.userId))
    .innerJoin(departments, eq(departments.id, employees.departmentId))
    .innerJoin(roles, eq(roles.id, employees.roleId))
    .where(eq(employees.userId, userId));
  if (!row) redirect("/staff/login");
  const perms = await getPermissions(db, userId);
  if (need && !perms.has(need)) redirect("/staff/dashboard?denied=1");
  return { userId, perms, ...row };
}

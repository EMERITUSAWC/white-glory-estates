import { inArray } from "drizzle-orm";
import { departments, permissions, rolePermissions, roles } from "@/db/schema";
import type { Db } from "@/db/client";
import { DEPARTMENTS, PERMISSIONS, ROLE_GRANTS, type PermissionCode } from "./permissions";

/** Idempotent. Creates missing departments, permissions and system roles. Grants are set only on first creation. */
export async function seedReferenceData(db: Db): Promise<void> {
  for (const d of DEPARTMENTS) {
    await db.insert(departments).values(d).onConflictDoNothing({ target: departments.code });
  }
  const newlyCreated: PermissionCode[] = [];
  for (const [code, description] of Object.entries(PERMISSIONS)) {
    const made = await db.insert(permissions).values({ code, description }).onConflictDoNothing({ target: permissions.code }).returning({ id: permissions.id });
    if (made.length) newlyCreated.push(code as PermissionCode);
  }
  const deptRows = await db.select().from(departments);
  const permRows = await db.select().from(permissions);
  const permId = new Map(permRows.map((p) => [p.code, p.id]));

  // A permission added in a later release is offered to the default roles that are meant to hold it.
  // Roles an administrator already changed keep every other choice they made; only the new permission is added.
  if (newlyCreated.length) {
    const roleRows = await db.select().from(roles);
    for (const d of DEPARTMENTS) {
      const role = roleRows.find((r) => r.code === d.code);
      if (!role) continue;
      const add = ROLE_GRANTS[d.code].filter((c) => newlyCreated.includes(c));
      if (add.length) {
        await db.insert(rolePermissions).values(add.map((c) => ({ roleId: role.id, permissionId: permId.get(c)! }))).onConflictDoNothing();
      }
    }
  }

  for (const d of DEPARTMENTS) {
    const dept = deptRows.find((r) => r.code === d.code)!;
    const created = await db
      .insert(roles)
      .values({ code: d.code, name: d.name, departmentId: dept.id, isSystem: true })
      .onConflictDoNothing({ target: roles.code })
      .returning({ id: roles.id });
    // Default grants are applied only when the role is first created. Re-running the seed must
    // never undo changes an administrator has made to a role.
    if (created.length) {
      const grants = ROLE_GRANTS[d.code].map((c) => ({ roleId: created[0].id, permissionId: permId.get(c)! }));
      if (grants.length) await db.insert(rolePermissions).values(grants);
    }
  }
}

export async function permissionIds(db: Db, codes: PermissionCode[]): Promise<string[]> {
  if (!codes.length) return [];
  const rows = await db.select({ id: permissions.id }).from(permissions).where(inArray(permissions.code, codes));
  return rows.map((r) => r.id);
}

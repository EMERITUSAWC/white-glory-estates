import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { permissions, rolePermissions, roles } from "@/db/schema";
import { getPermissions, setRolePermissions } from "@/lib/rbac/access";
import { seedReferenceData } from "@/lib/rbac/seed";
import { makeEmployee } from "./helpers";

describe("adding a permission in a later release", () => {
  it("gives it to the default roles meant to hold it, without undoing changes an administrator made", async () => {
    await seedReferenceData(db);
    const admin = await makeEmployee("super_admin");
    const owner = await makeEmployee("acquisition");

    // Pretend this database was created before document.upload existed.
    const [perm] = await db.select().from(permissions).where(eq(permissions.code, "document.upload"));
    await db.delete(rolePermissions).where(eq(rolePermissions.permissionId, perm.id));
    await db.delete(permissions).where(eq(permissions.id, perm.id));
    // An administrator has meanwhile taken enquiry.view away from the acquisition role.
    const current = [...(await getPermissions(db, owner.id))].filter((c) => c !== "enquiry.view");
    await setRolePermissions(db, { userId: admin.id }, "acquisition", current);

    await seedReferenceData(db);

    const after = await getPermissions(db, owner.id);
    expect(after.has("document.upload")).toBe(true);
    expect(after.has("enquiry.view")).toBe(false);

    const holders = await db
      .select({ code: roles.code })
      .from(rolePermissions)
      .innerJoin(roles, eq(roles.id, rolePermissions.roleId))
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(eq(permissions.code, "document.upload"));
    expect(holders.map((h) => h.code).sort()).toEqual(["acquisition", "super_admin", "verification"]);
    // Put the role back as it was, so other tests see the normal defaults.
    await setRolePermissions(db, { userId: admin.id }, "acquisition", [...after, "enquiry.view"]);
  });
});

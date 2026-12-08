import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { can, createEmployee, PermissionDenied, setEmployeeStatus, setRolePermissions } from "@/lib/rbac/access";
import { makeEmployee, PASSWORD } from "./helpers";
import { auditLog, users } from "@/db/schema";
import { and, eq } from "drizzle-orm";

describe("permissions by department", () => {
  it("lets the Super Administrator publish and manage roles", async () => {
    const admin = await makeEmployee("super_admin");
    expect(await can(db, admin.id, "property.publish")).toBe(true);
    expect(await can(db, admin.id, "role.manage")).toBe(true);
  });

  it("keeps Marketing away from finance", async () => {
    const m = await makeEmployee("marketing");
    expect(await can(db, m.id, "property.publish")).toBe(true);
    expect(await can(db, m.id, "finance.view")).toBe(false);
  });

  it("keeps Finance away from verification approval", async () => {
    const f = await makeEmployee("finance");
    expect(await can(db, f.id, "finance.view")).toBe(true);
    expect(await can(db, f.id, "verification.approve")).toBe(false);
  });

  it("gives a suspended employee no permissions", async () => {
    const admin = await makeEmployee("super_admin");
    const m = await makeEmployee("marketing");
    await setEmployeeStatus(db, { userId: admin.id }, m.id, "suspended");
    expect(await can(db, m.id, "property.view")).toBe(false);
  });
});

describe("changing permissions", () => {
  it("refuses a non-administrator and records the refusal", async () => {
    const m = await makeEmployee("marketing");
    await expect(setRolePermissions(db, { userId: m.id }, "marketing", ["finance.view"])).rejects.toBeInstanceOf(PermissionDenied);
    const rows = await db.select().from(auditLog).where(and(eq(auditLog.actorUserId, m.id), eq(auditLog.outcome, "refused")));
    expect(rows.length).toBeGreaterThan(0);
    expect(await can(db, m.id, "finance.view")).toBe(false);
  });

  it("lets the Super Administrator change a role and logs before and after", async () => {
    const admin = await makeEmployee("super_admin");
    await setRolePermissions(db, { userId: admin.id }, "property_management", ["property.view", "property.view", "enquiry.view"]);
    const pm = await makeEmployee("property_management");
    expect(await can(db, pm.id, "enquiry.view")).toBe(true);
    expect(await can(db, pm.id, "property.edit")).toBe(false);
    const rows = await db.select().from(auditLog).where(and(eq(auditLog.actorUserId, admin.id), eq(auditLog.action, "role.permissions_changed")));
    expect(rows[0].after).toEqual(["enquiry.view", "property.view"]);
  });

  it("stops anyone suspending their own account", async () => {
    const admin = await makeEmployee("super_admin");
    await expect(setEmployeeStatus(db, { userId: admin.id }, admin.id, "suspended")).rejects.toThrow(/own account/);
  });
});

describe("employee creation", () => {
  it("needs employee.manage and a strong password", async () => {
    const m = await makeEmployee("marketing");
    await expect(createEmployee(db, { userId: m.id }, { email: "x@test.local", password: PASSWORD, fullName: "X", roleCode: "finance" })).rejects.toBeInstanceOf(PermissionDenied);
    const admin = await makeEmployee("super_admin");
    await expect(createEmployee(db, { userId: admin.id }, { email: "y@test.local", password: "short", fullName: "Y", roleCode: "finance" })).rejects.toThrow(/12 characters/);
    const { userId } = await createEmployee(db, { userId: admin.id }, { email: "z@test.local", password: PASSWORD, fullName: "Z", roleCode: "finance" });
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    expect(u.passwordHash).not.toContain(PASSWORD);
    expect(u.passwordHash.startsWith("$argon2id$")).toBe(true);
  });
});

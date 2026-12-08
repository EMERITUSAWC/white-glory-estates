import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, departments, employees, rolePermissions, roles, sessions, users } from "@/db/schema";
import { checkCredentials } from "@/lib/auth/login";
import { createSession } from "@/lib/auth/session";
import { hashPassword, passwordProblem } from "@/lib/auth/password";
import { PermissionDenied, setEmployeeStatus } from "@/lib/rbac/access";
import { permissionIds } from "@/lib/rbac/seed";
import { ALL_PERMISSION_CODES } from "@/lib/rbac/permissions";
import {
  addTeamMember,
  assignableRoles,
  changeOwnPassword,
  changeRole,
  issueTemporaryPassword,
  listTeam,
  newTemporaryPassword,
  TeamError,
} from "@/lib/rbac/team";
import { makeEmployee, PASSWORD } from "./helpers";

async function admin() {
  const u = await makeEmployee("super_admin");
  return { userId: u.id };
}

/** An employee whose role holds only the "manage staff" permission, so they cannot hand out powers they lack. */
async function staffManagerOnly() {
  const base = await makeEmployee("marketing");
  const [dept] = await db.select().from(departments).where(eq(departments.code, "marketing"));
  const [role] = await db.insert(roles).values({ code: `hr-${randomUUID()}`, name: "Staff manager (test)", departmentId: dept.id }).returning();
  await db.insert(rolePermissions).values((await permissionIds(db, ["employee.manage"])).map((permissionId) => ({ roleId: role.id, permissionId })));
  await db.update(employees).set({ roleId: role.id }).where(eq(employees.userId, base.id));
  return { userId: base.id };
}

/** Holds every permission without being a Super Administrator, so "the last Super Administrator" rule can be reached. */
async function allPowersManager() {
  const base = await makeEmployee("marketing");
  const [dept] = await db.select().from(departments).where(eq(departments.code, "marketing"));
  const [role] = await db.insert(roles).values({ code: `all-${randomUUID()}`, name: "All powers (test)", departmentId: dept.id }).returning();
  await db.insert(rolePermissions).values((await permissionIds(db, [...ALL_PERMISSION_CODES])).map((permissionId) => ({ roleId: role.id, permissionId })));
  await db.update(employees).set({ roleId: role.id }).where(eq(employees.userId, base.id));
  return { userId: base.id };
}

async function lastAudit(action: string, entityId: string) {
  const [row] = await db.select().from(auditLog).where(and(eq(auditLog.action, action), eq(auditLog.entityId, entityId))).orderBy(desc(auditLog.id)).limit(1);
  return row;
}

/** Runs a check with every other Super Administrator parked, so "the last one" can be tested in a shared test database. */
async function withOnlySuperAdmin<T>(keepUserId: string, run: () => Promise<T>): Promise<T> {
  const others = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(employees, eq(employees.userId, users.id))
    .innerJoin(roles, eq(roles.id, employees.roleId))
    .where(and(eq(roles.code, "super_admin"), eq(users.status, "active"), ne(users.id, keepUserId)));
  for (const o of others) await db.update(users).set({ status: "suspended" }).where(eq(users.id, o.id));
  try {
    return await run();
  } finally {
    for (const o of others) await db.update(users).set({ status: "active" }).where(eq(users.id, o.id));
  }
}

describe("temporary passwords", () => {
  it("are long, differ every time, and pass the password rules", () => {
    const a = newTemporaryPassword();
    const b = newTemporaryPassword();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(16);
    expect(passwordProblem(a)).toBeNull();
    expect(a).not.toMatch(/[01ilo]/i);
  });
});

describe("adding a person", () => {
  it("creates a staff account that signs in with the temporary password and must change it", async () => {
    const a = await admin();
    const email = `${randomUUID()}@test.local`;
    const { userId, temporaryPassword } = await addTeamMember(db, a, { email, fullName: "New Hire", roleCode: "sales_lettings", jobTitle: "Agent" });
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    expect(u.mustChangePassword).toBe(true);
    expect(u.kind).toBe("employee");
    const signIn = await checkCredentials(db, { email, password: temporaryPassword, expectKind: "employee" });
    expect(signIn).toEqual({ ok: true, userId });
  });

  it("records who did it and never writes the password to the audit log", async () => {
    const a = await admin();
    const { userId, temporaryPassword } = await addTeamMember(db, a, { email: `${randomUUID()}@test.local`, fullName: "New Hire", roleCode: "marketing" });
    const row = await lastAudit("employee.created", userId);
    expect(row.actorUserId).toBe(a.userId);
    expect(JSON.stringify(row)).not.toContain(temporaryPassword);
  });

  it("refuses someone who cannot manage staff", async () => {
    const sales = await makeEmployee("sales_lettings");
    await expect(addTeamMember(db, { userId: sales.id }, { email: `${randomUUID()}@test.local`, fullName: "X", roleCode: "marketing" })).rejects.toBeInstanceOf(PermissionDenied);
  });

  it("explains a duplicate email in plain words, whatever the capital letters", async () => {
    const a = await admin();
    const email = `${randomUUID()}@test.local`;
    await addTeamMember(db, a, { email, fullName: "First", roleCode: "marketing" });
    await expect(addTeamMember(db, a, { email: email.toUpperCase(), fullName: "Second", roleCode: "marketing" })).rejects.toThrow("That email already has an account.");
  });

  it("refuses a bad email, an empty name and an unknown role", async () => {
    const a = await admin();
    await expect(addTeamMember(db, a, { email: "not-an-email", fullName: "X", roleCode: "marketing" })).rejects.toBeInstanceOf(TeamError);
    await expect(addTeamMember(db, a, { email: `${randomUUID()}@test.local`, fullName: "  ", roleCode: "marketing" })).rejects.toBeInstanceOf(TeamError);
    await expect(addTeamMember(db, a, { email: `${randomUUID()}@test.local`, fullName: "X", roleCode: "no_such_role" })).rejects.toBeInstanceOf(TeamError);
  });

  it("will not give a role with powers the person adding does not hold", async () => {
    const manager = await staffManagerOnly();
    await expect(addTeamMember(db, manager, { email: `${randomUUID()}@test.local`, fullName: "X", roleCode: "super_admin" })).rejects.toThrow("You can only give roles whose powers you already have.");
    await expect(addTeamMember(db, manager, { email: `${randomUUID()}@test.local`, fullName: "X", roleCode: "marketing" })).rejects.toBeInstanceOf(TeamError);
    const offered = await assignableRoles(db, manager);
    expect(offered.map((r) => r.code)).not.toContain("super_admin");
  });

  it("offers every role to a Super Administrator", async () => {
    const a = await admin();
    const offered = (await assignableRoles(db, a)).map((r) => r.code);
    expect(offered).toEqual(expect.arrayContaining(["super_admin", "general_management", "sales_lettings", "marketing", "finance"]));
  });
});

describe("the team list", () => {
  it("shows name, role, status and two-factor state to a manager only", async () => {
    const a = await admin();
    const hire = await addTeamMember(db, a, { email: `${randomUUID()}@test.local`, fullName: "Listed Person", roleCode: "finance" });
    const rows = await listTeam(db, a);
    const mine = rows.find((r) => r.userId === hire.userId)!;
    expect(mine).toMatchObject({ name: "Listed Person", roleCode: "finance", status: "active", twoFactor: false, mustChangePassword: true });
    const sales = await makeEmployee("sales_lettings");
    await expect(listTeam(db, { userId: sales.id })).rejects.toBeInstanceOf(PermissionDenied);
  });

  it("never lists customers", async () => {
    const a = await admin();
    const [c] = await db.insert(users).values({ email: `${randomUUID()}@test.local`, passwordHash: await hashPassword(PASSWORD), kind: "customer" }).returning();
    const rows = await listTeam(db, a);
    expect(rows.find((r) => r.userId === c.id)).toBeUndefined();
  });
});

describe("changing a role", () => {
  it("moves the person, and the audit log keeps the old and new role", async () => {
    const a = await admin();
    const { userId } = await addTeamMember(db, a, { email: `${randomUUID()}@test.local`, fullName: "Mover", roleCode: "marketing" });
    await changeRole(db, a, userId, "finance");
    const [e] = await db.select({ code: roles.code }).from(employees).innerJoin(roles, eq(roles.id, employees.roleId)).where(eq(employees.userId, userId));
    expect(e.code).toBe("finance");
    const row = await lastAudit("employee.role_changed", userId);
    expect(row.before).toMatchObject({ role: "marketing" });
    expect(row.after).toMatchObject({ role: "finance" });
  });

  it("also moves the person's department", async () => {
    const a = await admin();
    const { userId } = await addTeamMember(db, a, { email: `${randomUUID()}@test.local`, fullName: "Mover", roleCode: "marketing" });
    await changeRole(db, a, userId, "finance");
    const [d] = await db.select({ code: departments.code }).from(employees).innerJoin(departments, eq(departments.id, employees.departmentId)).where(eq(employees.userId, userId));
    expect(d.code).toBe("finance");
  });

  it("refuses your own role, a role you could not hand out, and a non-manager", async () => {
    const a = await admin();
    await expect(changeRole(db, a, a.userId, "marketing")).rejects.toThrow("You cannot change your own role.");
    const manager = await staffManagerOnly();
    const target = await makeEmployee("marketing");
    await expect(changeRole(db, manager, target.id, "super_admin")).rejects.toBeInstanceOf(TeamError);
    const sales = await makeEmployee("sales_lettings");
    await expect(changeRole(db, { userId: sales.id }, target.id, "finance")).rejects.toBeInstanceOf(PermissionDenied);
  });

  it("will not take the last active Super Administrator out of that role", async () => {
    const a = await admin();
    const manager = await allPowersManager();
    await withOnlySuperAdmin(a.userId, async () => {
      await expect(changeRole(db, manager, a.userId, "marketing")).rejects.toThrow("There must always be one active Super Administrator.");
    });
  });

  it("will not let someone manage a person who holds more powers than they do", async () => {
    const limited = await staffManagerOnly();
    const boss = await admin();
    await expect(changeRole(db, limited, boss.userId, "marketing")).rejects.toThrow("You cannot manage someone with more powers than you.");
    await expect(issueTemporaryPassword(db, limited, boss.userId)).rejects.toThrow("You cannot manage someone with more powers than you.");
    await expect(setEmployeeStatus(db, limited, boss.userId, "suspended")).rejects.toThrow("You cannot manage someone with more powers than you.");
  });

  it("lets a Super Administrator step down when another is active", async () => {
    const a = await admin();
    const b = await admin();
    await changeRole(db, a, b.userId, "general_management");
    const [e] = await db.select({ code: roles.code }).from(employees).innerJoin(roles, eq(roles.id, employees.roleId)).where(eq(employees.userId, b.userId));
    expect(e.code).toBe("general_management");
  });
});

describe("suspending and reactivating", () => {
  it("suspending ends the person's sessions at once and reactivating lets them back in", async () => {
    const a = await admin();
    const { userId, temporaryPassword } = await addTeamMember(db, a, { email: `${randomUUID()}@test.local`, fullName: "Leaver", roleCode: "marketing" });
    await createSession(db, userId);
    await setEmployeeStatus(db, a, userId, "suspended");
    const open = await db.select().from(sessions).where(eq(sessions.userId, userId));
    expect(open.every((s) => s.revokedAt)).toBe(true);
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    expect((await checkCredentials(db, { email: u.email, password: temporaryPassword, expectKind: "employee" })).ok).toBe(false);
    await setEmployeeStatus(db, a, userId, "active");
    expect((await checkCredentials(db, { email: u.email, password: temporaryPassword, expectKind: "employee" })).ok).toBe(true);
  });

  it("will not suspend or deactivate the last active Super Administrator", async () => {
    const a = await admin();
    const manager = await allPowersManager();
    await withOnlySuperAdmin(a.userId, async () => {
      await expect(setEmployeeStatus(db, manager, a.userId, "suspended")).rejects.toThrow("There must always be one active Super Administrator.");
      await expect(setEmployeeStatus(db, manager, a.userId, "deactivated")).rejects.toThrow("There must always be one active Super Administrator.");
      const [still] = await db.select().from(users).where(eq(users.id, a.userId));
      expect(still.status).toBe("active");
    });
  });

  it("refuses to touch a customer account", async () => {
    const a = await admin();
    const [c] = await db.insert(users).values({ email: `${randomUUID()}@test.local`, passwordHash: await hashPassword(PASSWORD), kind: "customer" }).returning();
    await expect(setEmployeeStatus(db, a, c.id, "suspended")).rejects.toThrow("That is not a staff account.");
    const [after] = await db.select().from(users).where(eq(users.id, c.id));
    expect(after.status).toBe("active");
  });
});

describe("a new temporary password", () => {
  it("replaces the old password, ends sessions, clears a lock and forces a change", async () => {
    const a = await admin();
    const { userId, temporaryPassword: first } = await addTeamMember(db, a, { email: `${randomUUID()}@test.local`, fullName: "Forgetful", roleCode: "marketing" });
    await createSession(db, userId);
    await db.update(users).set({ failedLogins: 5, lockedUntil: new Date(Date.now() + 600_000), mustChangePassword: false }).where(eq(users.id, userId));
    const { temporaryPassword } = await issueTemporaryPassword(db, a, userId);
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    expect(u.mustChangePassword).toBe(true);
    expect(u.lockedUntil).toBeNull();
    expect(u.failedLogins).toBe(0);
    expect((await db.select().from(sessions).where(eq(sessions.userId, userId))).every((s) => s.revokedAt)).toBe(true);
    expect((await checkCredentials(db, { email: u.email, password: first, expectKind: "employee" })).ok).toBe(false);
    expect((await checkCredentials(db, { email: u.email, password: temporaryPassword, expectKind: "employee" })).ok).toBe(true);
    const row = await lastAudit("auth.temporary_password_issued", userId);
    expect(row.actorUserId).toBe(a.userId);
    expect(JSON.stringify(row)).not.toContain(temporaryPassword);
  });

  it("is refused for yourself, for a customer and for a non-manager", async () => {
    const a = await admin();
    await expect(issueTemporaryPassword(db, a, a.userId)).rejects.toThrow("Change your own password from your security page.");
    const [c] = await db.insert(users).values({ email: `${randomUUID()}@test.local`, passwordHash: await hashPassword(PASSWORD), kind: "customer" }).returning();
    await expect(issueTemporaryPassword(db, a, c.id)).rejects.toThrow("That is not a staff account.");
    const sales = await makeEmployee("sales_lettings");
    const target = await makeEmployee("marketing");
    await expect(issueTemporaryPassword(db, { userId: sales.id }, target.id)).rejects.toBeInstanceOf(PermissionDenied);
  });
});

describe("changing your own password", () => {
  const NEW = "a brand new passphrase 2026";

  it("needs the current password, and wrong tries are counted", async () => {
    const u = await makeEmployee("marketing");
    const wrong = await changeOwnPassword(db, u.id, { current: "not it at all, sorry", next: NEW });
    expect(wrong).toEqual({ ok: false, message: "Your current password is not correct." });
    const [after] = await db.select().from(users).where(eq(users.id, u.id));
    expect(after.passwordHash).toBe(u.passwordHash);
  });

  it("stops guessing after five wrong current passwords", async () => {
    const u = await makeEmployee("marketing");
    for (let i = 0; i < 5; i++) await changeOwnPassword(db, u.id, { current: `wrong guess number ${i} here`, next: NEW });
    const blocked = await changeOwnPassword(db, u.id, { current: PASSWORD, next: NEW });
    expect(blocked.ok).toBe(false);
    expect((blocked as { message: string }).message).toMatch(/too many/i);
  });

  it("refuses a weak password and the same password again", async () => {
    const u = await makeEmployee("marketing");
    expect(await changeOwnPassword(db, u.id, { current: PASSWORD, next: "short" })).toMatchObject({ ok: false });
    expect(await changeOwnPassword(db, u.id, { current: PASSWORD, next: PASSWORD })).toEqual({ ok: false, message: "Choose a password you have not just used." });
  });

  it("sets the new password, clears the forced-change flag, ends old sessions and audits it", async () => {
    const a = await admin();
    const { userId, temporaryPassword } = await addTeamMember(db, a, { email: `${randomUUID()}@test.local`, fullName: "Starter", roleCode: "marketing" });
    await createSession(db, userId);
    const result = await changeOwnPassword(db, userId, { current: temporaryPassword, next: NEW }, "203.0.113.9");
    expect(result).toEqual({ ok: true });
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    expect(u.mustChangePassword).toBe(false);
    expect((await db.select().from(sessions).where(eq(sessions.userId, userId))).every((s) => s.revokedAt)).toBe(true);
    expect((await checkCredentials(db, { email: u.email, password: NEW, expectKind: "employee" })).ok).toBe(true);
    expect((await checkCredentials(db, { email: u.email, password: temporaryPassword, expectKind: "employee" })).ok).toBe(false);
    const row = await lastAudit("auth.password_changed", userId);
    expect(row.actorUserId).toBe(userId);
    expect(JSON.stringify(row)).not.toContain(NEW);
  });
});

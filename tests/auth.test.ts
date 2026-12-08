import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { GENERIC_LOGIN_ERROR, login } from "@/lib/auth/login";
import { getSession, revokeSession } from "@/lib/auth/session";
import { setEmployeeStatus } from "@/lib/rbac/access";
import { makeEmployee, PASSWORD } from "./helpers";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";

describe("login", () => {
  it("accepts the right password and issues a working session", async () => {
    const u = await makeEmployee("marketing");
    const r = await login(db, { email: u.email, password: PASSWORD });
    expect(r.ok).toBe(true);
    if (r.ok) expect(await getSession(db, r.token)).toEqual({ userId: u.id });
  });

  it("matches email regardless of letter case", async () => {
    const u = await makeEmployee("marketing");
    expect((await login(db, { email: u.email.toUpperCase(), password: PASSWORD })).ok).toBe(true);
  });

  it("gives the same message for a wrong password and an unknown email", async () => {
    const u = await makeEmployee("marketing");
    const wrong = await login(db, { email: u.email, password: "not the password at all" });
    const unknown = await login(db, { email: "nobody@test.local", password: PASSWORD });
    expect(wrong).toEqual({ ok: false, message: GENERIC_LOGIN_ERROR });
    expect(unknown).toEqual({ ok: false, message: GENERIC_LOGIN_ERROR });
  });

  it("locks the account after five failures, even for the right password", async () => {
    const u = await makeEmployee("marketing");
    for (let i = 0; i < 5; i++) await login(db, { email: u.email, password: "wrong wrong wrong" });
    expect((await login(db, { email: u.email, password: PASSWORD })).ok).toBe(false);
  });

  it("refuses a suspended account with the generic message", async () => {
    const admin = await makeEmployee("super_admin");
    const u = await makeEmployee("marketing");
    await setEmployeeStatus(db, { userId: admin.id }, u.id, "suspended");
    expect(await login(db, { email: u.email, password: PASSWORD })).toEqual({ ok: false, message: GENERIC_LOGIN_ERROR });
  });
});

describe("sessions", () => {
  it("rejects a revoked session", async () => {
    const u = await makeEmployee("marketing");
    const r = await login(db, { email: u.email, password: PASSWORD });
    if (!r.ok) throw new Error("login failed");
    await revokeSession(db, r.token);
    expect(await getSession(db, r.token)).toBeNull();
  });

  it("stops a live session at once when the user is suspended", async () => {
    const admin = await makeEmployee("super_admin");
    const u = await makeEmployee("marketing");
    const r = await login(db, { email: u.email, password: PASSWORD });
    if (!r.ok) throw new Error("login failed");
    await db.update(users).set({ status: "suspended" }).where(eq(users.id, u.id));
    expect(await getSession(db, r.token)).toBeNull();
    void admin;
  });

  it("does not accept a made-up token", async () => {
    expect(await getSession(db, "not-a-real-token")).toBeNull();
  });
});

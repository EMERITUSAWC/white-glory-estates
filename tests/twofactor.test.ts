import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { auditLog, sessions, userRecoveryCodes, userTotp } from "@/db/schema";
import { decryptSecret, encryptSecret } from "@/lib/auth/secretbox";
import { readChallenge, signChallenge } from "@/lib/auth/challenge";
import { base32Decode, totpCode, totpStep } from "@/lib/auth/totp";
import {
  beginSetup,
  completeSecondFactor,
  confirmSetup,
  isEnabled,
  regenerateRecoveryCodes,
  resetTwoFactor,
  staffSignIn,
  twoFactorPolicy,
  verifySecondFactor,
} from "@/lib/auth/twofactor";
import { getSession } from "@/lib/auth/session";
import { PermissionDenied } from "@/lib/rbac/access";
import { makeEmployee, PASSWORD } from "./helpers";

const ENV = { APP_SECRET: "a-long-test-secret-for-two-factor-tests" } as unknown as NodeJS.ProcessEnv;
const NOW = 1_800_000_000_000;

async function enrolled(role = "marketing") {
  const u = await makeEmployee(role);
  const setup = await beginSetup(db, { userId: u.id }, "tester@test.local", ENV);
  const secret = base32Decode(setup.secret);
  const done = await confirmSetup(db, { userId: u.id }, totpCode(secret, NOW), { now: NOW, env: ENV });
  if (!done.ok) throw new Error("setup should have worked");
  return { u, secret, recoveryCodes: done.recoveryCodes };
}

describe("secret box", () => {
  it("round trips a secret and never stores it in the clear", () => {
    const plain = Buffer.from("twenty byte secret!!");
    const boxed = encryptSecret(plain, ENV);
    expect(boxed).not.toContain(plain.toString("base64url"));
    expect(decryptSecret(boxed, ENV).equals(plain)).toBe(true);
  });
  it("refuses a tampered box and a different key", () => {
    const boxed = encryptSecret(Buffer.from("abc"), ENV);
    const flipped = boxed.slice(0, -2) + (boxed.endsWith("AA") ? "BB" : "AA");
    expect(() => decryptSecret(flipped, ENV)).toThrow();
    expect(() => decryptSecret(boxed, { APP_SECRET: "another-secret-entirely-different" } as unknown as NodeJS.ProcessEnv)).toThrow();
  });
  it("refuses to run in production without APP_SECRET", () => {
    expect(() => encryptSecret(Buffer.from("x"), { NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv)).toThrow(/APP_SECRET/);
  });
});

describe("sign-in challenge", () => {
  it("is readable for five minutes and then expires", () => {
    const t = signChallenge("user-1", NOW, ENV);
    expect(readChallenge(t, NOW + 4 * 60_000, ENV)).toEqual({ userId: "user-1" });
    expect(readChallenge(t, NOW + 5 * 60_000 + 1, ENV)).toBeNull();
  });
  it("rejects a changed token and one signed with another secret", () => {
    const t = signChallenge("user-1", NOW, ENV);
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "user-2", e: NOW + 60_000 })).toString("base64url");
    expect(readChallenge(`${forged}.${sig}`, NOW, ENV)).toBeNull();
    expect(readChallenge(`${body}.x${sig}`, NOW, ENV)).toBeNull();
    expect(readChallenge(t, NOW, { APP_SECRET: "other-secret-that-is-long-enough" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(readChallenge("garbage", NOW, ENV)).toBeNull();
  });
});

describe("policy", () => {
  it("defaults to required in production and optional elsewhere, and can be set", () => {
    expect(twoFactorPolicy({ NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv)).toBe("required");
    expect(twoFactorPolicy({ NODE_ENV: "development" } as unknown as NodeJS.ProcessEnv)).toBe("optional");
    expect(twoFactorPolicy({ NODE_ENV: "production", STAFF_2FA: "off" } as unknown as NodeJS.ProcessEnv)).toBe("off");
    expect(twoFactorPolicy({ STAFF_2FA: "nonsense" } as unknown as NodeJS.ProcessEnv)).toBe("optional");
  });
});

describe("setup", () => {
  it("keeps the secret encrypted and does not switch on until a correct code is given", async () => {
    const u = await makeEmployee("marketing");
    const setup = await beginSetup(db, { userId: u.id }, "x@test.local", ENV);
    expect(setup.uri).toContain(`secret=${setup.secret}`);
    const [row] = await db.select().from(userTotp).where(eq(userTotp.userId, u.id));
    expect(row.secretEnc).not.toContain(setup.secret);
    expect(row.enabledAt).toBeNull();
    expect(await isEnabled(db, u.id)).toBe(false);

    const wrong = await confirmSetup(db, { userId: u.id }, "000000", { now: NOW, env: ENV });
    expect(wrong.ok).toBe(false);
    expect(await isEnabled(db, u.id)).toBe(false);
  });

  it("switches on with a right code and returns ten single-use recovery codes, stored only as hashes", async () => {
    const { u, recoveryCodes } = await enrolled();
    expect(await isEnabled(db, u.id)).toBe(true);
    expect(recoveryCodes).toHaveLength(10);
    expect(new Set(recoveryCodes).size).toBe(10);
    const stored = await db.select().from(userRecoveryCodes).where(eq(userRecoveryCodes.userId, u.id));
    expect(stored).toHaveLength(10);
    for (const c of recoveryCodes) expect(stored.some((s) => s.codeHash.includes(c))).toBe(false);
  });

  it("refuses to start again once it is switched on", async () => {
    const { u } = await enrolled();
    await expect(beginSetup(db, { userId: u.id }, "x@test.local", ENV)).rejects.toThrow(/already/i);
  });
});

describe("second factor check", () => {
  it("accepts a current code once, and refuses the same code again", async () => {
    const { u, secret } = await enrolled();
    const later = NOW + 60_000;
    const code = totpCode(secret, later);
    expect((await verifySecondFactor(db, u.id, code, { now: later, env: ENV })).ok).toBe(true);
    const again = await verifySecondFactor(db, u.id, code, { now: later, env: ENV });
    expect(again.ok).toBe(false);
  });

  it("the setup code cannot be reused straight after setup", async () => {
    const { u, secret } = await enrolled();
    expect((await verifySecondFactor(db, u.id, totpCode(secret, NOW), { now: NOW, env: ENV })).ok).toBe(false);
  });

  it("accepts each recovery code once, in any letter case", async () => {
    const { u, recoveryCodes } = await enrolled();
    const r1 = await verifySecondFactor(db, u.id, recoveryCodes[0].toUpperCase(), { now: NOW, env: ENV });
    expect(r1).toEqual({ ok: true, usedRecoveryCode: true });
    expect((await verifySecondFactor(db, u.id, recoveryCodes[0], { now: NOW, env: ENV })).ok).toBe(false);
    expect((await verifySecondFactor(db, u.id, recoveryCodes[1], { now: NOW, env: ENV })).ok).toBe(true);
  });

  it("stops guessing after five attempts, even if the sixth is right", async () => {
    const { u, secret } = await enrolled();
    for (let i = 0; i < 5; i++) await verifySecondFactor(db, u.id, "111111", { now: NOW + 60_000, env: ENV });
    const sixth = await verifySecondFactor(db, u.id, totpCode(secret, NOW + 60_000), { now: NOW + 60_000, env: ENV });
    expect(sixth.ok).toBe(false);
  });

  it("writes an audit row for failures and successes", async () => {
    const { u, secret } = await enrolled();
    await verifySecondFactor(db, u.id, "222222", { now: NOW + 60_000, env: ENV });
    await verifySecondFactor(db, u.id, totpCode(secret, NOW + 60_000), { now: NOW + 60_000, env: ENV });
    const rows = await db.select().from(auditLog).where(eq(auditLog.actorUserId, u.id));
    const outcomes = rows.filter((r) => r.action === "auth.second_factor").map((r) => r.outcome);
    expect(outcomes).toContain("failed");
    expect(outcomes).toContain("ok");
  });
});

describe("staff sign in", () => {
  it("gives a session straight away when the person has no second factor", async () => {
    const u = await makeEmployee("marketing");
    const r = await staffSignIn(db, { email: u.email, password: PASSWORD });
    expect(r.ok && r.step).toBe("session");
    if (r.ok && r.step === "session") expect(await getSession(db, r.token, "employee")).toEqual({ userId: u.id });
  });

  it("holds back the session until the second factor is given", async () => {
    const { u, secret } = await enrolled();
    const before = (await db.select().from(sessions).where(eq(sessions.userId, u.id))).length;
    const r = await staffSignIn(db, { email: u.email, password: PASSWORD });
    expect(r).toEqual({ ok: true, step: "second_factor", userId: u.id });
    expect((await db.select().from(sessions).where(eq(sessions.userId, u.id))).length).toBe(before);

    const wrong = await completeSecondFactor(db, u.id, "123456", { now: NOW + 120_000, env: ENV });
    expect(wrong.ok).toBe(false);
    const right = await completeSecondFactor(db, u.id, totpCode(secret, NOW + 120_000), { now: NOW + 120_000, env: ENV });
    expect(right.ok).toBe(true);
    if (right.ok) expect(await getSession(db, right.token, "employee")).toEqual({ userId: u.id });
  });

  it("does not reveal anything when the password is wrong", async () => {
    const { u } = await enrolled();
    const r = await staffSignIn(db, { email: u.email, password: "wrong wrong wrong" });
    expect(r.ok).toBe(false);
  });
});

describe("recovery codes", () => {
  it("are replaced only with a valid code, and the old ones stop working", async () => {
    const { u, secret, recoveryCodes } = await enrolled();
    const refused = await regenerateRecoveryCodes(db, { userId: u.id }, "000000", { now: NOW + 90_000, env: ENV });
    expect(refused.ok).toBe(false);
    const fresh = await regenerateRecoveryCodes(db, { userId: u.id }, totpCode(secret, NOW + 120_000), { now: NOW + 120_000, env: ENV });
    expect(fresh.ok).toBe(true);
    if (fresh.ok) {
      expect(fresh.recoveryCodes).toHaveLength(10);
      expect((await verifySecondFactor(db, u.id, recoveryCodes[0], { now: NOW + 150_000, env: ENV })).ok).toBe(false);
      expect((await verifySecondFactor(db, u.id, fresh.recoveryCodes[0], { now: NOW + 150_000, env: ENV })).ok).toBe(true);
    }
  });
});

describe("reset", () => {
  it("lets general management reset a colleague, ends their sessions and records it", async () => {
    const { u } = await enrolled();
    const login = await staffSignIn(db, { email: u.email, password: PASSWORD });
    expect(login.ok).toBe(true);
    const boss = await makeEmployee("super_admin");
    await resetTwoFactor(db, { userId: boss.id }, u.id);
    expect(await isEnabled(db, u.id)).toBe(false);
    expect(await db.select().from(userRecoveryCodes).where(eq(userRecoveryCodes.userId, u.id))).toHaveLength(0);
    const rows = await db.select().from(auditLog).where(eq(auditLog.actorUserId, boss.id));
    expect(rows.some((r) => r.action === "auth.second_factor_reset" && r.entityId === u.id)).toBe(true);
  });

  it("is refused for a role without employee.manage", async () => {
    const { u } = await enrolled();
    const other = await makeEmployee("marketing");
    await expect(resetTwoFactor(db, { userId: other.id }, u.id)).rejects.toBeInstanceOf(PermissionDenied);
    expect(await isEnabled(db, u.id)).toBe(true);
  });

  it("cannot be used to reset your own, because that would skip the check", async () => {
    const boss = await makeEmployee("super_admin");
    await expect(resetTwoFactor(db, { userId: boss.id }, boss.id)).rejects.toThrow(/own/i);
  });
});

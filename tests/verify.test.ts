import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { emailVerificationTokens, notifications, users } from "@/db/schema";
import { closeAccount, registerCustomer } from "@/lib/customer/service";
import { confirmEmailToken, sendEmailConfirmation } from "@/lib/customer/verify";
import { PASSWORD } from "./helpers";

let n = 0;
const ip = () => `10.13.${Math.floor(++n / 250)}.${n % 250}`;
const mail = () => `verify-${Date.now()}-${++n}@example.com`;
const signUp = async (email: string) => (await registerCustomer(db, { name: "Efua Annan", email, phone: "", password: PASSWORD, consent: true } as never, { ip: ip() })).userId;

async function tokenFor(email: string) {
  const rows = await db.select({ body: notifications.body }).from(notifications).where(and(eq(notifications.toAddress, email), eq(notifications.template, "email.confirm")));
  const token = rows.at(-1)?.body.match(/\/account\/confirm\/([A-Za-z0-9_-]+)/)?.[1];
  if (!token) throw new Error("no confirmation link queued");
  return token;
}

describe("confirming a customer's email", () => {
  it("sign-up queues a confirmation link, marked sensitive", async () => {
    const e = mail();
    await signUp(e);
    const [m] = await db.select().from(notifications).where(and(eq(notifications.toAddress, e), eq(notifications.template, "email.confirm")));
    expect(m.sensitive).toBe(true);
  });
  it("the link confirms the address once", async () => {
    const e = mail();
    const id = await signUp(e);
    const token = await tokenFor(e);
    expect(await confirmEmailToken(db, token)).toBe(true);
    const [u] = await db.select().from(users).where(eq(users.id, id));
    expect(u.emailVerifiedAt).not.toBeNull();
    expect(await confirmEmailToken(db, token)).toBe(false);
  });
  it("sends nothing more once confirmed", async () => {
    const e = mail();
    const id = await signUp(e);
    await confirmEmailToken(db, await tokenFor(e));
    expect(await sendEmailConfirmation(db, id)).toBe(false);
  });
  it("an expired or made-up link does nothing", async () => {
    const e = mail();
    const id = await signUp(e);
    const token = "an-expired-confirmation-token-that-is-long-enough";
    await db.insert(emailVerificationTokens).values({ userId: id, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() - 1000) });
    expect(await confirmEmailToken(db, token)).toBe(false);
    expect(await confirmEmailToken(db, "made-up")).toBe(false);
  });
  it("is limited to 3 links an hour per account", async () => {
    const e = mail();
    const id = await signUp(e); // the first link
    expect(await sendEmailConfirmation(db, id)).toBe(true);
    expect(await sendEmailConfirmation(db, id)).toBe(true);
    expect(await sendEmailConfirmation(db, id)).toBe(false);
  });
  it("a closed account gets nothing, and its old link no longer confirms", async () => {
    const e = mail();
    const id = await signUp(e);
    const token = await tokenFor(e);
    await closeAccount(db, id, PASSWORD);
    expect(await sendEmailConfirmation(db, id)).toBe(false);
    expect(await confirmEmailToken(db, token)).toBe(false);
  });
});

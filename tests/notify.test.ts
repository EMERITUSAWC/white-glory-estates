import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { enquiries, notifications, passwordResetTokens, sessions, users } from "@/db/schema";
import { MAX_ATTEMPTS, REDACTED_BODY } from "@/lib/notify/constants";
import { cancelNotification, enqueue, processOutbox } from "@/lib/notify/outbox";
import { HubtelSms, LogProvider, MetaWhatsApp, ResendEmail, TwilioSms, channelLive, providersFromEnv, toPlainSms, type Provider, type SendResult } from "@/lib/notify/providers";
import { passwordReset, viewingBooked } from "@/lib/notify/templates";
import { RESET_LINK_BAD, RESET_SENT, requestPasswordReset, resetLinkIsLive, resetPasswordWithToken } from "@/lib/auth/reset";
import { login } from "@/lib/auth/login";
import { createSession } from "@/lib/auth/session";
import { registerCustomer } from "@/lib/customer/service";
import { changeStatus, createProperty } from "@/lib/property/service";
import { assignEnquiry, scheduleAppointment, submitEnquiry, updateAppointment } from "@/lib/enquiry/service";
import { submitProperty } from "@/lib/submission/service";
import { addFakePhoto, makeEmployee, PASSWORD } from "./helpers";

const tag = `nt${Math.random().toString(36).slice(2, 8)}`;
let n = 0;
const ip = () => `10.11.${Math.floor(++n / 250)}.${n % 250}`;
const mail = () => `${tag}-${++n}@example.com`;

type Call = { url: string; init: RequestInit };
function fakeFetch(respond: (c: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const c = { url: String(url), init: init ?? {} };
    calls.push(c);
    return respond(c);
  }) as typeof fetch;
  return { f, calls };
}
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const msg = { id: "11111111-1111-4111-8111-111111111111", to: "+233201234567", subject: "Hi", body: "Your viewing is at 10:00. Price GH₵1,200 – thanks…" };
const headersOf = (c: Call) => new Headers(c.init.headers as HeadersInit);

describe("choosing senders from settings", () => {
  it("sends nothing by default", () => {
    expect(providersFromEnv({})).toEqual({});
    expect(channelLive("email", {})).toBe(false);
  });
  it("treats log as not live, and real providers as live", () => {
    expect(providersFromEnv({ EMAIL_PROVIDER: "log", SMS_PROVIDER: "log" }).email).toBeInstanceOf(LogProvider);
    expect(channelLive("email", { EMAIL_PROVIDER: "log" })).toBe(false);
    expect(channelLive("email", { EMAIL_PROVIDER: "resend" })).toBe(true);
  });
  it("refuses unknown names and missing or malformed keys", () => {
    expect(() => providersFromEnv({ EMAIL_PROVIDER: "postman" })).toThrow(/EMAIL_PROVIDER/);
    expect(() => providersFromEnv({ EMAIL_PROVIDER: "resend", EMAIL_FROM: "a@b.co" })).toThrow(/RESEND_API_KEY/);
    expect(() => providersFromEnv({ SMS_PROVIDER: "hubtel", HUBTEL_CLIENT_ID: "a", HUBTEL_CLIENT_SECRET: "b", HUBTEL_SENDER_ID: "White Glory Ltd" })).toThrow(/11 letters/);
    expect(() => providersFromEnv({ SMS_PROVIDER: "twilio", TWILIO_ACCOUNT_SID: "nope", TWILIO_AUTH_TOKEN: "x", TWILIO_FROM: "+15550001111" })).toThrow(/TWILIO_ACCOUNT_SID/);
    expect(() => providersFromEnv({ WHATSAPP_PROVIDER: "meta", WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_TEMPLATE: "Bad Name" })).toThrow(/WHATSAPP_TEMPLATE/);
  });
});

describe("providers", () => {
  it("Resend: posts the email with an idempotency key from the outbox id", async () => {
    const { f, calls } = fakeFetch(() => ok({ id: "re_123" }));
    const r = await new ResendEmail({ apiKey: "re_key", from: "White Glory <hi@example.com>", fetchImpl: f }).send({ ...msg, to: "ama@example.com" });
    expect(r).toEqual({ ok: true, providerMessageId: "re_123" });
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect(headersOf(calls[0]).get("Idempotency-Key")).toBe(`wg-${msg.id}`);
    expect(headersOf(calls[0]).get("Authorization")).toBe("Bearer re_key");
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ to: ["ama@example.com"], subject: "Hi", text: msg.body });
  });
  it("Resend: a busy provider is retried, a refused key is not, a bad address never leaves", async () => {
    const busy = new ResendEmail({ apiKey: "k", from: "a@b.co", fetchImpl: fakeFetch(() => new Response("", { status: 429 })).f });
    expect(await busy.send({ ...msg, to: "ama@example.com" })).toMatchObject({ ok: false, retryable: true });
    const denied = new ResendEmail({ apiKey: "k", from: "a@b.co", fetchImpl: fakeFetch(() => new Response("", { status: 401 })).f });
    expect(await denied.send({ ...msg, to: "ama@example.com" })).toMatchObject({ ok: false, code: "PROVIDER_AUTH_FAILED", retryable: false });
    const { f, calls } = fakeFetch(() => ok({ id: "x" }));
    expect(await new ResendEmail({ apiKey: "k", from: "a@b.co", fetchImpl: f }).send({ ...msg, to: "not an email" })).toMatchObject({ code: "INVALID_RECIPIENT" });
    expect(calls).toHaveLength(0);
  });
  it("a network error is retried; a timeout is an unknown outcome and is not", async () => {
    const net = new ResendEmail({ apiKey: "k", from: "a@b.co", fetchImpl: (async () => { throw new TypeError("fetch failed"); }) as typeof fetch });
    expect(await net.send({ ...msg, to: "ama@example.com" })).toMatchObject({ ok: false, retryable: true });
    const slow = new ResendEmail({ apiKey: "k", from: "a@b.co", fetchImpl: (async () => { const e = new Error("aborted"); e.name = "AbortError"; throw e; }) as typeof fetch });
    expect(await slow.send({ ...msg, to: "ama@example.com" })).toMatchObject({ ok: false, retryable: false, unknown: true });
  });
  it("Hubtel: basic auth, number without the plus, plain SMS characters", async () => {
    const { f, calls } = fakeFetch(() => ok({ status: 0, messageId: "hub-1" }));
    const r = await new HubtelSms({ clientId: "id", clientSecret: "secret", senderId: "WhiteGlory", fetchImpl: f }).send(msg);
    expect(r).toEqual({ ok: true, providerMessageId: "hub-1" });
    expect(calls[0].url).toBe("https://sms.hubtel.com/v1/messages/send");
    expect(headersOf(calls[0]).get("Authorization")).toBe(`Basic ${Buffer.from("id:secret").toString("base64")}`);
    const body = JSON.parse(String(calls[0].init.body));
    expect(body).toMatchObject({ From: "WhiteGlory", To: "233201234567" });
    expect(body.Content).toBe("Your viewing is at 10:00. Price GHS 1,200 - thanks...");
  });
  it("Hubtel: a non-zero status is never taken as sent", async () => {
    const r = await new HubtelSms({ clientId: "id", clientSecret: "s", senderId: "WG", fetchImpl: fakeFetch(() => ok({ status: 1, messageId: "" })).f }).send(msg);
    expect(r.ok).toBe(false);
  });
  it("Twilio: form body, From or MessagingServiceSid", async () => {
    const sid = `AC${"a".repeat(32)}`;
    const { f, calls } = fakeFetch(() => ok({ sid: `SM${"b".repeat(32)}`, status: "queued" }));
    await new TwilioSms({ accountSid: sid, authToken: "t", from: "+15550001111", fetchImpl: f }).send(msg);
    await new TwilioSms({ accountSid: sid, authToken: "t", from: `MG${"c".repeat(32)}`, fetchImpl: f }).send(msg);
    expect(calls[0].url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`);
    const a = new URLSearchParams(String(calls[0].init.body));
    const b = new URLSearchParams(String(calls[1].init.body));
    expect(a.get("From")).toBe("+15550001111");
    expect(b.get("MessagingServiceSid")).toBe(`MG${"c".repeat(32)}`);
    expect(a.get("To")).toBe("+233201234567");
  });
  it("WhatsApp: an approved template with the text in one variable, on one line", async () => {
    const { f, calls } = fakeFetch(() => ok({ messages: [{ id: "wamid.1" }] }));
    const wa = new MetaWhatsApp({ token: "tok", phoneNumberId: "1234567890", template: "white_glory_update", language: "en", apiVersion: "v21.0", fetchImpl: f });
    expect(await wa.send({ ...msg, body: "Line one\n\nLine    two" })).toEqual({ ok: true, providerMessageId: "wamid.1" });
    expect(calls[0].url).toBe("https://graph.facebook.com/v21.0/1234567890/messages");
    const body = JSON.parse(String(calls[0].init.body));
    expect(body).toMatchObject({ messaging_product: "whatsapp", to: "233201234567", type: "template", template: { name: "white_glory_update", language: { code: "en" } } });
    expect(body.template.components[0].parameters[0].text).toBe("Line one Line two");
    expect(await wa.send({ ...msg, body: "x".repeat(1025) })).toMatchObject({ code: "MESSAGE_TOO_LONG" });
  });
  it("plain SMS text swaps curly quotes, dashes and the cedi sign", () => {
    expect(toPlainSms("“Hi” – it’s GH₵5…")).toBe('"Hi" - it\'s GHS 5...');
  });
});

/** A sender that answers from a script and counts what it was asked to send. */
function scripted(channel: "email" | "sms" | "whatsapp", answers: SendResult[]): Provider & { sent: string[] } {
  const sent: string[] = [];
  return {
    channel,
    name: "scripted",
    sent,
    async send(m) {
      sent.push(m.id);
      return answers.length > 1 ? answers.shift()! : answers[0];
    },
  };
}

async function row(id: string) {
  const [r] = await db.select().from(notifications).where(eq(notifications.id, id));
  return r;
}
/** Makes a queued message due now, as if its wait had passed. */
const makeDue = (id: string) => db.update(notifications).set({ nextAttemptAt: new Date(Date.now() - 1000) }).where(eq(notifications.id, id));

describe("the outbox", () => {
  it("sends a due message once and records the provider id", async () => {
    const id = await enqueue(db, { channel: "sms", to: "+233201234567", message: viewingBooked({ customerName: "Ama", propertyReference: "WG-001001", when: "Mon 14 Dec" }) });
    const p = scripted("sms", [{ ok: true, providerMessageId: "p-1" }]);
    await processOutbox(db, { sms: p }, { limit: 200 });
    await processOutbox(db, { sms: p }, { limit: 200 });
    expect(p.sent.filter((x) => x === id)).toHaveLength(1);
    const r = await row(id);
    expect(r.status).toBe("sent");
    expect(r.providerMessageId).toBe("p-1");
    expect(r.sentAt).not.toBeNull();
  });
  it("removes the text of a message that held a one-time link once it is sent", async () => {
    const id = await enqueue(db, { channel: "email", to: "ama@example.com", message: passwordReset({ name: "Ama", link: "https://example.com/account/reset/abc", minutes: 60 }) });
    await processOutbox(db, { email: new LogProvider("email") }, { limit: 200 });
    const r = await row(id);
    expect(r.status).toBe("sent");
    expect(r.body).toBe(REDACTED_BODY);
  });
  it("marks a message skipped when no sender is set up for its channel", async () => {
    const id = await enqueue(db, { channel: "whatsapp", to: "+233201234567", message: viewingBooked({ customerName: "Ama", propertyReference: "WG-1", when: "today" }) });
    await processOutbox(db, {}, { limit: 200 });
    expect((await row(id)).status).toBe("skipped");
  });
  it("retries a passing problem with a growing wait, then gives up", async () => {
    const id = await enqueue(db, { channel: "sms", to: "+233201234568", message: viewingBooked({ customerName: "Kofi", propertyReference: "WG-2", when: "today" }) });
    const p = scripted("sms", [{ ok: false, code: "PROVIDER_UNAVAILABLE", retryable: true }]);
    await processOutbox(db, { sms: p }, { limit: 200 });
    let r = await row(id);
    expect(r.status).toBe("queued");
    expect(r.attempts).toBe(1);
    expect(r.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 30_000);
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      await makeDue(id);
      await processOutbox(db, { sms: p }, { limit: 200 });
    }
    r = await row(id);
    expect(r.status).toBe("failed");
    expect(r.attempts).toBe(MAX_ATTEMPTS);
    expect(r.lastError).toBe("PROVIDER_UNAVAILABLE");
  });
  it("never retries an unknown outcome, so a message is not sent twice", async () => {
    const id = await enqueue(db, { channel: "sms", to: "+233201234569", message: viewingBooked({ customerName: "Kofi", propertyReference: "WG-3", when: "today" }) });
    await processOutbox(db, { sms: scripted("sms", [{ ok: false, code: "PROVIDER_TIMEOUT", retryable: false, unknown: true }]) }, { limit: 200 });
    expect((await row(id)).status).toBe("failed");
  });
  it("two senders running at the same time never send the same message", async () => {
    const ids = await Promise.all(Array.from({ length: 12 }, (_, i) => enqueue(db, { channel: "sms", to: `+2332012300${10 + i}`, message: viewingBooked({ customerName: "Esi", propertyReference: "WG-4", when: "today" }) })));
    const p = scripted("sms", [{ ok: true, providerMessageId: null }]);
    await Promise.all([processOutbox(db, { sms: p }, { limit: 200 }), processOutbox(db, { sms: p }, { limit: 200 }), processOutbox(db, { sms: p }, { limit: 200 })]);
    for (const id of ids) expect(p.sent.filter((x) => x === id)).toHaveLength(1);
  });
  it("can cancel a waiting message, but not one already sent", async () => {
    const waiting = await enqueue(db, { channel: "sms", to: "+233201239999", message: viewingBooked({ customerName: "Yaw", propertyReference: "WG-5", when: "today" }) });
    await db.update(notifications).set({ nextAttemptAt: new Date(Date.now() + 3600_000) }).where(eq(notifications.id, waiting));
    expect(await cancelNotification(db, waiting)).toBe(true);
    expect((await row(waiting)).status).toBe("cancelled");
    const sent = await enqueue(db, { channel: "sms", to: "+233201239998", message: viewingBooked({ customerName: "Yaw", propertyReference: "WG-6", when: "today" }) });
    await processOutbox(db, { sms: new LogProvider("sms") }, { limit: 200 });
    expect(await cancelNotification(db, sent)).toBe(false);
  });
  it("the database keeps the record: no deleting, no rewriting who or what", async () => {
    const id = await enqueue(db, { channel: "sms", to: "+233201239997", message: viewingBooked({ customerName: "Abena", propertyReference: "WG-7", when: "today" }) });
    await expect(db.delete(notifications).where(eq(notifications.id, id))).rejects.toThrow();
    await expect(db.update(notifications).set({ toAddress: "+233200000000" }).where(eq(notifications.id, id))).rejects.toThrow();
    await expect(db.update(notifications).set({ body: "something else" }).where(eq(notifications.id, id))).rejects.toThrow();
  });
});

describe("forgot password", () => {
  let customerEmail: string;
  let customerId: string;

  beforeAll(async () => {
    customerEmail = mail();
    customerId = (await registerCustomer(db, { name: "Abena Owusu", email: customerEmail, phone: "", password: PASSWORD, consent: true } as never, { ip: ip() })).userId;
  });

  /** The link is only in the queued email, so the test reads it from there, as a person would from their inbox. */
  async function linkFor(email: string) {
    const [m] = await db
      .select({ body: notifications.body })
      .from(notifications)
      .where(and(eq(notifications.toAddress, email), eq(notifications.template, "password.reset"), eq(notifications.status, "queued")))
      .orderBy(sql`${notifications.createdAt} desc`)
      .limit(1);
    const token = m?.body.match(/\/reset\/([A-Za-z0-9_-]+)/)?.[1];
    if (!token) throw new Error("no reset link queued");
    return token;
  }

  it("gives the same answer for an unknown email and queues nothing", async () => {
    const nobody = mail();
    expect(await requestPasswordReset(db, { email: nobody, kind: "customer", ip: ip() })).toBe(RESET_SENT);
    const rows = await db.select().from(notifications).where(eq(notifications.toAddress, nobody));
    expect(rows).toHaveLength(0);
  });
  it("sends a one-hour link to a real account, marked as sensitive", async () => {
    expect(await requestPasswordReset(db, { email: customerEmail.toUpperCase(), kind: "customer", ip: ip() })).toBe(RESET_SENT);
    const token = await linkFor(customerEmail);
    expect(await resetLinkIsLive(db, token, "customer")).toBe(true);
    const [m] = await db.select().from(notifications).where(and(eq(notifications.toAddress, customerEmail), eq(notifications.template, "password.reset")));
    expect(m.sensitive).toBe(true);
    expect(m.userId).toBe(customerId);
  });
  it("a customer link does not work at the staff door, and the other way round", async () => {
    const token = await linkFor(customerEmail);
    expect(await resetLinkIsLive(db, token, "employee")).toBe(false);
    await expect(resetPasswordWithToken(db, { token, kind: "employee", password: "a brand new long password" })).rejects.toThrow(RESET_LINK_BAD);
    const staff = await makeEmployee("sales_lettings");
    expect(await requestPasswordReset(db, { email: staff.email, kind: "customer", ip: ip() })).toBe(RESET_SENT);
    expect(await db.select().from(passwordResetTokens).where(eq(passwordResetTokens.userId, staff.id))).toHaveLength(0);
  });
  it("sets the new password once, signs out every device and says so by email", async () => {
    const s = await createSession(db, customerId);
    const token = await linkFor(customerEmail);
    await expect(resetPasswordWithToken(db, { token, kind: "customer", password: "short" })).rejects.toThrow(/12 characters/);
    await resetPasswordWithToken(db, { token, kind: "customer", password: "a brand new long password", ip: ip() });
    const [revoked] = await db.select().from(sessions).where(eq(sessions.tokenHash, createHash("sha256").update(s.token).digest("hex")));
    expect(revoked.revokedAt).not.toBeNull();
    expect((await login(db, { email: customerEmail, password: "a brand new long password", expectKind: "customer" })).ok).toBe(true);
    expect((await login(db, { email: customerEmail, password: PASSWORD, expectKind: "customer" })).ok).toBe(false);
    await expect(resetPasswordWithToken(db, { token, kind: "customer", password: "yet another long password" })).rejects.toThrow(RESET_LINK_BAD);
    const changed = await db.select().from(notifications).where(and(eq(notifications.toAddress, customerEmail), eq(notifications.template, "password.changed")));
    expect(changed).toHaveLength(1);
  });
  it("an expired link does not work", async () => {
    const token = "expired-token-expired-token-expired-token-x";
    await db.insert(passwordResetTokens).values({ userId: customerId, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() - 60_000) });
    expect(await resetLinkIsLive(db, token, "customer")).toBe(false);
    await expect(resetPasswordWithToken(db, { token, kind: "customer", password: "a brand new long password" })).rejects.toThrow(RESET_LINK_BAD);
  });
  it("a link opened twice at the same moment works only once", async () => {
    await requestPasswordReset(db, { email: customerEmail, kind: "customer", ip: ip() });
    const token = await linkFor(customerEmail);
    const results = await Promise.allSettled([
      resetPasswordWithToken(db, { token, kind: "customer", password: "first parallel long password" }),
      resetPasswordWithToken(db, { token, kind: "customer", password: "second parallel long password" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
  it("is limited per email, so nobody can flood an inbox", async () => {
    const e = mail();
    await registerCustomer(db, { name: "Kwame Asare", email: e, phone: "", password: PASSWORD, consent: true } as never, { ip: ip() });
    for (let i = 0; i < 5; i++) await requestPasswordReset(db, { email: e, kind: "customer", ip: ip() });
    const rows = await db.select().from(notifications).where(and(eq(notifications.toAddress, e), eq(notifications.template, "password.reset")));
    expect(rows).toHaveLength(3);
  });
  it("does nothing for a suspended account", async () => {
    const staff = await makeEmployee("sales_lettings");
    await db.update(users).set({ status: "suspended" }).where(eq(users.id, staff.id));
    await requestPasswordReset(db, { email: staff.email, kind: "employee", ip: ip() });
    expect(await db.select().from(passwordResetTokens).where(eq(passwordResetTokens.userId, staff.id))).toHaveLength(0);
  });
});

describe("messages from everyday work", () => {
  let admin: { userId: string };
  let agent: { id: string; email: string };
  let other: { id: string; email: string };
  let live: { id: string; reference: string };

  beforeAll(async () => {
    admin = { userId: (await makeEmployee("super_admin")).id };
    agent = await makeEmployee("sales_lettings");
    other = await makeEmployee("sales_lettings");
    const p = await createProperty(db, admin, {
      title: `${tag} flat in Osu`,
      description: `A two bedroom flat near Oxford Street with parking and a backup generator. ${tag}`,
      category: "residential",
      propertyType: "apartment",
      listingType: "rent",
      priceMinor: 900_000,
      rentPeriod: "month",
      region: "Greater Accra",
      city: "Accra",
      agentUserId: agent.id,
    } as Parameters<typeof createProperty>[2]);
    await addFakePhoto(p.id, admin.userId);
    await changeStatus(db, admin, p.id, { to: "available" });
    live = p;
  });

  const enquiryMessages = async (reference: string) => {
    const [e] = await db.select({ id: enquiries.id }).from(enquiries).where(eq(enquiries.reference, reference));
    return db.select().from(notifications).where(and(eq(notifications.entityType, "enquiry"), eq(notifications.entityId, e.id)));
  };

  it("a new enquiry alerts the agent with a link only, and sends the customer a receipt", async () => {
    const r = await submitEnquiry(db, { propertyId: live.id, name: "Kofi Boateng", phone: "0559990001", email: "kofi@example.com", message: "Private: I am relocating from Kumasi.", preferredContact: "phone", consent: true }, { ip: ip() });
    const rows = await enquiryMessages(r.reference);
    const toAgent = rows.find((m) => m.toAddress === agent.email)!;
    expect(toAgent.template).toBe("enquiry.new_for_agent");
    expect(toAgent.body).toContain("/staff/enquiries/");
    expect(toAgent.body).not.toContain("0559990001");
    expect(toAgent.body).not.toContain("relocating");
    expect(rows.find((m) => m.toAddress === "kofi@example.com")?.template).toBe("enquiry.receipt");
  });
  it("a repeat message on an open enquiry sends nothing new", async () => {
    const f = { propertyId: live.id, name: "Esi Mensah", phone: "0559990002", email: "", message: "", preferredContact: "phone" as const, consent: true as const };
    const r = await submitEnquiry(db, f, { ip: ip() });
    await submitEnquiry(db, { ...f, message: "Again" }, { ip: ip() });
    expect(await enquiryMessages(r.reference)).toHaveLength(1);
  });
  it("handing an enquiry to a colleague alerts that colleague", async () => {
    const r = await submitEnquiry(db, { propertyId: live.id, name: "Yaw Darko", phone: "0559990003", email: "", message: "", preferredContact: "phone", consent: true }, { ip: ip() });
    const [e] = await db.select({ id: enquiries.id }).from(enquiries).where(eq(enquiries.reference, r.reference));
    await assignEnquiry(db, admin, e.id, other.id);
    expect((await enquiryMessages(r.reference)).filter((m) => m.toAddress === other.email)).toHaveLength(1);
  });
  it("booking and cancelling a viewing tells the customer the way they asked: WhatsApp here", async () => {
    const r = await submitEnquiry(db, { propertyId: live.id, name: "Akosua Frimpong", phone: "0559990004", email: "", message: "", preferredContact: "whatsapp", consent: true }, { ip: ip() });
    const [e] = await db.select({ id: enquiries.id }).from(enquiries).where(eq(enquiries.reference, r.reference));
    const a = await scheduleAppointment(db, admin, e.id, { scheduledAt: new Date(Date.now() + 48 * 3600_000), agentUserId: agent.id });
    await updateAppointment(db, admin, a.id, "cancelled", { reason: "Owner travelling" });
    const rows = (await enquiryMessages(r.reference)).filter((m) => m.toAddress === "+233559990004");
    expect(rows.map((m) => m.template).sort()).toEqual(["viewing.booked", "viewing.cancelled"]);
    expect(rows.every((m) => m.channel === "whatsapp")).toBe(true);
    expect(rows[0].body).not.toContain("Owner travelling");
  });
  it("an owner's submission emails the reference and code, and the text goes once sent", async () => {
    const email = mail();
    const s = await submitProperty(
      db,
      { ownerName: "Ama Mensah", ownerPhone: "0241119999", ownerEmail: email, relationship: "owner", listingType: "sale", category: "residential", propertyType: "house", region: "Greater Accra", city: "Accra", neighbourhood: "Dzorwulu", expectedPrice: 1_500_000, currency: "GHS", description: "Four bedroom house.", consent: true },
      { ip: ip() },
    );
    const [m] = await db.select().from(notifications).where(eq(notifications.toAddress, email));
    expect(m.template).toBe("submission.receipt");
    expect(m.sensitive).toBe(true);
    expect(m.body).toContain(s.reference);
    expect(m.body).toContain(s.accessCode);
    await processOutbox(db, { email: new LogProvider("email") }, { limit: 200 });
    const [after] = await db.select().from(notifications).where(eq(notifications.id, m.id));
    expect(after.body).toBe(REDACTED_BODY);
  });
});

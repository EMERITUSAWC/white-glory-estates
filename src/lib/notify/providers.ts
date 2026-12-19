/**
 * Swappable senders for email, SMS and WhatsApp. Each channel is chosen by one setting:
 *   EMAIL_PROVIDER    none | log | resend
 *   SMS_PROVIDER      none | log | hubtel | twilio
 *   WHATSAPP_PROVIDER none | log | meta
 * "none" (the default) sends nothing and marks the message skipped. "log" pretends to send and writes
 * one line to the server log with no address or body, for trying the flow on a test site.
 * Nothing goes to a real person until a real provider and its keys are set.
 *
 * Request shapes follow the same adapters already used in Aukhenz BusinessOS (Hubtel, Twilio, WhatsApp Cloud API).
 * None of them has been tried against a live account from this project yet.
 */
import type { NotificationChannel } from "./constants";

export type OutgoingMessage = { id: string; to: string; subject: string; body: string };

export type SendResult =
  | { ok: true; providerMessageId: string | null }
  /** retryable: worth trying again later. unknown: the provider may already have it, so it is never retried. */
  | { ok: false; code: string; retryable: boolean; unknown?: boolean };

export interface Provider {
  readonly channel: NotificationChannel;
  readonly name: string;
  send(msg: OutgoingMessage): Promise<SendResult>;
}

type Env = Record<string, string | undefined>;
type FetchLike = typeof fetch;

const TIMEOUT_MS = 15_000;
const E164 = /^\+[1-9]\d{7,14}$/;
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

const fail = (code: string, retryable: boolean, unknown = false): SendResult => ({ ok: false, code, retryable, ...(unknown ? { unknown: true } : {}) });

function forStatus(status: number): SendResult {
  if (status === 401 || status === 403) return fail("PROVIDER_AUTH_FAILED", false);
  if (status === 402) return fail("PROVIDER_INSUFFICIENT_BALANCE", false);
  if (status === 429) return fail("PROVIDER_RATE_LIMITED", true);
  if (status >= 500) return fail("PROVIDER_UNAVAILABLE", true);
  return fail("PROVIDER_REJECTED", false);
}

/** Posts with a time limit. A timeout is an unknown outcome: the provider may have accepted the message. */
async function post(fetchImpl: FetchLike, url: string, init: RequestInit): Promise<Response | SendResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...init, method: "POST", signal: controller.signal });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return fail("PROVIDER_TIMEOUT", false, true);
    return fail("PROVIDER_NETWORK_ERROR", true);
  } finally {
    clearTimeout(timer);
  }
}

async function json(r: Response): Promise<unknown> {
  try {
    return await r.json();
  } catch {
    return null;
  }
}

/** Plain SMS characters where possible, so a message takes fewer parts. */
export function toPlainSms(text: string): string {
  return text
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/ /g, " ")
    .replace(/GH₵/g, "GHS ")
    .replace(/₵/g, "GHS ");
}

// ---------------------------------------------------------------- log driver

export class LogProvider implements Provider {
  readonly name = "log";
  constructor(readonly channel: NotificationChannel) {}
  async send(msg: OutgoingMessage): Promise<SendResult> {
    // Never the address or the body: they may hold personal details or a one-time link.
    console.info(`[notify:log] ${this.channel} message ${msg.id} would be sent (${msg.body.length} characters).`);
    return { ok: true, providerMessageId: `log-${msg.id}` };
  }
}

// ---------------------------------------------------------------- email: Resend

export class ResendEmail implements Provider {
  readonly channel = "email" as const;
  readonly name = "resend";
  constructor(private readonly o: { apiKey: string; from: string; replyTo?: string | null; fetchImpl?: FetchLike }) {
    if (!o.apiKey) throw new Error("RESEND_API_KEY is required");
    if (!o.from) throw new Error("EMAIL_FROM is required");
  }
  async send(msg: OutgoingMessage): Promise<SendResult> {
    if (!EMAIL.test(msg.to)) return fail("INVALID_RECIPIENT", false);
    const r = await post(this.o.fetchImpl ?? fetch, "https://api.resend.com/emails", {
      headers: {
        Authorization: `Bearer ${this.o.apiKey}`,
        "Content-Type": "application/json",
        // The outbox id makes a repeated send of the same row a no-op at Resend (keys last 24 hours).
        "Idempotency-Key": `wg-${msg.id}`,
      },
      body: JSON.stringify({ from: this.o.from, to: [msg.to], subject: msg.subject, text: msg.body, ...(this.o.replyTo ? { reply_to: this.o.replyTo } : {}) }),
    });
    if (!(r instanceof Response)) return r;
    if (!r.ok) return forStatus(r.status);
    const id = (await json(r) as { id?: unknown } | null)?.id;
    return { ok: true, providerMessageId: typeof id === "string" ? id : null };
  }
}

// ---------------------------------------------------------------- SMS: Hubtel (Ghana)

export class HubtelSms implements Provider {
  readonly channel = "sms" as const;
  readonly name = "hubtel";
  private readonly auth: string;
  constructor(private readonly o: { clientId: string; clientSecret: string; senderId: string; fetchImpl?: FetchLike }) {
    if (!o.clientId || !o.clientSecret) throw new Error("HUBTEL_CLIENT_ID and HUBTEL_CLIENT_SECRET are required");
    if (!/^[A-Za-z0-9]{1,11}$/.test(o.senderId)) throw new Error("HUBTEL_SENDER_ID must be 1 to 11 letters or digits");
    this.auth = `Basic ${Buffer.from(`${o.clientId}:${o.clientSecret}`).toString("base64")}`;
  }
  async send(msg: OutgoingMessage): Promise<SendResult> {
    if (!E164.test(msg.to)) return fail("INVALID_RECIPIENT", false);
    const r = await post(this.o.fetchImpl ?? fetch, "https://sms.hubtel.com/v1/messages/send", {
      headers: { Authorization: this.auth, "Content-Type": "application/json" },
      body: JSON.stringify({ From: this.o.senderId, To: msg.to.slice(1), Content: toPlainSms(msg.body) }),
    });
    if (!(r instanceof Response)) return r;
    if (!r.ok) return forStatus(r.status);
    const p = (await json(r)) as { status?: unknown; messageId?: unknown } | null;
    if (p?.status !== 0 || typeof p.messageId !== "string" || !p.messageId) return fail("PROVIDER_BAD_RESPONSE", false, true);
    return { ok: true, providerMessageId: p.messageId };
  }
}

// ---------------------------------------------------------------- SMS: Twilio (outside Ghana)

export class TwilioSms implements Provider {
  readonly channel = "sms" as const;
  readonly name = "twilio";
  private readonly url: string;
  private readonly auth: string;
  constructor(private readonly o: { accountSid: string; authToken: string; from: string; fetchImpl?: FetchLike }) {
    if (!/^AC[0-9a-fA-F]{32}$/.test(o.accountSid)) throw new Error("TWILIO_ACCOUNT_SID must be AC followed by 32 hex characters");
    if (!o.authToken) throw new Error("TWILIO_AUTH_TOKEN is required");
    if (!E164.test(o.from) && !/^MG[0-9a-fA-F]{32}$/.test(o.from)) throw new Error("TWILIO_FROM must be a +number or a Messaging Service SID");
    this.url = `https://api.twilio.com/2010-04-01/Accounts/${o.accountSid}/Messages.json`;
    this.auth = `Basic ${Buffer.from(`${o.accountSid}:${o.authToken}`).toString("base64")}`;
  }
  async send(msg: OutgoingMessage): Promise<SendResult> {
    if (!E164.test(msg.to)) return fail("INVALID_RECIPIENT", false);
    const form = new URLSearchParams({ To: msg.to, Body: toPlainSms(msg.body) });
    form.set(this.o.from.startsWith("MG") ? "MessagingServiceSid" : "From", this.o.from);
    const r = await post(this.o.fetchImpl ?? fetch, this.url, {
      headers: { Authorization: this.auth, "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    if (!(r instanceof Response)) return r;
    if (!r.ok) return forStatus(r.status);
    const p = (await json(r)) as { sid?: unknown; status?: unknown } | null;
    if (p?.status === "failed" || p?.status === "undelivered") return fail("PROVIDER_REJECTED", false);
    if (typeof p?.sid !== "string") return fail("PROVIDER_BAD_RESPONSE", false, true);
    return { ok: true, providerMessageId: p.sid };
  }
}

// ---------------------------------------------------------------- WhatsApp: Meta Cloud API

/**
 * Sends through an approved template with one body variable holding the message text.
 * Outside a 24 hour customer window WhatsApp only delivers approved templates, so a template is always used.
 */
export class MetaWhatsApp implements Provider {
  readonly channel = "whatsapp" as const;
  readonly name = "meta";
  private readonly url: string;
  constructor(private readonly o: { token: string; phoneNumberId: string; template: string; language: string; apiVersion: string; fetchImpl?: FetchLike }) {
    if (!o.token) throw new Error("WHATSAPP_TOKEN is required");
    if (!/^\d{1,32}$/.test(o.phoneNumberId)) throw new Error("WHATSAPP_PHONE_NUMBER_ID must be digits only");
    if (!/^[a-z0-9_]{1,512}$/.test(o.template)) throw new Error("WHATSAPP_TEMPLATE must be lowercase letters, digits and underscores");
    if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(o.language)) throw new Error("WHATSAPP_TEMPLATE_LANGUAGE must look like en or en_GB");
    if (!/^v\d{1,2}\.\d$/.test(o.apiVersion)) throw new Error("WHATSAPP_API_VERSION must look like v21.0");
    this.url = `https://graph.facebook.com/${o.apiVersion}/${o.phoneNumberId}/messages`;
  }
  async send(msg: OutgoingMessage): Promise<SendResult> {
    if (!E164.test(msg.to)) return fail("INVALID_RECIPIENT", false);
    // Meta refuses new lines, tabs and long runs of spaces in a template variable, and caps it at 1,024 characters.
    const text = msg.body.replace(/\s+/g, " ").trim();
    if (!text) return fail("EMPTY_MESSAGE", false);
    if (text.length > 1024) return fail("MESSAGE_TOO_LONG", false);
    const r = await post(this.o.fetchImpl ?? fetch, this.url, {
      headers: { Authorization: `Bearer ${this.o.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: msg.to.slice(1),
        type: "template",
        template: { name: this.o.template, language: { code: this.o.language }, components: [{ type: "body", parameters: [{ type: "text", text }] }] },
      }),
    });
    if (!(r instanceof Response)) return r;
    if (!r.ok) return forStatus(r.status);
    const id = ((await json(r)) as { messages?: { id?: unknown }[] } | null)?.messages?.[0]?.id;
    if (typeof id !== "string") return fail("PROVIDER_BAD_RESPONSE", false, true);
    return { ok: true, providerMessageId: id };
  }
}

// ---------------------------------------------------------------- choosing providers from settings

export type ProviderSet = Partial<Record<NotificationChannel, Provider>>;

/**
 * Builds the senders from the environment. A channel set to "none", or left unset, has no sender.
 * A real provider with a missing or malformed key throws at start, so a bad setting is found at once, not when a customer waits.
 */
export function providersFromEnv(env: Env = process.env, fetchImpl?: FetchLike): ProviderSet {
  const set: ProviderSet = {};
  const email = (env.EMAIL_PROVIDER ?? "none").toLowerCase();
  if (email === "log") set.email = new LogProvider("email");
  else if (email === "resend") set.email = new ResendEmail({ apiKey: env.RESEND_API_KEY ?? "", from: env.EMAIL_FROM ?? "", replyTo: env.EMAIL_REPLY_TO, fetchImpl });
  else if (email !== "none") throw new Error(`EMAIL_PROVIDER must be none, log or resend, not "${email}"`);

  const sms = (env.SMS_PROVIDER ?? "none").toLowerCase();
  if (sms === "log") set.sms = new LogProvider("sms");
  else if (sms === "hubtel") set.sms = new HubtelSms({ clientId: env.HUBTEL_CLIENT_ID ?? "", clientSecret: env.HUBTEL_CLIENT_SECRET ?? "", senderId: env.HUBTEL_SENDER_ID ?? "", fetchImpl });
  else if (sms === "twilio") set.sms = new TwilioSms({ accountSid: env.TWILIO_ACCOUNT_SID ?? "", authToken: env.TWILIO_AUTH_TOKEN ?? "", from: env.TWILIO_FROM ?? "", fetchImpl });
  else if (sms !== "none") throw new Error(`SMS_PROVIDER must be none, log, hubtel or twilio, not "${sms}"`);

  const wa = (env.WHATSAPP_PROVIDER ?? "none").toLowerCase();
  if (wa === "log") set.whatsapp = new LogProvider("whatsapp");
  else if (wa === "meta")
    set.whatsapp = new MetaWhatsApp({
      token: env.WHATSAPP_TOKEN ?? "",
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID ?? "",
      template: env.WHATSAPP_TEMPLATE ?? "",
      language: env.WHATSAPP_TEMPLATE_LANGUAGE ?? "en",
      apiVersion: env.WHATSAPP_API_VERSION ?? "v21.0",
      fetchImpl,
    });
  else if (wa !== "none") throw new Error(`WHATSAPP_PROVIDER must be none, log or meta, not "${wa}"`);
  return set;
}

/** True when a channel can actually reach people (not "none" and not "log"). Used to hide features such as "Forgot password?". */
export function channelLive(channel: NotificationChannel, env: Env = process.env): boolean {
  const key = { email: "EMAIL_PROVIDER", sms: "SMS_PROVIDER", whatsapp: "WHATSAPP_PROVIDER" }[channel];
  const v = (env[key] ?? "none").toLowerCase();
  return v !== "none" && v !== "log";
}

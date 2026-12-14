import { describe, expect, it } from "vitest";
import { checkHuman, turnstileSettings, TURNSTILE_FIELD } from "@/lib/security/turnstile";
import { buildCsp } from "@/lib/security/csp";

const on = { TURNSTILE_SITE_KEY: "site-key", TURNSTILE_SECRET_KEY: "secret-key" };
const form = (token?: string) => {
  const f = new FormData();
  if (token !== undefined) f.set(TURNSTILE_FIELD, token);
  return f;
};
const answer = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;

describe("Turnstile check on public forms", () => {
  it("is off, and lets forms through, until both keys are set", async () => {
    expect(turnstileSettings({})).toBeNull();
    expect(() => turnstileSettings({ TURNSTILE_SITE_KEY: "x" })).toThrow(/both/);
    expect(await checkHuman(form(), "1.2.3.4", "enquiry", { env: {} })).toBeNull();
  });

  it("refuses a missing or oversized answer without asking Cloudflare", async () => {
    const never = (async () => { throw new Error("should not be called"); }) as unknown as typeof fetch;
    expect(await checkHuman(form(), null, "enquiry", { env: on, fetchImpl: never })).toMatch(/complete the check/);
    expect(await checkHuman(form("x".repeat(2049)), null, "enquiry", { env: on, fetchImpl: never })).toMatch(/complete the check/);
  });

  it("sends the secret, the answer and the visitor's address, and passes a good answer", async () => {
    let sent: URLSearchParams | null = null;
    const f = (async (url: string, init: RequestInit) => {
      expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
      sent = init.body as URLSearchParams;
      return new Response(JSON.stringify({ success: true, action: "enquiry" }));
    }) as unknown as typeof fetch;
    expect(await checkHuman(form("tok"), "1.2.3.4", "enquiry", { env: on, fetchImpl: f })).toBeNull();
    expect(sent!.get("secret")).toBe("secret-key");
    expect(sent!.get("response")).toBe("tok");
    expect(sent!.get("remoteip")).toBe("1.2.3.4");
    expect(sent!.get("idempotency_key")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("refuses a failed answer, and an answer made for a different form", async () => {
    expect(await checkHuman(form("tok"), null, "enquiry", { env: on, fetchImpl: answer({ success: false, "error-codes": ["invalid-input-response"] }) })).toMatch(/complete the check/);
    expect(await checkHuman(form("tok"), null, "enquiry", { env: on, fetchImpl: answer({ success: true, action: "sign_up" }) })).toMatch(/complete the check/);
  });

  it("refuses the form when Cloudflare cannot be reached, rather than letting everything through", async () => {
    const down = (async () => { throw new Error("network down"); }) as unknown as typeof fetch;
    expect(await checkHuman(form("tok"), null, "enquiry", { env: on, fetchImpl: down })).toMatch(/could not run the security check/);
    expect(await checkHuman(form("tok"), null, "enquiry", { env: on, fetchImpl: answer({}, 500) })).toMatch(/could not run the security check/);
  });

  it("opens the page's security policy to Cloudflare only when the check is on", () => {
    expect(buildCsp({ nonce: "n" })).not.toContain("challenges.cloudflare.com");
    const csp = buildCsp({ nonce: "n", turnstile: true });
    expect(csp).toMatch(/script-src [^;]*https:\/\/challenges\.cloudflare\.com/);
    expect(csp).toMatch(/frame-src [^;]*https:\/\/challenges\.cloudflare\.com/);
  });
});

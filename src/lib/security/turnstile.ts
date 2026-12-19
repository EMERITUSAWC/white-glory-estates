/**
 * Cloudflare Turnstile: a free check that a person, not a bot, is sending a public form.
 * Off until both TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are set; the honeypot, timing check and rate limits work either way.
 * Server check follows https://developers.cloudflare.com/turnstile/get-started/server-side-validation/ (read 14 December 2026):
 * POST to siteverify with secret, response and remoteip; tokens are at most 2048 characters, last 5 minutes and work once.
 */
import { t } from "@/lib/i18n";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const TURNSTILE_FIELD = "cf-turnstile-response";

export type TurnstileAction = "enquiry" | "list_property" | "sign_up" | "password_reset";

export function turnstileSettings(env: Record<string, string | undefined> = process.env): { siteKey: string; secretKey: string } | null {
  const siteKey = (env.TURNSTILE_SITE_KEY ?? "").trim();
  const secretKey = (env.TURNSTILE_SECRET_KEY ?? "").trim();
  if (!siteKey && !secretKey) return null;
  if (!siteKey || !secretKey) throw new Error("Set both TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY, or neither.");
  return { siteKey, secretKey };
}

/** The public site key for forms, or null when the check is off. Never throws, so a settings mistake cannot take a page down. */
export function turnstileSiteKey(): string | null {
  try {
    return turnstileSettings()?.siteKey ?? null;
  } catch (e) {
    console.error(e);
    return null;
  }
}

const NOT_CHECKED = () => t("human.notChecked");
const CHECK_UNAVAILABLE = () => t("human.unavailable");

/**
 * Returns null when the sender passed (or the check is off), otherwise the message to show.
 * If Cloudflare cannot be reached the form is refused, because letting everything through would switch the protection off for anyone who can slow it down.
 */
export async function checkHuman(
  form: FormData,
  ip: string | null,
  action: TurnstileAction,
  opts: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<string | null> {
  let settings: ReturnType<typeof turnstileSettings>;
  try {
    settings = turnstileSettings(opts.env);
  } catch (e) {
    console.error(e);
    return CHECK_UNAVAILABLE();
  }
  if (!settings) return null;
  const token = String(form.get(TURNSTILE_FIELD) ?? "");
  if (!token || token.length > 2048) return NOT_CHECKED();
  const body = new URLSearchParams({ secret: settings.secretKey, response: token, idempotency_key: crypto.randomUUID() });
  if (ip) body.set("remoteip", ip);
  try {
    const res = await (opts.fetchImpl ?? fetch)(VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(opts.timeoutMs ?? 8000) });
    if (!res.ok) return CHECK_UNAVAILABLE();
    const r = (await res.json()) as { success?: boolean; action?: string; "error-codes"?: string[] };
    if (r.success !== true) return NOT_CHECKED();
    // A token made for one form must not be reused on another.
    if (r.action && r.action !== action) return NOT_CHECKED();
    return null;
  } catch {
    return CHECK_UNAVAILABLE();
  }
}

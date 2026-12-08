/** Public-site settings. Contact details come from the environment and are hidden when not set, so nothing fake is ever shown. */

const digits = (v: string | undefined) => {
  const d = (v ?? "").replace(/[^\d]/g, "");
  return /^\d{8,15}$/.test(d) ? d : null;
};

const email = (v: string | undefined) => {
  const e = (v ?? "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
};

export function siteSettings(env: Record<string, string | undefined> = process.env) {
  return {
    name: "White Glory Estates and Properties",
    short: "White Glory",
    url: (env.APP_URL ?? "http://localhost:3000").replace(/\/$/, ""),
    whatsapp: digits(env.PUBLIC_WHATSAPP_NUMBER),
    email: email(env.PUBLIC_CONTACT_EMAIL),
  };
}

export function whatsappLink(number: string, text: string) {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

export function mailLink(address: string, subject: string, body: string) {
  return `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Makes JSON safe to place inside a script tag. */
export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(new RegExp(String.fromCharCode(0x2028), "g"), "\\u2028")
    .replace(new RegExp(String.fromCharCode(0x2029), "g"), "\\u2029");
}

/**
 * Content-Security-Policy. Scripts run only if they carry this request's one-time code (nonce), so injected script is blocked.
 * Inline styles are allowed because React writes some style attributes. Frames are limited to the video players and the OpenStreetMap area map we embed.
 */
export type CspOptions = { nonce: string; dev?: boolean; mediaBaseUrl?: string | null; https?: boolean; turnstile?: boolean };

function origin(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

export function buildCsp({ nonce, dev = false, mediaBaseUrl, https = true, turnstile = false }: CspOptions): string {
  // Cloudflare Turnstile, only when it is switched on: its script and its frame (developers.cloudflare.com/turnstile/reference/content-security-policy).
  const ts = turnstile ? " https://challenges.cloudflare.com" : "";
  const media = origin(mediaBaseUrl);
  const img = ["'self'", "data:", "blob:", ...(media ? [media] : [])].join(" ");
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${ts}${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${img}`,
    `media-src ${["'self'", ...(media ? [media] : [])].join(" ")}`,
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    `frame-src https://www.youtube-nocookie.com https://player.vimeo.com https://www.openstreetmap.org${ts}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  if (!dev && https) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

export const newNonce = () => btoa(crypto.randomUUID());

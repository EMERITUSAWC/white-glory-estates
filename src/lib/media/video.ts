export type VideoLink = { provider: "youtube" | "vimeo"; videoId: string; watchUrl: string; embedUrl: string };

/**
 * Accepts only YouTube and Vimeo links and turns them into a clean watch address and an embed address.
 * Anything else, including other sites and non-web addresses, is refused.
 */
export function parseVideoUrl(raw: string): VideoLink | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com") {
    const parts = u.pathname.split("/").filter(Boolean);
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else if (["shorts", "embed", "live"].includes(parts[0])) id = parts[1] ?? null;
  }
  if (id && /^[A-Za-z0-9_-]{11}$/.test(id)) {
    return { provider: "youtube", videoId: id, watchUrl: `https://www.youtube.com/watch?v=${id}`, embedUrl: `https://www.youtube-nocookie.com/embed/${id}` };
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const m = u.pathname.match(/(?:^|\/)(\d{6,12})(?:\/|$)/);
    if (m) return { provider: "vimeo", videoId: m[1], watchUrl: `https://vimeo.com/${m[1]}`, embedUrl: `https://player.vimeo.com/video/${m[1]}?dnt=1` };
  }
  return null;
}

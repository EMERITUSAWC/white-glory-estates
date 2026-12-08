import { getStorage } from "@/lib/storage";

// Serves public property photos when files are kept on this server (development and small installs).
// With Cloudflare R2 the photos are served from the media domain instead and this route stays closed.
const PUBLIC_KEY = /^properties\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/(thumb|medium|large)\.webp$/;

export async function GET(_req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  if (process.env.STORAGE_DRIVER === "r2") return new Response("Not found", { status: 404 });
  const key = (await params).key.join("/");
  if (!PUBLIC_KEY.test(key)) return new Response("Not found", { status: 404 });
  const body = await getStorage().get("public", key);
  if (!body) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(body), {
    headers: { "content-type": "image/webp", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
}

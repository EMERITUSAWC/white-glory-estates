import { timingSafeEqual } from "node:crypto";
import { db } from "@/db/client";
import { processOutbox } from "@/lib/notify/outbox";
import { providersFromEnv } from "@/lib/notify/providers";

export const dynamic = "force-dynamic";

function authorised(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 32 || !header?.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice(7));
  const want = Buffer.from(secret);
  return given.length === want.length && timingSafeEqual(given, want);
}

/**
 * Sends what is due in the outbox. For an outside scheduler when the host has no cron:
 *   POST /internal/outbox with "Authorization: Bearer <OUTBOX_SECRET>".
 * Without OUTBOX_SECRET set (at least 32 characters) the route always answers 404, so it does not exist.
 */
export async function POST(request: Request) {
  const headers = { "cache-control": "no-store" };
  if (!authorised(request.headers.get("authorization"), process.env.OUTBOX_SECRET)) {
    return new Response("Not found", { status: 404, headers });
  }
  try {
    const run = await processOutbox(db, providersFromEnv(), { limit: 50 });
    return Response.json(run, { headers });
  } catch (e) {
    console.error("[notify] outbox run failed", e);
    return Response.json({ ok: false }, { status: 500, headers });
  }
}

import { sql } from "drizzle-orm";
import { db } from "@/db/client";

export const dynamic = "force-dynamic";

/** For the host's health check. Says only whether the site can reach its database, never why it cannot. */
export async function GET() {
  const headers = { "cache-control": "no-store" };
  try {
    await db.execute(sql`select 1`);
    return Response.json({ ok: true }, { headers });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers });
  }
}

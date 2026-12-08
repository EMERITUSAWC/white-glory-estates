import { db } from "@/db/client";
import { currentCustomerId } from "@/lib/auth/cookies";
import { exportMyData } from "@/lib/customer/service";

export const dynamic = "force-dynamic";

/** A copy of everything we hold about the signed-in customer, as a JSON download. */
export async function GET() {
  const id = await currentCustomerId();
  if (!id) return new Response("Please sign in first.", { status: 401, headers: { "Cache-Control": "no-store" } });
  const data = await exportMyData(db, id);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="my-white-glory-data.json"',
      "Cache-Control": "no-store",
    },
  });
}

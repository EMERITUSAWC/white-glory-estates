import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { PermissionDenied } from "@/lib/rbac/access";
import { getStorage } from "@/lib/storage";
import { FlyerError, flyerData, flyerPdf } from "@/lib/property/flyer";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The one-page property flyer, for staff to share on WhatsApp or print. Built only from what the public page shows. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await currentUserId();
  if (!userId) return new Response("Please sign in.", { status: 401, headers: NO_STORE });
  if (!UUID.test(id)) return new Response("Not found.", { status: 404, headers: NO_STORE });
  try {
    const data = await flyerData(db, getStorage(), { userId }, id);
    const bytes = flyerPdf(data);
    return new Response(bytes as BodyInit, {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="white-glory-${data.property.reference}.pdf"`, "X-Content-Type-Options": "nosniff", ...NO_STORE },
    });
  } catch (e) {
    if (e instanceof PermissionDenied) return new Response("Your role is not allowed to see properties.", { status: 403, headers: NO_STORE });
    if (e instanceof FlyerError) return new Response(e.message, { status: 409, headers: NO_STORE });
    console.error(e);
    return new Response("Something went wrong.", { status: 500, headers: NO_STORE });
  }
}

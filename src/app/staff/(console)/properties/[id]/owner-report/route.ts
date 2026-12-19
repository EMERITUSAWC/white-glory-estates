import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { PermissionDenied } from "@/lib/rbac/access";
import { OwnerReportError, ownerReportData, ownerReportPdf } from "@/lib/property/owner-report";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A one-page report for the owner: days on the market, enquiries and viewings. Staff decide whether to send it. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await currentUserId();
  if (!userId) return new Response("Please sign in.", { status: 401, headers: NO_STORE });
  if (!UUID.test(id)) return new Response("Not found.", { status: 404, headers: NO_STORE });
  try {
    const r = await ownerReportData(db, { userId }, id);
    return new Response(ownerReportPdf(r) as BodyInit, {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="white-glory-report-${r.property.reference}.pdf"`, "X-Content-Type-Options": "nosniff", ...NO_STORE },
    });
  } catch (e) {
    if (e instanceof PermissionDenied) return new Response("Your role is not allowed to see enquiries.", { status: 403, headers: NO_STORE });
    if (e instanceof OwnerReportError) return new Response(e.message, { status: 404, headers: NO_STORE });
    console.error(e);
    return new Response("Something went wrong.", { status: 500, headers: NO_STORE });
  }
}

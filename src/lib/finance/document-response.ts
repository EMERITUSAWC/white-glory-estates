import { PermissionDenied } from "@/lib/rbac/access";
import { FinanceError } from "./service";

const NO_STORE = { "Cache-Control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Shared answer for the invoice and receipt downloads: a PDF, or a plain message saying why not. Never cached, because these hold client money details. */
export async function pdfResponse(id: string, userId: string | null, make: (id: string, userId: string) => Promise<{ bytes: Uint8Array; filename: string }>): Promise<Response> {
  if (!userId) return new Response("Please sign in.", { status: 401, headers: NO_STORE });
  if (!UUID.test(id)) return new Response("Not found.", { status: 404, headers: NO_STORE });
  try {
    const { bytes, filename } = await make(id, userId);
    return new Response(bytes as BodyInit, {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${filename}"`, "X-Content-Type-Options": "nosniff", ...NO_STORE },
    });
  } catch (e) {
    if (e instanceof PermissionDenied) return new Response("Your role is not allowed to see financial records.", { status: 403, headers: NO_STORE });
    if (e instanceof FinanceError) return new Response(e.message, { status: 404, headers: NO_STORE });
    console.error(e);
    return new Response("Something went wrong.", { status: 500, headers: NO_STORE });
  }
}

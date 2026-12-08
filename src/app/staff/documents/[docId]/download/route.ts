import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { PermissionDenied } from "@/lib/rbac/access";
import { getStorage } from "@/lib/storage";
import { DocumentError, openDocument } from "@/lib/documents/service";

// Private documents are never linked directly. This route checks who is asking, writes the audit entry,
// then either streams the file or sends the browser to a link that expires in about a minute.
export async function GET(req: Request, { params }: { params: Promise<{ docId: string }> }) {
  const noStore = { "cache-control": "private, no-store" };
  const userId = await currentUserId();
  if (!userId) return new Response("Sign in first.", { status: 401, headers: noStore });
  const { docId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(docId)) return new Response("Not found", { status: 404, headers: noStore });
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  try {
    const { access, filename, contentType } = await openDocument(db, getStorage(), { userId }, docId, ip);
    if (access.kind === "url") return new Response(null, { status: 302, headers: { location: access.url, ...noStore } });
    const asciiName = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    return new Response(new Uint8Array(access.body), {
      headers: {
        "content-type": contentType,
        "content-disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "x-content-type-options": "nosniff",
        ...noStore,
      },
    });
  } catch (e) {
    if (e instanceof PermissionDenied) return new Response("Your role is not allowed to open documents.", { status: 403, headers: noStore });
    if (e instanceof DocumentError) return new Response(e.message, { status: 404, headers: noStore });
    console.error(e);
    return new Response("Something went wrong.", { status: 500, headers: noStore });
  }
}

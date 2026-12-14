import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { invoiceData, invoicePdf } from "@/lib/finance/documents";
import { pdfResponse } from "@/lib/finance/document-response";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return pdfResponse(id, await currentUserId(), async (dealId, userId) => {
    const data = await invoiceData(db, { userId }, dealId);
    return { bytes: invoicePdf(data), filename: `white-glory-${data.number}.pdf` };
  });
}

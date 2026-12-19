import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { receiptData, receiptPdf } from "@/lib/finance/documents";
import { pdfResponse } from "@/lib/finance/document-response";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return pdfResponse(id, await currentUserId(), async (paymentId, userId) => {
    const data = await receiptData(db, { userId }, paymentId);
    return { bytes: receiptPdf(data), filename: `white-glory-${data.number}.pdf` };
  });
}

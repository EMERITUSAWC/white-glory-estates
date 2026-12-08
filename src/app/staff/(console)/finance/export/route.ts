import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { PermissionDenied } from "@/lib/rbac/access";
import { FinanceError } from "@/lib/finance/service";
import { exportCsv, type ExportKind } from "@/lib/finance/reports";

export const dynamic = "force-dynamic";
const KINDS: ExportKind[] = ["deals", "payments", "payouts", "expenses"];

export async function GET(req: Request) {
  const userId = await currentUserId();
  if (!userId) return new Response("Please sign in.", { status: 401, headers: { "Cache-Control": "no-store" } });
  const u = new URL(req.url);
  const kind = u.searchParams.get("kind") as ExportKind;
  const month = u.searchParams.get("month") ?? "";
  if (!KINDS.includes(kind)) return new Response("Unknown report.", { status: 400 });
  try {
    const body = await exportCsv(db, { userId }, kind, month);
    return new Response("﻿" + body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="white-glory-${kind}-${month}.csv"`, "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof PermissionDenied) return new Response("Your role is not allowed to export reports.", { status: 403, headers: { "Cache-Control": "no-store" } });
    if (e instanceof FinanceError) return new Response(e.message, { status: 400, headers: { "Cache-Control": "no-store" } });
    console.error(e);
    return new Response("Something went wrong.", { status: 500 });
  }
}

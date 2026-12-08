import { auditLog } from "@/db/schema";
import type { Db } from "@/db/client";

export type AuditEntry = {
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  outcome?: "ok" | "refused" | "failed";
  before?: unknown;
  after?: unknown;
  ip?: string | null;
};

/** Append one row to the audit log. The database blocks any later change to it. */
export async function writeAudit(db: Db, e: AuditEntry): Promise<void> {
  await db.insert(auditLog).values({
    actorUserId: e.actorUserId ?? null,
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId ?? null,
    outcome: e.outcome ?? "ok",
    before: e.before ?? null,
    after: e.after ?? null,
    ip: e.ip ?? null,
  });
}

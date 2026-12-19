import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { notifications } from "@/db/schema";
import { MAX_ATTEMPTS, REDACTED_BODY, RETRY_MINUTES, STUCK_AFTER_MINUTES, type NotificationChannel } from "./constants";
import type { ProviderSet, SendResult } from "./providers";
import type { Rendered } from "./templates";

export type EnqueueInput = {
  channel: NotificationChannel;
  to: string;
  message: Rendered;
  entityType?: string | null;
  entityId?: string | null;
  userId?: string | null;
};

/** Writes a message to the outbox. It is sent later by processOutbox, so a slow provider never holds up a page. */
export async function enqueue(db: Db, m: EnqueueInput): Promise<string> {
  const [row] = await db
    .insert(notifications)
    .values({
      channel: m.channel,
      toAddress: m.to,
      template: m.message.template,
      subject: m.message.subject,
      body: m.message.body,
      sensitive: m.message.sensitive,
      entityType: m.entityType ?? null,
      entityId: m.entityId ?? null,
      userId: m.userId ?? null,
    })
    .returning({ id: notifications.id });
  return row.id;
}

type Claimed = { id: string; channel: NotificationChannel; to_address: string; subject: string; body: string; sensitive: boolean; attempts: number };

export type OutboxRun = { claimed: number; sent: number; retrying: number; failed: number; skipped: number };

/**
 * Sends what is due. Each row is claimed with SKIP LOCKED, so two senders running at once never send the same row.
 * A claimed row that is never finished (the process died) becomes due again after STUCK_AFTER_MINUTES.
 */
export async function processOutbox(db: Db, providers: ProviderSet, opts: { limit?: number; now?: Date } = {}): Promise<OutboxRun> {
  const now = opts.now ?? new Date();
  const limit = Math.max(1, Math.min(opts.limit ?? 25, 200));
  const lease = new Date(now.getTime() + STUCK_AFTER_MINUTES * 60_000);
  // The database stores microseconds and a JavaScript date only milliseconds, so a message queued in this same millisecond
  // would look a fraction of a millisecond "not yet due". Without a test clock, compare with the database's own clock.
  const dueBy = opts.now ? sql`${opts.now}` : sql`clock_timestamp()`;
  const claimed = await db.execute<Claimed>(sql`
    UPDATE notifications SET status = 'sending', attempts = attempts + 1, next_attempt_at = ${lease}
    WHERE id IN (
      SELECT id FROM notifications
      WHERE status IN ('queued', 'sending') AND next_attempt_at <= ${dueBy}
      ORDER BY next_attempt_at
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, channel, to_address, subject, body, sensitive, attempts`);

  const run: OutboxRun = { claimed: claimed.rows.length, sent: 0, retrying: 0, failed: 0, skipped: 0 };
  for (const row of claimed.rows) {
    const provider = providers[row.channel];
    const redact = row.sensitive ? { body: REDACTED_BODY } : {};
    if (!provider) {
      await db.update(notifications).set({ status: "skipped", lastError: "NO_PROVIDER", ...redact }).where(eq(notifications.id, row.id));
      run.skipped++;
      continue;
    }
    let result: SendResult;
    try {
      result = await provider.send({ id: row.id, to: row.to_address, subject: row.subject, body: row.body });
    } catch {
      result = { ok: false, code: "SENDER_CRASHED", retryable: true };
    }
    if (result.ok) {
      await db
        .update(notifications)
        .set({ status: "sent", sentAt: new Date(), provider: provider.name, providerMessageId: result.providerMessageId, lastError: null, ...redact })
        .where(eq(notifications.id, row.id));
      run.sent++;
    } else if (result.retryable && !result.unknown && row.attempts < MAX_ATTEMPTS) {
      const wait = RETRY_MINUTES[Math.min(row.attempts - 1, RETRY_MINUTES.length - 1)];
      await db
        .update(notifications)
        .set({ status: "queued", provider: provider.name, lastError: result.code, nextAttemptAt: new Date(now.getTime() + wait * 60_000) })
        .where(eq(notifications.id, row.id));
      run.retrying++;
    } else {
      await db.update(notifications).set({ status: "failed", provider: provider.name, lastError: result.code, ...redact }).where(eq(notifications.id, row.id));
      run.failed++;
    }
  }
  return run;
}

/** Stops a message that has not gone yet. Returns false when it was already sent, failed or claimed by a sender. */
export async function cancelNotification(db: Db, id: string): Promise<boolean> {
  const r = await db
    .update(notifications)
    .set({ status: "cancelled", body: sql`CASE WHEN ${notifications.sensitive} THEN ${REDACTED_BODY} ELSE ${notifications.body} END` })
    .where(and(eq(notifications.id, id), eq(notifications.status, "queued")))
    .returning({ id: notifications.id });
  return r.length > 0;
}

/** Messages about one record, newest first, for the staff screens. Sensitive bodies are never returned. */
export async function notificationsFor(db: Db, entityType: string, entityId: string) {
  return db
    .select({
      id: notifications.id,
      channel: notifications.channel,
      template: notifications.template,
      status: notifications.status,
      attempts: notifications.attempts,
      lastError: notifications.lastError,
      createdAt: notifications.createdAt,
      sentAt: notifications.sentAt,
    })
    .from(notifications)
    .where(and(eq(notifications.entityType, entityType), eq(notifications.entityId, entityId)))
    .orderBy(desc(notifications.createdAt));
}

/** Counts for the dashboard: how many are waiting and how many gave up. */
export async function outboxHealth(db: Db) {
  const rows = await db
    .select({ status: notifications.status, n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(inArray(notifications.status, ["queued", "sending", "failed", "skipped"]))
    .groupBy(notifications.status);
  const by = Object.fromEntries(rows.map((r) => [r.status, r.n])) as Record<string, number>;
  return { waiting: (by.queued ?? 0) + (by.sending ?? 0), failed: by.failed ?? 0, skipped: by.skipped ?? 0 };
}

/**
 * Sends everything due in the outbox once, then stops. Suitable for a scheduled job (Render cron, crontab):
 *   npm run notify:send
 */
import { db, pool } from "../src/db/client";
import { processOutbox } from "../src/lib/notify/outbox";
import { providersFromEnv } from "../src/lib/notify/providers";

const providers = providersFromEnv();
let total = { claimed: 0, sent: 0, retrying: 0, failed: 0, skipped: 0 };
// Up to 20 rounds of 50, so one run clears a backlog without running for ever.
for (let i = 0; i < 20; i++) {
  const r = await processOutbox(db, providers, { limit: 50 });
  total = { claimed: total.claimed + r.claimed, sent: total.sent + r.sent, retrying: total.retrying + r.retrying, failed: total.failed + r.failed, skipped: total.skipped + r.skipped };
  if (r.claimed < 50) break;
}
console.log(`Outbox: ${total.sent} sent, ${total.retrying} to retry, ${total.failed} failed, ${total.skipped} skipped (no sender set up).`);
await pool.end();

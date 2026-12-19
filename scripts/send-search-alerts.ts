/**
 * Checks saved searches and queues one email per search that has new matching listings. Run it on a schedule
 * (for example hourly) when the web server does not run it itself (OUTBOX_INTERVAL_SECONDS unset). The emails are then
 * sent by the outbox: npm run notify:send.
 *   npm run alerts:send
 */
import { db, pool } from "../src/db/client";
import { getStorage } from "../src/lib/storage";
import { processSearchAlerts } from "../src/lib/customer/alerts";

const run = await processSearchAlerts(db, getStorage());
console.log(`Saved searches checked: ${run.checked}. Emails queued: ${run.emailed}. Skipped (account closed or email not confirmed): ${run.skipped}.`);
await pool.end();

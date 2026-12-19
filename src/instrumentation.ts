/**
 * Starts the outbox sender (and the hourly saved-search check) inside the web server when OUTBOX_INTERVAL_SECONDS is set (for example 60).
 * Good for a single-server site with no scheduler. With several servers, use `npm run notify:send` on a schedule instead
 * (sending is safe either way: each message is claimed by one sender only).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const seconds = Number(process.env.OUTBOX_INTERVAL_SECONDS ?? 0);
  if (!Number.isFinite(seconds) || seconds < 15) return;
  const { db } = await import("@/db/client");
  const { processOutbox } = await import("@/lib/notify/outbox");
  const { providersFromEnv } = await import("@/lib/notify/providers");
  let providers;
  try {
    providers = providersFromEnv();
  } catch (e) {
    // A wrong sender setting must not take the website down. Messages wait in the outbox until it is fixed.
    console.error("[notify] sender settings are not valid, so nothing will be sent:", e instanceof Error ? e.message : e);
    return;
  }
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await processOutbox(db, providers, { limit: 50 });
    } catch (e) {
      console.error("[notify] outbox run failed", e);
    } finally {
      busy = false;
    }
  }, seconds * 1000);
  timer.unref?.();

  // Saved-search emails: looked at once an hour; each search is emailed at most about once a day (see ALERT_EVERY_HOURS).
  const { processSearchAlerts } = await import("@/lib/customer/alerts");
  const { getStorage } = await import("@/lib/storage");
  let alertsBusy = false;
  const alertsTimer = setInterval(async () => {
    if (alertsBusy) return;
    alertsBusy = true;
    try {
      await processSearchAlerts(db, getStorage());
    } catch (e) {
      console.error("[alerts] saved-search run failed", e);
    } finally {
      alertsBusy = false;
    }
  }, 3600_000);
  alertsTimer.unref?.();
}

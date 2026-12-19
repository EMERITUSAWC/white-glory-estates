export const NOTIFICATION_CHANNELS = ["email", "sms", "whatsapp"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/**
 * queued: waiting to be sent. sending: claimed by a sender right now. sent: the provider accepted it.
 * failed: gave up after the last retry. skipped: no provider is set up for that channel, so nothing was sent.
 * cancelled: stopped by staff before it went.
 */
export const NOTIFICATION_STATUSES = ["queued", "sending", "sent", "failed", "skipped", "cancelled"] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

/** Waits before each retry, in minutes. After the last one the message is marked failed. */
export const RETRY_MINUTES = [1, 5, 30, 120, 720] as const;
export const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;

/** A message claimed for sending but never finished (the process died) is picked up again after this long. */
export const STUCK_AFTER_MINUTES = 15;

export const REDACTED_BODY = "[Removed after sending, because it held a one-time link or code.]";

export const RESET_TOKEN_MINUTES = 60;

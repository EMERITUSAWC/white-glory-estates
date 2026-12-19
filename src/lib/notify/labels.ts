import type { NotificationChannel, NotificationStatus } from "./constants";

export const CHANNEL_LABELS: Record<NotificationChannel, string> = { email: "Email", sms: "SMS", whatsapp: "WhatsApp" };

export const MESSAGE_STATUS_LABELS: Record<NotificationStatus, string> = {
  queued: "waiting to send",
  sending: "sending",
  sent: "sent",
  failed: "could not be sent",
  skipped: "not sent (no sender set up)",
  cancelled: "cancelled",
};

export const TEMPLATE_LABELS: Record<string, string> = {
  "enquiry.new_for_agent": "Alert to the agent",
  "enquiry.receipt": "Receipt to the customer",
  "viewing.booked": "Viewing booked",
  "viewing.cancelled": "Viewing cancelled",
  "submission.receipt": "Receipt with tracking code",
  "password.reset": "Password reset link",
  "password.changed": "Password changed notice",
  "email.confirm": "Email confirmation link",
};

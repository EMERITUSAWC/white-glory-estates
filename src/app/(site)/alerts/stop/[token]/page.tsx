import { t } from "@/lib/i18n";
import { StopAlertButton } from "./StopAlertButton";

export function generateMetadata() {
  return { title: t("alerts.stopTitle"), robots: { index: false, follow: false }, referrer: "no-referrer" as const };
}

/** Opened from the link in an alert email. It stops nothing until the button is pressed, so email scanners that follow links cannot stop an alert. */
export default async function StopAlert({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="mx-auto max-w-md px-5 py-12">
      <h1 className="text-4xl">{t("alerts.stopTitle")}</h1>
      <p className="mt-2 mb-6 text-charcoal-soft">{t("alerts.stopLead")}</p>
      <StopAlertButton token={token.slice(0, 100)} />
    </div>
  );
}

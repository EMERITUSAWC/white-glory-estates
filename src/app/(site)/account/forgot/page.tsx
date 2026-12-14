import { notFound } from "next/navigation";
import { RequestResetForm } from "@/components/PasswordResetForms";
import { turnstileSiteKey } from "@/lib/security/turnstile";
import { channelLive } from "@/lib/notify/providers";
import { requestCustomerReset } from "@/app/reset-actions";
import { t } from "@/lib/i18n";

export const metadata = { title: "Forgot your password", robots: { index: false, follow: false } };

export default function Forgot() {
  // Without a working email sender the link could never arrive, so the page does not exist.
  if (!channelLive("email")) notFound();
  return (
    <div className="mx-auto max-w-md px-5 py-12">
      <h1 className="text-4xl">{t("reset.forgotTitle")}</h1>
      <p className="mt-2 text-charcoal-soft">{t("reset.forgotLead")}</p>
      <div className="mt-6"><RequestResetForm action={requestCustomerReset} turnstileSiteKey={turnstileSiteKey()} signInHref="/account/login" /></div>
    </div>
  );
}

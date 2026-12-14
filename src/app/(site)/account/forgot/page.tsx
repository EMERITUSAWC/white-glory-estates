import { notFound } from "next/navigation";
import { RequestResetForm } from "@/components/PasswordResetForms";
import { channelLive } from "@/lib/notify/providers";
import { requestCustomerReset } from "@/app/reset-actions";

export const metadata = { title: "Forgot your password", robots: { index: false, follow: false } };

export default function Forgot() {
  // Without a working email sender the link could never arrive, so the page does not exist.
  if (!channelLive("email")) notFound();
  return (
    <div className="mx-auto max-w-md px-5 py-12">
      <h1 className="text-4xl">Forgot your password?</h1>
      <p className="mt-2 text-charcoal-soft">Enter the email you signed up with and we will send you a link to set a new one.</p>
      <div className="mt-6"><RequestResetForm action={requestCustomerReset} signInHref="/account/login" /></div>
    </div>
  );
}

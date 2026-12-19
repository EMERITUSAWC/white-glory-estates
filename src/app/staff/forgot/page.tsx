import { notFound } from "next/navigation";
import { Logo } from "@/components/Logo";
import { RequestResetForm } from "@/components/PasswordResetForms";
import { turnstileSiteKey } from "@/lib/security/turnstile";
import { channelLive } from "@/lib/notify/providers";
import { requestStaffReset } from "@/app/reset-actions";

export const metadata = { title: "Staff: forgot password", robots: { index: false, follow: false } };

export default function StaffForgot() {
  if (!channelLive("email")) notFound();
  return (
    <main className="grid min-h-dvh place-items-center bg-ivory-deep px-6">
      <div className="w-full max-w-sm rounded-xl border border-line bg-ivory p-8 shadow-sm">
        <Logo />
        <h1 className="mt-8 text-3xl">Forgot your password?</h1>
        <p className="mt-1 mb-6 text-sm text-charcoal-soft">We will email a link to your work address. You will still need your authenticator code to sign in.</p>
        <RequestResetForm action={requestStaffReset} turnstileSiteKey={turnstileSiteKey()} signInHref="/staff/login" />
      </div>
    </main>
  );
}

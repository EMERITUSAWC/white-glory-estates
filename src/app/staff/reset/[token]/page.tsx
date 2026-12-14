import Link from "next/link";
import { db } from "@/db/client";
import { Logo } from "@/components/Logo";
import { NewPasswordForm } from "@/components/PasswordResetForms";
import { RESET_LINK_BAD, resetLinkIsLive } from "@/lib/auth/reset";
import { setStaffPassword } from "@/app/reset-actions";

export const metadata = { title: "Staff: set a new password", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function StaffReset({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const live = await resetLinkIsLive(db, token, "employee");
  return (
    <main className="grid min-h-dvh place-items-center bg-ivory-deep px-6">
      <div className="w-full max-w-sm rounded-xl border border-line bg-ivory p-8 shadow-sm">
        <Logo />
        <h1 className="mt-8 mb-6 text-3xl">Set a new password</h1>
        {live ? (
          <NewPasswordForm action={setStaffPassword.bind(null, token)} signInHref="/staff/login" />
        ) : (
          <p role="alert" className="text-sm text-danger">
            {RESET_LINK_BAD} <Link className="underline underline-offset-4" href="/staff/forgot">Ask for a new link</Link>
          </p>
        )}
      </div>
    </main>
  );
}

import Link from "next/link";
import { db } from "@/db/client";
import { NewPasswordForm } from "@/components/PasswordResetForms";
import { RESET_LINK_BAD, resetLinkIsLive } from "@/lib/auth/reset";
import { setCustomerPassword } from "@/app/reset-actions";
import { t } from "@/lib/i18n";

export const metadata = { title: "Set a new password", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Reset({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const live = await resetLinkIsLive(db, token, "customer");
  return (
    <div className="mx-auto max-w-md px-5 py-12">
      <h1 className="text-4xl">{t("reset.newTitle")}</h1>
      <div className="mt-6">
        {live ? (
          <NewPasswordForm action={setCustomerPassword.bind(null, token)} signInHref="/account/login" />
        ) : (
          <p role="alert" className="rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">
            {RESET_LINK_BAD} <Link className="underline underline-offset-4" href="/account/forgot">{t("reset.askNew")}</Link>
          </p>
        )}
      </div>
    </div>
  );
}

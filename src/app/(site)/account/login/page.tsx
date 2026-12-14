import { redirect } from "next/navigation";
import { currentCustomerId } from "@/lib/auth/cookies";
import { SignInForm } from "../AccountForms";
import { channelLive } from "@/lib/notify/providers";
import { t } from "@/lib/i18n";

export function generateMetadata() {
  return { title: t("acc.loginTitle"), robots: { index: false, follow: false } };
}

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; closed?: string }> }) {
  const { next = "", closed } = await searchParams;
  if (await currentCustomerId()) redirect("/account");
  return (
    <div className="mx-auto max-w-md px-5 py-12">
      <h1 className="text-4xl">{t("acc.loginTitle")}</h1>
      <p className="mt-2 text-charcoal-soft">{t("acc.loginLead")}</p>
      {closed ? <p role="status" className="mt-4 rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">{t("acc.closed")}</p> : null}
      <div className="mt-6"><SignInForm next={next} canReset={channelLive("email")} /></div>
    </div>
  );
}

import { redirect } from "next/navigation";
import { currentCustomerId } from "@/lib/auth/cookies";
import { SignUpForm } from "../AccountForms";
import { t } from "@/lib/i18n";
import { turnstileSiteKey } from "@/lib/security/turnstile";

export function generateMetadata() {
  return { title: t("acc.signupTitle"), robots: { index: false, follow: false } };
}

export default async function SignUp({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next = "" } = await searchParams;
  if (await currentCustomerId()) redirect("/account");
  return (
    <div className="mx-auto max-w-md px-5 py-12">
      <h1 className="text-4xl">{t("acc.signupTitle")}</h1>
      <p className="mt-2 text-charcoal-soft">{t("acc.signupLead")}</p>
      <div className="mt-6"><SignUpForm next={next} turnstileSiteKey={turnstileSiteKey()} /></div>
    </div>
  );
}

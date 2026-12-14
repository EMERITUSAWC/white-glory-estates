import Link from "next/link";
import { OwnerForm } from "./OwnerForm";
import { enabledCurrencies } from "@/lib/locale";
import { t } from "@/lib/i18n";
import { turnstileSiteKey } from "@/lib/security/turnstile";
import { ownerFormLabels } from "./labels";

export function generateMetadata() {
  return { title: t("owner.pageTitle"), description: t("owner.pageDescription"), alternates: { canonical: "/list-your-property" } };
}

export default function ListYourProperty() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
      <h1 className="text-5xl text-forest-800">{t("owner.pageTitle")}</h1>
      <div className="mt-5 h-px w-20 bg-gold" aria-hidden="true" />
      <p className="mt-6 text-lg text-charcoal-soft">
        {t("owner.pageLead")}
      </p>
      <p className="mt-3 text-sm">
        {t("owner.howCheck")} <Link className="underline underline-offset-4" href="/how-we-verify">{t("owner.readHow")}</Link>.{" "}
        {t("owner.already")} <Link className="underline underline-offset-4" href="/list-your-property/track">{t("owner.trackHere")}</Link>.
      </p>
      <div className="mt-10"><OwnerForm currencies={enabledCurrencies()} labels={ownerFormLabels()} turnstileSiteKey={turnstileSiteKey()} /></div>
    </div>
  );
}

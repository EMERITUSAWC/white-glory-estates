import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { currentCustomerId } from "@/lib/auth/cookies";
import { getProfile } from "@/lib/customer/service";
import { CloseForm, PasswordForm, ProfileForm } from "../AccountForms";
import { channelLive } from "@/lib/notify/providers";
import { t } from "@/lib/i18n";

export const metadata = { title: "Account settings", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function Settings() {
  const id = await currentCustomerId();
  if (!id) redirect("/account/login?next=/account/settings");
  const me = await getProfile(db, id);
  if (!me) redirect("/account/login");
  return (
    <div className="mx-auto max-w-xl px-5 py-10">
      <p className="text-sm"><Link href="/account" className="underline underline-offset-4">{t("acc.back")}</Link></p>
      <h1 className="mt-3 text-4xl">{t("acc.settings")}</h1>
      <p className="mt-1 text-charcoal-soft">{me.email}</p>

      <section className="mt-8" aria-labelledby="p-h"><h2 id="p-h" className="text-2xl">{t("acc.yourDetails")}</h2><div className="mt-3"><ProfileForm name={me.name} phone={me.phone ?? ""} /></div></section>
      <section className="mt-10" aria-labelledby="pw-h">
        <h2 id="pw-h" className="text-2xl">{t("acc.passwordTitle")}</h2>
        <p className="mt-1 text-sm text-charcoal-soft">{t("acc.passwordNote")} {channelLive("email") ? t("acc.resetHint") : t("acc.noReset")}</p>
        <div className="mt-3"><PasswordForm /></div>
      </section>
      <section className="mt-10" aria-labelledby="x-h">
        <h2 id="x-h" className="text-2xl">{t("acc.data")}</h2>
        <p className="mt-1 text-sm">{t("acc.dataLead")}</p>
        <p className="mt-3"><a href="/account/export" className="underline underline-offset-4">{t("acc.download")}</a></p>
      </section>
      <section className="mt-10" aria-labelledby="c-h">
        <h2 id="c-h" className="text-2xl">{t("acc.closeTitle")}</h2>
        <p className="mt-1 text-sm text-charcoal-soft">{t("acc.closeLead")}</p>
        <div className="mt-3"><CloseForm /></div>
      </section>
    </div>
  );
}

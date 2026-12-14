import type { Metadata } from "next";
import Link from "next/link";
import { t } from "@/lib/i18n";

export function generateMetadata(): Metadata {
  return { title: t("hwv.metaTitle"), description: t("hwv.metaDescription"), alternates: { canonical: "/how-we-verify" } };
}

export default function HowWeVerify() {
  const checks = [
    { name: t("check.received"), text: t("hwv.receivedText") },
    { name: t("check.reviewed"), text: t("hwv.reviewedText") },
    { name: t("check.inspected"), text: t("hwv.inspectedText") },
    { name: t("check.independent"), text: t("hwv.independentText") },
  ];
  return (
    <div className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
      <h1 className="text-5xl text-forest-800">{t("hwv.title")}</h1>
      <div className="mt-5 h-px w-20 bg-gold" aria-hidden="true" />
      <p className="mt-6 text-lg text-charcoal-soft">{t("hwv.intro")}</p>

      <h2 className="mt-12 text-3xl text-forest-800">{t("hwv.fourChecks")}</h2>
      <dl className="mt-4 divide-y divide-line border-y border-line">
        {checks.map((c) => (
          <div key={c.name} className="py-4">
            <dt className="text-xl font-medium">{c.name}</dt>
            <dd className="mt-1 text-charcoal-soft">{c.text}</dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-12 text-3xl text-forest-800">{t("hwv.markTitle")}</h2>
      <p className="mt-3">{t("hwv.markText")}</p>

      <h2 className="mt-12 text-3xl text-forest-800">{t("hwv.notTitle")}</h2>
      <ul className="mt-3 list-disc space-y-2 pl-6">
        <li>{t("hwv.not1")}</li>
        <li>{t("hwv.not2")}</li>
        <li>{t("hwv.not3")}</li>
      </ul>

      <h2 className="mt-12 text-3xl text-forest-800">{t("hwv.privateTitle")}</h2>
      <p className="mt-3">{t("hwv.privateText")}</p>

      <p className="mt-12 flex flex-wrap gap-6 text-sm">
        <Link className="underline underline-offset-4" href="/list-your-property">{t("hwv.list")}</Link>
        <Link className="underline underline-offset-4" href="/properties">{t("hwv.browse")}</Link>
      </p>
    </div>
  );
}

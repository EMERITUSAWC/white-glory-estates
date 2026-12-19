import Link from "next/link";
import type { PublicVerification } from "@/lib/verification/state";
import { t } from "@/lib/i18n";

/** Shows only checks that were really done. When there are none it says so plainly instead of staying silent. */
export function CheckedPanel({ v, closed }: { v: PublicVerification; closed: boolean }) {
  return (
    <section className="mt-10" aria-labelledby="checks-h">
      <h2 id="checks-h" className="text-3xl text-forest-800">{t("checks.title")}</h2>
      {v.checkedByTeam && (
        <p className="mt-3 inline-block rounded bg-forest-800 px-3 py-1.5 text-sm font-medium text-ivory">{t("checks.badge")}</p>
      )}
      {v.items.length > 0 ? (
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {v.items.map((i) => (
            <li key={i.step} className="py-3">
              <p className="font-medium">{i.label}</p>
              <p className="mt-0.5 text-sm text-charcoal-soft">{i.detail}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 max-w-prose">{closed ? t("checks.noneClosed") : t("checks.none")}</p>
      )}
      <p className="mt-3 max-w-prose text-sm text-charcoal-soft">
        {t("checks.note")}{" "}
        <Link href="/how-we-verify" className="underline underline-offset-4">{t("checks.how")}</Link>
      </p>
    </section>
  );
}

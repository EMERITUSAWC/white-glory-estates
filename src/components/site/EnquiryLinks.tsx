import { siteSettings, whatsappLink, mailLink } from "@/lib/site";
import { EnquiryForm } from "@/app/(site)/properties/[slug]/EnquiryForm";
import { t } from "@/lib/i18n";
import { enquiryFormLabels } from "@/app/(site)/properties/[slug]/labels";
import { turnstileSiteKey } from "@/lib/security/turnstile";

/** Contact buttons for one property. Shown only for contact details that have been configured. */
export function EnquiryLinks({ title, reference, url, closed, prefill }: { title: string; reference: string; url: string; closed: boolean; prefill?: { name: string; phone: string; email: string } }) {
  const site = siteSettings();
  const text = t(closed ? "contact.waClosed" : "contact.waLive", { title, reference, url });
  const labels = enquiryFormLabels();
  return (
    <div className="flex flex-col gap-4">
      <EnquiryForm propertyReference={reference} closed={closed} prefill={prefill} labels={labels} turnstileSiteKey={turnstileSiteKey()} />
      {(site.whatsapp || site.email) && <p className="text-center text-sm text-charcoal-soft">{t("contact.direct")}</p>}
      {site.whatsapp && (
        <a href={whatsappLink(site.whatsapp, text)} rel="noopener" className="rounded-md bg-forest-800 px-5 py-3 text-center text-base font-medium text-ivory hover:bg-forest-700">
          {closed ? t("contact.similar") : t("contact.whatsapp")}
        </a>
      )}
      {site.email && (
        <a href={mailLink(site.email, t("contact.emailSubject", { reference }), text)} className="rounded-md border border-forest-800 px-5 py-3 text-center text-base font-medium text-forest-800 hover:bg-forest-100">
          {t("contact.email")}
        </a>
      )}
    </div>
  );
}

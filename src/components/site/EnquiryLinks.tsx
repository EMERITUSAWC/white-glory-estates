import { siteSettings, whatsappLink, mailLink } from "@/lib/site";
import { EnquiryForm } from "@/app/(site)/properties/[slug]/EnquiryForm";

/** Contact buttons for one property. Shown only for contact details that have been configured. */
export function EnquiryLinks({ title, reference, url, closed, prefill }: { title: string; reference: string; url: string; closed: boolean; prefill?: { name: string; phone: string; email: string } }) {
  const site = siteSettings();
  const text = closed
    ? `Hello White Glory, I saw ${title} (${reference}) is no longer available. Do you have something similar? ${url}`
    : `Hello White Glory, I am interested in ${title} (${reference}). ${url}`;
  return (
    <div className="flex flex-col gap-4">
      <EnquiryForm propertyReference={reference} closed={closed} prefill={prefill} />
      {(site.whatsapp || site.email) && <p className="text-center text-sm text-charcoal-soft">Or contact us directly</p>}
      {site.whatsapp && (
        <a href={whatsappLink(site.whatsapp, text)} rel="noopener" className="rounded-md bg-forest-800 px-5 py-3 text-center text-base font-medium text-ivory hover:bg-forest-700">
          {closed ? "Ask about similar properties" : "Enquire on WhatsApp"}
        </a>
      )}
      {site.email && (
        <a href={mailLink(site.email, `Enquiry: ${reference}`, text)} className="rounded-md border border-forest-800 px-5 py-3 text-center text-base font-medium text-forest-800 hover:bg-forest-100">
          Email us
        </a>
      )}
    </div>
  );
}

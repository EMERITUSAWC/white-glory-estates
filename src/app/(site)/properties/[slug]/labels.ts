import { t } from "@/lib/i18n";

/** Wording for the enquiry form, worked out on the server and handed to the form, which runs in the browser. */
export function enquiryFormLabels() {
  return {
    thanks: t("enquiry.thanks"),
    next: t("enquiry.next"),
    follow: t("enquiry.follow"),
    reference: t("enquiry.reference", { reference: "{reference}" }),
    name: t("enquiry.name"),
    phone: t("enquiry.phone"),
    email: t("enquiry.email"),
    route: t("enquiry.route"),
    message: t("enquiry.message"),
    hintLive: t("enquiry.hintLive"),
    hintClosed: t("enquiry.hintClosed"),
    sending: t("enquiry.sending"),
    send: t("enquiry.send"),
    similar: t("contact.similar"),
    contact: { phone: t("enquiry.byPhone"), whatsapp: t("enquiry.byWhatsapp"), email: t("enquiry.byEmail") },
  };
}

export type EnquiryFormLabels = ReturnType<typeof enquiryFormLabels>;

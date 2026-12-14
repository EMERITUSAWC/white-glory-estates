import { siteLanguage, t, type MessageKey } from "@/lib/i18n";

const keys = [
  "doneTitle", "doneLead", "doneEmailed", "doneNotEmailed", "reference", "code", "keep", "track", "aboutYou", "fullName", "phone", "phoneHint",
  "email", "connection", "property", "want", "sell", "rentOut", "leaseIt", "kind", "type", "price", "optional", "currency", "rentPer", "choose",
  "month", "quarter", "year", "region", "city", "area", "tell", "tellHint", "agreement", "legalNote", "noDocs", "sending", "send",
] as const;

/** Wording for the owner form, worked out on the server and handed to the form, which runs in the browser. */
export function ownerFormLabels() {
  const out = Object.fromEntries(keys.map((k) => [k, t(`owner.${k}` as MessageKey)])) as Record<(typeof keys)[number], string>;
  return {
    ...out,
    /** Legal wording stays in the reviewed English until a lawyer approves a translation; say so on other languages. */
    showLegalNote: siteLanguage() !== "en",
    relationships: {
      owner: t("owner.rel.owner"),
      family_member: t("owner.rel.family"),
      caretaker_or_agent: t("owner.rel.caretaker"),
      developer: t("owner.rel.developer"),
    } as Record<string, string>,
    categories: { residential: t("category.residential"), land: t("category.land"), commercial: t("category.commercial") } as Record<string, string>,
  };
}

export type OwnerFormLabels = ReturnType<typeof ownerFormLabels>;

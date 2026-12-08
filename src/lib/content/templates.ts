import type { PageSlug } from "./constants";

/**
 * Starter text. It describes only what this website really does today. Anything the agency must state about itself
 * is a [[CONFIRM: ...]] marker. The page cannot go live until every marker is replaced, and the legal pages also
 * need a named reviewer. These drafts are not legal advice and must be read by a Ghanaian lawyer.
 */
export const STARTERS: Record<PageSlug, { title: string; description: string; body: string }> = {
  about: {
    title: "About White Glory Estates and Properties",
    description: "Who we are, how we list and check property in Ghana, and how to reach us.",
    body: `We list homes, land and commercial property across Ghana. Our own team lists, checks and handles every property you see on this website.

## How we work

- Owners send us their property through our form, or we meet them. Nothing appears on the website until a member of our team has read it.
- We record the checks we have really done on each property, with dates. A check that has not happened is never shown. Read [how we check a property](/how-we-verify).
- Title deeds, IDs and plans are kept in a private vault. They are never shown on this website.

## Who we are

[[CONFIRM: a short paragraph about the company: when it started, where the office is, and what kinds of property you handle]]

## Licence and registration

[[CONFIRM: the company's registered name and registration number, and its Real Estate Agency Council licence number]]

## Talk to us

See the [contact page](/contact), or [list your property](/list-your-property) with us.`,
  },
  contact: {
    title: "Contact us",
    description: "How to reach White Glory Estates and Properties, and when we reply.",
    body: `The quickest way to ask about a property is the enquiry form on its page. Our team reads every enquiry and replies on the number or email you gave us.

## Visit or write to us

[[CONFIRM: the office address, with a nearby landmark]]

## Opening hours

[[CONFIRM: office days and hours, and how soon an enquiry is normally answered]]

## Owners

If you want us to list your property, use the [owner form](/list-your-property). You will get a tracking code, so you can see where your submission stands.`,
  },
  privacy: {
    title: "Privacy policy",
    description: "What personal information White Glory Estates and Properties collects, why, who sees it and how to ask us about it.",
    body: `This policy explains what we do with personal information on this website. We handle it under the Data Protection Act, 2012 (Act 843) of Ghana.

## Who is responsible

[[CONFIRM: the registered company name, address and Data Protection Commission registration number]]

## What we collect, and why

- **Enquiries:** your name, phone number, email (if you give one) and message, with the property you asked about. We use them to reply, arrange viewings and follow up.
- **Customer accounts:** your name, email, phone (optional) and a password. We store the password in a scrambled form, so we cannot read it. We use the account to show your saved properties and your enquiries.
- **Property owners:** the details you put in the owner form and any documents you hand to our team. Documents are kept in a private vault. Only staff whose job needs them can open them, and each time one is opened it is recorded.
- **Our records:** staff actions on the system are written to a log that cannot be changed. It records who did what and when.

## Cookies

We use only the cookies needed to keep you signed in. We do not run advertising or tracking cookies, and we do not track which pages you visit.

## Who sees your information

Our staff, according to their role. We do not sell personal information. [[CONFIRM: any outside service that handles personal information for us, such as hosting, email or WhatsApp, and the country it is in]]

## How long we keep it

[[CONFIRM: how long enquiries, owner submissions and closed accounts are kept, and why]]

## Your rights

You can ask us what we hold about you, ask us to correct it, object to how we use it, or ask us to erase it where the law allows. If you have an account, you can download your data and close the account yourself from the account settings. Closing an account erases your name, phone and email. Enquiry records are kept as business records.

## Questions and complaints

[[CONFIRM: the email or phone number for privacy questions]]. You can also complain to the Data Protection Commission of Ghana.`,
  },
  terms: {
    title: "Terms of use",
    description: "The rules for using the White Glory Estates and Properties website, and what our listings do and do not promise.",
    body: `By using this website you agree to these terms. If you do not agree, please do not use it.

## What the listings are

- Property details, prices and photos come from the owner and our team. Prices and availability can change without notice.
- A listing is an invitation to enquire. It is not an offer that binds us or the owner.
- Land measurements, boundaries and the type of title are what the owner told us unless the page says we checked them.

## Our checks

The checks shown on a property page are the ones our team has recorded, with dates. They are not a legal opinion and not a guarantee that the seller owns the property. See [how we check a property](/how-we-verify). Before you pay for any property, ask your own lawyer to search the title and confirm who may sell it.

## Fees

[[CONFIRM: how the agency is paid: who pays commission, how much or how it is worked out, and when it falls due]]

## Using the website

- Give true details when you send an enquiry or open an account.
- Keep your password private. You are responsible for what happens under your account.
- Do not misuse the website, try to break into it, or copy listings in bulk.

## Limits on what we promise

[[CONFIRM: the wording on the limit of the agency's liability, written or approved by a lawyer]]

## Law

These terms are governed by the laws of Ghana.

## Changes and contact

We may change these terms. The version on this page is the one that applies. [[CONFIRM: contact details for questions about these terms]]`,
  },
};

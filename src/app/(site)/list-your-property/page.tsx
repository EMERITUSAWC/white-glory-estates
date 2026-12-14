import Link from "next/link";
import { OwnerForm } from "./OwnerForm";
import { enabledCurrencies } from "@/lib/locale";

export const metadata = {
  title: "List your property with us",
  description: "Tell us about your house, land or commercial property. Our team will contact you and explain how we check and list it.",
  alternates: { canonical: "/list-your-property" },
};

export default function ListYourProperty() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
      <h1 className="text-5xl text-forest-800">List your property with us</h1>
      <div className="mt-5 h-px w-20 bg-gold" aria-hidden="true" />
      <p className="mt-6 text-lg text-charcoal-soft">
        Tell us about your house, land or commercial property. A member of our team will contact you, look at what you have, and explain what we need. Sending this form does not publish anything.
      </p>
      <p className="mt-3 text-sm">
        Want to know how we check a property before it carries our badge? <Link className="underline underline-offset-4" href="/how-we-verify">Read how we verify</Link>.
        Already sent a form? <Link className="underline underline-offset-4" href="/list-your-property/track">Track it here</Link>.
      </p>
      <div className="mt-10"><OwnerForm currencies={enabledCurrencies()} /></div>
    </div>
  );
}

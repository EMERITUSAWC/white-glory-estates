import Link from "next/link";
import { TrackForm } from "./TrackForm";
import { t } from "@/lib/i18n";

export const metadata = { title: "Track your submission", robots: { index: false, follow: false } };

export default async function Track({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { ref } = await searchParams;
  const initialRef = /^SUB-\d{6}$/.test(ref ?? "") ? ref! : "";
  return (
    <div className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
      <h1 className="text-5xl text-forest-800">{t("track.title")}</h1>
      <div className="mt-5 h-px w-20 bg-gold" aria-hidden="true" />
      <p className="mt-6 text-charcoal-soft">{t("track.lead")}</p>
      <div className="mt-8"><TrackForm initialRef={initialRef} /></div>
      <p className="mt-10 text-sm"><Link className="underline underline-offset-4" href="/list-your-property">{t("track.newOne")}</Link></p>
    </div>
  );
}

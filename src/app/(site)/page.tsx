import Link from "next/link";
import { db } from "@/db/client";
import { getStorage } from "@/lib/storage";
import { searchPublic } from "@/lib/property/public";
import { PropertyCard } from "@/components/site/PropertyCard";
import { SearchForm } from "@/components/site/SearchForm";
import { safeJson, siteSettings } from "@/lib/site";
import { formatNumber } from "@/lib/locale";

// Reads live listings, so it is built on each request.
export const dynamic = "force-dynamic";

export const metadata = {
  title: { absolute: "White Glory Estates and Properties | Property in Ghana" },
  description: "Homes, land and commercial property across Ghana, listed and handled by our own team.",
  alternates: { canonical: "/" },
};

export default async function Home() {
  const latest = await searchPublic(db, getStorage(), {}, 6);
  const site = siteSettings();
  const org = {
    "@context": "https://schema.org",
    "@type": "RealEstateAgent",
    name: site.name,
    url: site.url,
    areaServed: { "@type": "Country", name: "Ghana" },
    ...(site.email ? { email: site.email } : {}),
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJson(org) }} />
      <section className="bg-forest-900 text-ivory">
        <div className="mx-auto max-w-6xl px-5 pb-16 pt-14 sm:px-8 sm:pt-20">
          <h1 className="max-w-3xl text-5xl leading-[1.04] sm:text-7xl">Property in Ghana, handled with care.</h1>
          <div className="mt-6 h-px w-24 bg-gold" aria-hidden="true" />
          <p className="mt-6 max-w-xl text-lg text-ivory/80">Homes, land and commercial space to buy, rent or lease. Every listing is added and managed by our own team, and each page shows which checks we have done.</p>
          <div className="mt-10">
            <SearchForm f={{}} tone="dark" />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pt-16 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-4xl text-forest-800">{latest.total > 0 ? "Latest properties" : "Properties"}</h2>
          {latest.total > 0 && <Link href="/properties" className="text-sm underline underline-offset-4">See all {formatNumber(latest.total)}</Link>}
        </div>
        {latest.items.length > 0 ? (
          <ul className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {latest.items.map((p, i) => (
              <li key={p.slug}><PropertyCard p={p} priority={i < 3} /></li>
            ))}
          </ul>
        ) : (
          <div className="mt-6 rounded-lg border border-line bg-ivory-deep p-8">
            <h3 className="text-2xl text-forest-800">Our first listings are being prepared</h3>
            <p className="mt-2 max-w-xl text-charcoal-soft">We add a property only after our team has reviewed it. Please check back soon.</p>
          </div>
        )}
      </section>

      <section className="mx-auto mt-20 max-w-6xl px-5 sm:px-8">
        <h2 className="text-4xl text-forest-800">Start with what you need</h2>
        <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { href: "/for-sale", title: "Buy", text: "Houses, apartments, land and commercial property for sale." },
            { href: "/for-rent", title: "Rent", text: "Apartments, houses, offices and shops to rent." },
            { href: "/properties?category=land", title: "Land", text: "Plots and larger parcels, with the owner's stated details." },
            { href: "/list-your-property", title: "List with us", text: "Own a property you want to sell or let? Tell us about it." },
          ].map((c) => (
            <li key={c.href}>
              <Link href={c.href} className="block h-full rounded-lg border border-line bg-white p-6 hover:border-forest-700">
                <span className="font-display text-3xl text-forest-800">{c.title}</span>
                <span className="mt-2 block text-charcoal-soft">{c.text}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

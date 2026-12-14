import Link from "next/link";
import type { Metadata } from "next";
import { db } from "@/db/client";
import { getStorage } from "@/lib/storage";
import { parsePublicFilter, searchPublic, type PublicFilter } from "@/lib/property/public";
import type { ListingType } from "@/lib/property/lifecycle";
import { PropertyCard } from "@/components/site/PropertyCard";
import { SearchForm } from "@/components/site/SearchForm";
import { Pagination } from "@/components/site/Pagination";
import { formatNumber } from "@/lib/locale";

type Raw = Record<string, string | string[] | undefined>;

/** Only the plain, unfiltered list of a section is worth showing in Google. Every filtered or sorted view is a duplicate of it. */
export function isPlainBrowse(f: PublicFilter, fixed?: ListingType) {
  const keys = Object.keys(f).filter((k) => f[k as keyof PublicFilter] !== undefined && k !== "page" && !(k === "listing" && f.listing === fixed));
  return keys.length === 0 && (f.page ?? 1) === 1;
}

export function resultsMetadata(raw: Raw, base: string, title: string, description: string, fixed?: ListingType): Metadata {
  const f = parsePublicFilter(raw);
  if (fixed) f.listing = fixed;
  return {
    title,
    description,
    alternates: { canonical: base },
    robots: isPlainBrowse(f, fixed) ? { index: true, follow: true } : { index: false, follow: true },
    openGraph: { title, description, url: base, type: "website" },
  };
}

function paramsOf(f: PublicFilter, fixed?: ListingType): Record<string, string> {
  const p: Record<string, string> = {};
  if (f.listing && f.listing !== fixed) p.listing = f.listing;
  if (f.category) p.category = f.category;
  if (f.type) p.type = f.type;
  if (f.region) p.region = f.region;
  if (f.city) p.city = f.city;
  if (f.q) p.q = f.q;
  if (f.minPrice !== undefined) p.min = String(f.minPrice);
  if (f.maxPrice !== undefined) p.max = String(f.maxPrice);
  if (f.currency && (f.minPrice !== undefined || f.maxPrice !== undefined)) p.currency = f.currency;
  if (f.beds) p.beds = String(f.beds);
  if (f.scope === "closed") p.closed = "1";
  if (f.sort && f.sort !== "newest") p.sort = f.sort;
  return p;
}

export async function Results({ raw, base, heading, intro, fixed }: { raw: Raw; base: string; heading: string; intro: string; fixed?: ListingType }) {
  const f = parsePublicFilter(raw);
  if (fixed) f.listing = fixed;
  const r = await searchPublic(db, getStorage(), f);
  const params = paramsOf(f, fixed);
  const closed = f.scope === "closed";
  const sortLink = (value: string, label: string) => {
    const q = new URLSearchParams({ ...params, sort: value });
    if (value === "newest") q.delete("sort");
    const active = (f.sort ?? "newest") === value;
    const s = q.toString();
    return (
      <Link key={value} href={s ? `${base}?${s}` : base} aria-current={active ? "true" : undefined} className={`rounded-full border px-3.5 py-1.5 text-sm ${active ? "border-forest-800 bg-forest-800 text-ivory" : "border-line bg-white hover:bg-forest-100"}`}>
        {label}
      </Link>
    );
  };
  const toggle = new URLSearchParams(params);
  if (closed) toggle.delete("closed");
  else toggle.set("closed", "1");
  toggle.delete("page");
  return (
    <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <h1 className="text-4xl text-forest-800 sm:text-5xl">{closed ? "Recently sold and let" : heading}</h1>
      <p className="mt-3 max-w-2xl text-charcoal-soft">{closed ? "Properties we have recently sold, rented or leased. They are shown so you can see the kind of homes and land we handle." : intro}</p>
      <div className="mt-8">
        <SearchForm f={f} action={base} />
      </div>
      <div className="mt-10 flex flex-wrap items-center justify-between gap-4">
        <p aria-live="polite" className="text-charcoal-soft">
          {r.total === 0 ? "No properties found" : `${formatNumber(r.total)} ${r.total === 1 ? "property" : "properties"}`}
        </p>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Sort results">
          {sortLink("newest", "Newest")}
          {sortLink("price_low", "Price: low to high")}
          {sortLink("price_high", "Price: high to low")}
        </div>
      </div>
      {r.items.length > 0 ? (
        <ul className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {r.items.map((p, i) => (
            <li key={p.slug}><PropertyCard p={p} priority={i < 3} /></li>
          ))}
        </ul>
      ) : (
        <div className="mt-6 rounded-lg border border-line bg-ivory-deep p-8">
          <h2 className="text-2xl text-forest-800">{Object.keys(params).length ? "Nothing matches that search yet" : closed ? "Nothing has been completed yet" : "No properties are listed right now"}</h2>
          <p className="mt-2 max-w-xl text-charcoal-soft">
            {Object.keys(params).length ? "Try a wider price range, a different region, or clear the search to see everything." : "New properties are added as our team checks them. Please come back soon."}
          </p>
          {Object.keys(params).length > 0 && <Link href={base} className="mt-4 inline-block underline">Clear search</Link>}
        </div>
      )}
      <Pagination base={base} params={params} page={r.page} pages={r.pages} />
      <p className="mt-10 text-sm">
        <Link className="underline underline-offset-4" href={`${base}${toggle.toString() ? `?${toggle}` : ""}`}>
          {closed ? "Back to properties you can enquire about" : "See recently sold and let properties"}
        </Link>
      </p>
    </div>
  );
}

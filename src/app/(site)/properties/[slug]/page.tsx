import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db/client";
import { getStorage } from "@/lib/storage";
import { getPublicBySlug, jsonLd, placeText, similarPublic } from "@/lib/property/public";
import { parseVideoUrl } from "@/lib/media/video";
import { Gallery, type GalleryPhoto, type GalleryVideo } from "@/components/site/Gallery";
import { EnquiryLinks } from "@/components/site/EnquiryLinks";
import { PropertyCard } from "@/components/site/PropertyCard";
import { CheckedPanel } from "@/components/site/CheckedPanel";
import { safeJson, siteSettings } from "@/lib/site";
import { currentCustomerId } from "@/lib/auth/cookies";
import { getProfile, isSaved } from "@/lib/customer/service";
import { propertyIdByReference } from "@/lib/property/public";
import { SaveButton } from "@/components/site/SaveButton";

export const dynamic = "force-dynamic";

const LISTING_WORD = { sale: "For sale", rent: "To rent", lease: "To lease" } as const;
const FURNISHING_WORD: Record<string, string> = { unfurnished: "Unfurnished", semi_furnished: "Semi-furnished", furnished: "Furnished" };

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const p = await getPublicBySlug(db, getStorage(), slug);
  if (!p) return { title: "Property not found", robots: { index: false, follow: false } };
  const description = p.description.replace(/\s+/g, " ").slice(0, 155);
  const photo = p.media.find((m) => m.kind === "photo" && m.urls);
  const title = `${p.title}${p.statusLabel && p.closed ? ` (${p.statusLabel})` : ""}`;
  return {
    title,
    description,
    alternates: { canonical: `/properties/${p.slug}` },
    openGraph: { title, description, type: "website", url: `/properties/${p.slug}`, ...(photo?.urls ? { images: [{ url: photo.urls.large, width: photo.width ?? undefined, height: photo.height ?? undefined }] } : {}) },
    twitter: { card: photo ? "summary_large_image" : "summary", title, description },
  };
}

export default async function PropertyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const storage = getStorage();
  const p = await getPublicBySlug(db, storage, slug);
  if (!p) notFound();
  const similar = await similarPublic(db, storage, p);
  const site = siteSettings();
  const customerId = await currentCustomerId();
  const profile = customerId ? await getProfile(db, customerId) : null;
  const propertyId = profile ? await propertyIdByReference(db, p.reference) : null;
  const saved = profile && propertyId ? await isSaved(db, profile.userId, propertyId) : false;
  const photos: GalleryPhoto[] = p.media
    .filter((m) => m.kind === "photo" && m.urls)
    .map((m) => ({ id: m.id, ...m.urls!, width: m.width, height: m.height, alt: m.altText || `${p.title}` }));
  const videos: GalleryVideo[] = p.media.flatMap((m) => {
    const link = m.video ? parseVideoUrl(m.video.watchUrl) : null;
    return link ? [{ id: m.id, provider: link.provider, watchUrl: link.watchUrl, embedUrl: link.embedUrl, caption: m.caption }] : [];
  });
  const facts: [string, string][] = [
    ["Reference", p.reference],
    ["Type", p.propertyTypeLabel],
    ...(p.bedrooms ? [["Bedrooms", String(p.bedrooms)] as [string, string]] : []),
    ...(p.bathrooms ? [["Bathrooms", String(p.bathrooms)] as [string, string]] : []),
    ...(p.parkingSpaces ? [["Parking spaces", String(p.parkingSpaces)] as [string, string]] : []),
    ...(p.buildingSizeSqm ? [["Building size", `${p.buildingSizeSqm.toLocaleString("en-GB")} m²`] as [string, string]] : []),
    ...(p.landSizeSqm ? [["Land size", `${p.landSizeSqm.toLocaleString("en-GB")} m²`] as [string, string]] : []),
    ...(p.furnishing ? [["Furnishing", FURNISHING_WORD[p.furnishing] ?? p.furnishing] as [string, string]] : []),
    ...(p.postedAt ? [["Listed", p.postedAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })] as [string, string]] : []),
  ];
  const paragraphs = p.description.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
  const url = `${site.url}/properties/${p.slug}`;
  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJson(jsonLd(p, site.url)) }} />
      <nav aria-label="Breadcrumb" className="text-sm text-charcoal-soft">
        <Link href="/" className="hover:underline">Home</Link> / <Link href="/properties" className="hover:underline">Properties</Link>
      </nav>
      {p.closed && (
        <div role="status" className="mt-4 rounded-md border border-gold bg-ivory-deep px-5 py-4">
          <p className="font-medium text-forest-800">This property has been {p.statusLabel?.toLowerCase()}.</p>
          <p className="mt-1 text-sm text-charcoal-soft">It is shown here as a record of what we handle. You can still ask us about similar properties.</p>
        </div>
      )}
      {!p.closed && p.statusLabel && (
        <div role="status" className="mt-4 rounded-md border border-gold bg-ivory-deep px-5 py-3 text-sm">
          <span className="font-medium text-forest-800">{p.statusLabel}.</span> {p.status === "reserved" ? "Someone has reserved this property." : "An offer is being discussed on this property."} You can still ask us about it.
        </div>
      )}
      <header className="mt-6">
        <p className="text-sm font-medium text-gold">{LISTING_WORD[p.listingType]}</p>
        <h1 className="mt-1 text-4xl leading-tight text-forest-800 sm:text-5xl">{p.title}</h1>
        <p className="mt-2 text-charcoal-soft">{placeText(p)}</p>
      </header>
      <div className="mt-6 grid gap-10 lg:grid-cols-[1.6fr_1fr]">
        <div>
          <Gallery title={p.title} photos={photos} videos={videos} closed={p.closed} />
          <section className="mt-10">
            <h2 className="text-3xl text-forest-800">About this property</h2>
            <div className="mt-3 max-w-prose space-y-4 leading-relaxed">
              {paragraphs.map((t, n) => (
                <p key={n}>{t}</p>
              ))}
            </div>
          </section>
          {p.features.length > 0 && (
            <section className="mt-10">
              <h2 className="text-3xl text-forest-800">Features</h2>
              <ul className="mt-3 grid gap-x-8 gap-y-2 sm:grid-cols-2">
                {p.features.map((f) => (
                  <li key={f} className="border-b border-line py-2">{f}</li>
                ))}
              </ul>
            </section>
          )}
          {p.land.length > 0 && (
            <section className="mt-10">
              <h2 className="text-3xl text-forest-800">Land details</h2>
              <dl className="mt-3 divide-y divide-line border-y border-line">
                {p.land.map((l) => (
                  <div key={l.label} className="grid gap-1 py-3 sm:grid-cols-[1fr_2fr]">
                    <dt className="text-charcoal-soft">{l.label}</dt>
                    <dd>{l.value}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-sm text-charcoal-soft">Land details are as given by the owner. They are not a legal check of ownership. Always have a lawyer and the Lands Commission confirm the title before you pay.</p>
            </section>
          )}
          <CheckedPanel v={p.verification} closed={p.closed} />
        </div>
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <div className="rounded-lg border border-line bg-white p-6">
            <p className="font-display text-4xl text-forest-800">{p.price ?? "Price on request"}</p>
            <div className="mt-5">
              <EnquiryLinks title={p.title} reference={p.reference} url={url} closed={p.closed} prefill={profile ? { name: profile.name, phone: profile.phone ?? "", email: profile.email } : undefined} />
            </div>
            <div className="mt-4">
              <SaveButton reference={p.reference} back={`/properties/${p.slug}`} saved={saved} />
              {!profile && <p className="mt-2 text-center text-xs text-charcoal-soft">You will be asked to sign in or create a free account.</p>}
            </div>
          </div>
          <dl className="mt-6 divide-y divide-line rounded-lg border border-line bg-white px-6">
            {facts.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 py-3 text-sm">
                <dt className="text-charcoal-soft">{k}</dt>
                <dd className="text-right font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>
      {similar.length > 0 && (
        <section className="mt-16" aria-labelledby="similar">
          <h2 id="similar" className="text-3xl text-forest-800">Similar properties</h2>
          <ul className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {similar.map((s) => (
              <li key={s.slug}><PropertyCard p={s} /></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

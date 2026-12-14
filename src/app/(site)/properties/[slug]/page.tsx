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
import { AreaMap } from "@/components/site/AreaMap";
import { safeJson, siteSettings } from "@/lib/site";
import { currentCustomerId } from "@/lib/auth/cookies";
import { getProfile, isSaved } from "@/lib/customer/service";
import { propertyIdByReference } from "@/lib/property/public";
import { SaveButton } from "@/components/site/SaveButton";
import { formatDate, formatNumber } from "@/lib/locale";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

const LISTING_WORD = { sale: "card.sale", rent: "card.rent", lease: "card.lease" } as const;
const FURNISHING_WORD = { unfurnished: "prop.unfurnished", semi_furnished: "prop.semiFurnished", furnished: "prop.furnished" } as const;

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
    [t("prop.reference"), p.reference],
    [t("prop.type"), p.propertyTypeLabel],
    ...(p.bedrooms ? [[t("prop.bedrooms"), String(p.bedrooms)] as [string, string]] : []),
    ...(p.bathrooms ? [[t("prop.bathrooms"), String(p.bathrooms)] as [string, string]] : []),
    ...(p.parkingSpaces ? [[t("prop.parking"), String(p.parkingSpaces)] as [string, string]] : []),
    ...(p.buildingSizeSqm ? [[t("prop.buildingSize"), `${formatNumber(p.buildingSizeSqm)} m²`] as [string, string]] : []),
    ...(p.landSizeSqm ? [[t("prop.landSize"), `${formatNumber(p.landSizeSqm)} m²`] as [string, string]] : []),
    ...(p.furnishing ? [[t("prop.furnishing"), p.furnishing in FURNISHING_WORD ? t(FURNISHING_WORD[p.furnishing as keyof typeof FURNISHING_WORD]) : p.furnishing] as [string, string]] : []),
    ...(p.postedAt ? [[t("prop.listed"), formatDate(p.postedAt, "long")] as [string, string]] : []),
  ];
  const paragraphs = p.description.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
  const url = `${site.url}/properties/${p.slug}`;
  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJson(jsonLd(p, site.url)) }} />
      <nav aria-label="Breadcrumb" className="text-sm text-charcoal-soft">
        <Link href="/" className="hover:underline">{t("prop.home")}</Link> / <Link href="/properties" className="hover:underline">{t("prop.properties")}</Link>
      </nav>
      {p.closed && (
        <div role="status" className="mt-4 rounded-md border border-gold bg-ivory-deep px-5 py-4">
          <p className="font-medium text-forest-800">{t("prop.closedTitle", { status: p.statusLabel?.toLowerCase() ?? "" })}</p>
          <p className="mt-1 text-sm text-charcoal-soft">{t("prop.closedText")}</p>
        </div>
      )}
      {!p.closed && p.statusLabel && (
        <div role="status" className="mt-4 rounded-md border border-gold bg-ivory-deep px-5 py-3 text-sm">
          <span className="font-medium text-forest-800">{p.statusLabel}.</span> {p.status === "reserved" ? t("prop.reserved") : t("prop.underOffer")} {t("prop.stillAsk")}
        </div>
      )}
      <header className="mt-6">
        <p className="text-sm font-medium text-gold">{t(LISTING_WORD[p.listingType])}</p>
        <h1 className="mt-1 text-4xl leading-tight text-forest-800 sm:text-5xl">{p.title}</h1>
        <p className="mt-2 text-charcoal-soft">{placeText(p)}</p>
      </header>
      <div className="mt-6 grid gap-10 lg:grid-cols-[1.6fr_1fr]">
        <div>
          <Gallery title={p.title} photos={photos} videos={videos} closed={p.closed} />
          <section className="mt-10">
            <h2 className="text-3xl text-forest-800">{t("prop.about")}</h2>
            <div className="mt-3 max-w-prose space-y-4 leading-relaxed">
              {paragraphs.map((para, n) => (
                <p key={n}>{para}</p>
              ))}
            </div>
          </section>
          {p.features.length > 0 && (
            <section className="mt-10">
              <h2 className="text-3xl text-forest-800">{t("prop.features")}</h2>
              <ul className="mt-3 grid gap-x-8 gap-y-2 sm:grid-cols-2">
                {p.features.map((f) => (
                  <li key={f} className="border-b border-line py-2">{f}</li>
                ))}
              </ul>
            </section>
          )}
          {p.land.length > 0 && (
            <section className="mt-10">
              <h2 className="text-3xl text-forest-800">{t("prop.land")}</h2>
              <dl className="mt-3 divide-y divide-line border-y border-line">
                {p.land.map((l) => (
                  <div key={l.label} className="grid gap-1 py-3 sm:grid-cols-[1fr_2fr]">
                    <dt className="text-charcoal-soft">{l.label}</dt>
                    <dd>{l.value}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-sm text-charcoal-soft">{t("prop.landNote")}</p>
            </section>
          )}
          {p.area && <AreaMap area={p.area} place={placeText(p) || p.title} />}
          <CheckedPanel v={p.verification} closed={p.closed} />
        </div>
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <div className="rounded-lg border border-line bg-white p-6">
            <p className="font-display text-4xl text-forest-800">{p.price ?? t("card.onRequest")}</p>
            <div className="mt-5">
              <EnquiryLinks title={p.title} reference={p.reference} url={url} closed={p.closed} prefill={profile ? { name: profile.name, phone: profile.phone ?? "", email: profile.email } : undefined} />
            </div>
            <div className="mt-4">
              <SaveButton reference={p.reference} back={`/properties/${p.slug}`} saved={saved} />
              {!profile && <p className="mt-2 text-center text-xs text-charcoal-soft">{t("prop.saveNote")}</p>}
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
          <h2 id="similar" className="text-3xl text-forest-800">{t("prop.similar")}</h2>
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

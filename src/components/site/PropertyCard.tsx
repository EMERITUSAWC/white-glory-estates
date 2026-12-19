import Link from "next/link";
import type { PublicCard } from "@/lib/property/public";
import { placeText } from "@/lib/property/public";
import { formatNumber } from "@/lib/locale";
import { t } from "@/lib/i18n";

const LISTING_WORD = { sale: "card.sale", rent: "card.rent", lease: "card.lease" } as const;

export function PropertyCard({ p, priority = false }: { p: PublicCard; priority?: boolean }) {
  const facts: string[] = [];
  if (p.bedrooms) facts.push(t("card.beds", { n: p.bedrooms }));
  if (p.bathrooms) facts.push(t("card.baths", { n: p.bathrooms }));
  if (p.buildingSizeSqm) facts.push(`${formatNumber(p.buildingSizeSqm)} m²`);
  if (p.category === "land" && p.landSizeSqm) facts.push(t("card.plot", { size: formatNumber(p.landSizeSqm) }));
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-lg border border-line bg-white">
      <div className="relative aspect-[4/3] overflow-hidden bg-forest-100">
        {p.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={p.cover.medium}
            srcSet={`${p.cover.thumb} 480w, ${p.cover.medium} 960w`}
            sizes="(min-width: 1024px) 360px, (min-width: 640px) 45vw, 100vw"
            alt={p.cover.alt}
            width={p.cover.width ?? undefined}
            height={p.cover.height ?? undefined}
            loading={priority ? "eager" : "lazy"}
            className={`h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] ${p.closed ? "grayscale-[35%]" : ""}`}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-charcoal-soft">{t("card.noPhoto")}</div>
        )}
        <span className="absolute left-3 top-3 rounded bg-forest-900/90 px-2.5 py-1 text-xs font-medium text-ivory">{t(LISTING_WORD[p.listingType])}</span>
        {p.statusLabel && <span className="absolute right-3 top-3 rounded bg-gold px-2.5 py-1 text-xs font-semibold text-forest-950">{p.statusLabel}</span>}
        {p.featured && !p.closed && !p.statusLabel && <span className="absolute right-3 top-3 rounded bg-ivory px-2.5 py-1 text-xs font-semibold text-forest-800">{t("card.featured")}</span>}
      </div>
      <div className="flex flex-1 flex-col p-5">
        <p className="font-display text-2xl text-forest-800">{p.price ?? t("card.onRequest")}</p>
        <h3 className="mt-1 text-lg leading-snug">
          <Link href={`/properties/${p.slug}`} className="after:absolute after:inset-0 hover:underline">{p.title}</Link>
        </h3>
        <p className="mt-1 text-sm text-charcoal-soft">{placeText(p)}</p>
        <p className="mt-3 text-sm text-charcoal-soft">{p.propertyTypeLabel}{facts.length ? ` · ${facts.join(" · ")}` : ""}</p>
        {p.checkedByTeam && <p className="mt-3 text-xs font-medium text-forest-800">{t("card.checked")}</p>}
      </div>
    </article>
  );
}

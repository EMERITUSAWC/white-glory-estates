import { t } from "@/lib/i18n";

/** The OpenStreetMap address that shows a rough area around a point. No marker, so the exact spot is never shown. */
export function areaMapUrl(lat: number, lng: number): string {
  const f = (n: number) => n.toFixed(4);
  const bbox = [f(lng - 0.012), f(lat - 0.008), f(lng + 0.012), f(lat + 0.008)].join(",");
  return `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik`;
}

export function largerMapUrl(lat: number, lng: number): string {
  return `https://www.openstreetmap.org/#map=15/${lat.toFixed(2)}/${lng.toFixed(2)}`;
}

/** Shows the general area of a property. `area` is already rounded to about 1 km before it reaches this page. */
export function AreaMap({ area, place }: { area: { lat: number; lng: number }; place: string }) {
  return (
    <section className="mt-10" aria-labelledby="where">
      <h2 id="where" className="text-3xl text-forest-800">{t("prop.mapTitle")}</h2>
      <div className="mt-3 overflow-hidden border border-line">
        <iframe
          src={areaMapUrl(area.lat, area.lng)}
          title={t("prop.mapFrameTitle", { place })}
          className="block h-72 w-full"
          loading="lazy"
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-popups"
        />
      </div>
      <p className="mt-3 text-sm text-charcoal-soft">
        {t("prop.mapNote")}{" "}
        <a href={largerMapUrl(area.lat, area.lng)} target="_blank" rel="noopener noreferrer" className="underline">{t("prop.mapLarger")}</a>
      </p>
    </section>
  );
}

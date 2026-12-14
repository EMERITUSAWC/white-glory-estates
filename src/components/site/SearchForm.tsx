import { CATEGORIES, PROPERTY_TYPES, REGIONS } from "@/lib/property/constants";
import type { PublicFilter } from "@/lib/property/public";
import { currencyOptionLabel, defaultCurrency, enabledCurrencies } from "@/lib/locale";

const sel = "mt-1 w-full rounded-md border border-line bg-white px-3 py-2.5 text-base";
const lab = "block text-sm font-medium text-charcoal";

/** A plain GET form: every search is a shareable address that works without scripts. */
export function SearchForm({ f, action = "/properties", tone = "light" }: { f: PublicFilter; action?: string; tone?: "light" | "dark" }) {
  const types = Object.entries(PROPERTY_TYPES).flatMap(([cat, list]) => list.map((t) => ({ ...t, cat })));
  return (
    <form action={action} method="get" className={`rounded-lg p-5 sm:p-6 ${tone === "dark" ? "bg-ivory text-charcoal shadow-xl" : "border border-line bg-ivory-deep"}`}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className={lab}>
          Looking to
          <select name="listing" defaultValue={f.listing ?? ""} className={sel}>
            <option value="">Buy, rent or lease</option>
            <option value="sale">Buy</option>
            <option value="rent">Rent</option>
            <option value="lease">Lease</option>
          </select>
        </label>
        <label className={lab}>
          Kind of property
          <select name="type" defaultValue={f.type ?? ""} className={sel}>
            <option value="">Any kind</option>
            {CATEGORIES.map((c) => (
              <optgroup key={c} label={c[0].toUpperCase() + c.slice(1)}>
                {types.filter((t) => t.cat === c).map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className={lab}>
          Region
          <select name="region" defaultValue={f.region ?? ""} className={sel}>
            <option value="">Anywhere in Ghana</option>
            {REGIONS.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </label>
        <label className={lab}>
          Search
          <input name="q" defaultValue={f.q ?? ""} maxLength={80} placeholder="Area, street or reference" className={sel} />
        </label>
        <label className={lab}>
          Minimum price
          <input name="min" inputMode="numeric" defaultValue={f.minPrice ?? ""} placeholder="0" className={sel} />
        </label>
        <label className={lab}>
          Maximum price
          <input name="max" inputMode="numeric" defaultValue={f.maxPrice ?? ""} placeholder="No limit" className={sel} />
        </label>
        <label className={lab}>
          Currency
          <select name="currency" defaultValue={f.currency ?? defaultCurrency()} className={sel}>
            {enabledCurrencies().map((c) => <option key={c} value={c}>{currencyOptionLabel(c)}</option>)}
          </select>
        </label>
        <label className={lab}>
          Bedrooms
          <select name="beds" defaultValue={f.beds ?? ""} className={sel}>
            <option value="">Any</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>{n}+</option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button type="submit" className="rounded-md bg-forest-800 px-6 py-3 text-base font-medium text-ivory hover:bg-forest-700">Search properties</button>
        {f.scope === "closed" && <input type="hidden" name="closed" value="1" />}
        <a href={action} className="text-sm underline-offset-4 hover:underline">Clear search</a>
      </div>
    </form>
  );
}

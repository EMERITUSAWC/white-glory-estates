import { CATEGORIES, PROPERTY_TYPES, REGIONS } from "@/lib/property/constants";
import type { PublicFilter } from "@/lib/property/public";
import { currencyOptionLabel, defaultCurrency, enabledCurrencies } from "@/lib/locale";
import { t, type MessageKey } from "@/lib/i18n";

const sel = "mt-1 w-full rounded-md border border-line bg-white px-3 py-2.5 text-base";
const lab = "block text-sm font-medium text-charcoal";

/** A plain GET form: every search is a shareable address that works without scripts. */
export function SearchForm({ f, action = "/properties", tone = "light" }: { f: PublicFilter; action?: string; tone?: "light" | "dark" }) {
  const types = Object.entries(PROPERTY_TYPES).flatMap(([cat, list]) => list.map((pt) => ({ ...pt, cat })));
  return (
    <form action={action} method="get" className={`rounded-lg p-5 sm:p-6 ${tone === "dark" ? "bg-ivory text-charcoal shadow-xl" : "border border-line bg-ivory-deep"}`}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className={lab}>
          {t("search.lookingTo")}
          <select name="listing" defaultValue={f.listing ?? ""} className={sel}>
            <option value="">{t("search.anyListing")}</option>
            <option value="sale">{t("search.buy")}</option>
            <option value="rent">{t("search.rent")}</option>
            <option value="lease">{t("search.lease")}</option>
          </select>
        </label>
        <label className={lab}>
          {t("search.kind")}
          <select name="type" defaultValue={f.type ?? ""} className={sel}>
            <option value="">{t("search.anyKind")}</option>
            {CATEGORIES.map((c) => (
              <optgroup key={c} label={t(`category.${c}`)}>
                {types.filter((pt) => pt.cat === c).map((pt) => (
                  <option key={pt.value} value={pt.value}>{t(`type.${pt.value}` as MessageKey)}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className={lab}>
          {t("search.region")}
          <select name="region" defaultValue={f.region ?? ""} className={sel}>
            <option value="">{t("search.anywhere")}</option>
            {REGIONS.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </label>
        <label className={lab}>
          {t("search.search")}
          <input name="q" defaultValue={f.q ?? ""} maxLength={80} placeholder={t("search.searchHint")} className={sel} />
        </label>
        <label className={lab}>
          {t("search.min")}
          <input name="min" inputMode="numeric" defaultValue={f.minPrice ?? ""} placeholder="0" className={sel} />
        </label>
        <label className={lab}>
          {t("search.max")}
          <input name="max" inputMode="numeric" defaultValue={f.maxPrice ?? ""} placeholder={t("search.noLimit")} className={sel} />
        </label>
        <label className={lab}>
          {t("search.currency")}
          <select name="currency" defaultValue={f.currency ?? defaultCurrency()} className={sel}>
            {enabledCurrencies().map((c) => <option key={c} value={c}>{currencyOptionLabel(c)}</option>)}
          </select>
        </label>
        <label className={lab}>
          {t("search.beds")}
          <select name="beds" defaultValue={f.beds ?? ""} className={sel}>
            <option value="">{t("search.any")}</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>{n}+</option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <button type="submit" className="rounded-md bg-forest-800 px-6 py-3 text-base font-medium text-ivory hover:bg-forest-700">{t("search.submit")}</button>
        {f.scope === "closed" && <input type="hidden" name="closed" value="1" />}
        <a href={action} className="text-sm underline-offset-4 hover:underline">{t("search.clear")}</a>
      </div>
    </form>
  );
}

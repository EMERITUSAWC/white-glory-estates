import { describe, expect, it } from "vitest";
import { LANGUAGES, siteLanguage, t } from "@/lib/i18n";
import { en } from "@/lib/i18n/en";

describe("site wording", () => {
  it("every language has every key, and none is empty", () => {
    const keys = Object.keys(en).sort();
    for (const [lang, dict] of Object.entries(LANGUAGES)) {
      expect(Object.keys(dict).sort(), lang).toEqual(keys);
      for (const [k, v] of Object.entries(dict)) expect(v.trim(), `${lang} ${k}`).not.toBe("");
    }
  });
  it("keeps the same placeholders in every language", () => {
    const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
    for (const dict of Object.values(LANGUAGES)) for (const k of Object.keys(en) as (keyof typeof en)[]) expect(holes(dict[k]), k).toBe(holes(en[k]));
  });
  it("uses no em dashes, in line with the house style", () => {
    for (const dict of Object.values(LANGUAGES)) for (const v of Object.values(dict)) expect(v).not.toMatch(/—/);
  });
  it("fills in values and picks one or many", () => {
    expect(t("home.seeAll", { count: "12" }, "en")).toBe("See all 12");
    expect(t("card.beds", { n: 1 }, "en")).toBe("1 bed");
    expect(t("card.beds", { n: 3 }, "en")).toBe("3 beds");
    expect(t("card.beds", { n: 3 }, "fr")).toBe("3 chambres");
    expect(t("results.count", { n: 1200, count: "1,200" }, "en")).toBe("1,200 properties");
  });
  it("chooses the language from the locale, English when there is no catalogue", () => {
    expect(siteLanguage("fr-CI")).toBe("fr");
    expect(siteLanguage("en-GB")).toBe("en");
    expect(siteLanguage("pt-AO")).toBe("en");
  });
});

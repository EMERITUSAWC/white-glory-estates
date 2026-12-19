/**
 * Site wording in one place. The language follows APP_LOCALE (en-GB by default); a language with no
 * catalogue falls back to English, and so does any missing key, so a page never shows a blank.
 * Usage: t("search.submit"), t("home.seeAll", { count: "12" }), t("card.beds", { n: 2 }) for a "one|many" message.
 */
import { localeSettings } from "@/lib/locale";
import { en, type MessageKey } from "./en";
import { fr } from "./fr";

export type { MessageKey };
export const LANGUAGES = { en, fr } as const;
export type Language = keyof typeof LANGUAGES;

export function siteLanguage(locale = localeSettings().locale): Language {
  const lang = locale.split("-")[0].toLowerCase();
  return lang in LANGUAGES ? (lang as Language) : "en";
}

type Vars = Record<string, string | number>;

export function t(key: MessageKey, vars: Vars = {}, lang: Language = siteLanguage()): string {
  let text: string = (LANGUAGES[lang] as Record<string, string>)[key] ?? en[key] ?? key;
  // "one|many": the first form when n is 1, otherwise the second.
  if (text.includes("|") && typeof vars.n === "number") {
    const [one, many] = text.split("|");
    text = vars.n === 1 ? one : many;
  }
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

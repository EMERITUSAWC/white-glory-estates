"use client";

import { createContext, useContext } from "react";
import { t as translate, type Language, type MessageKey } from "./index";

const LanguageContext = createContext<Language>("en");

/** Set once by the site layout on the server, so forms that run in the browser speak the site's language. */
export function LanguageProvider({ lang, children }: { lang: Language; children: React.ReactNode }) {
  return <LanguageContext.Provider value={lang}>{children}</LanguageContext.Provider>;
}

/** The same t() as on the server, for components that run in the browser. Outside the provider it is English. */
export function useT() {
  const lang = useContext(LanguageContext);
  return (key: MessageKey, vars?: Record<string, string | number>) => translate(key, vars, lang);
}

import { siteLanguage } from "@/lib/i18n";
import { LanguageProvider } from "@/lib/i18n/client";

/** Staff screens follow the same language setting as the public site (APP_LOCALE). */
export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return <LanguageProvider lang={siteLanguage()}>{children}</LanguageProvider>;
}

import Link from "next/link";
import { Logo } from "@/components/Logo";
import { currentCustomerId } from "@/lib/auth/cookies";
import { db } from "@/db/client";
import { livePages } from "@/lib/content/service";
import { siteSettings, whatsappLink, mailLink } from "@/lib/site";
import { siteLanguage, t } from "@/lib/i18n";
import { LanguageProvider } from "@/lib/i18n/client";

const NAV = [
  { href: "/for-sale", label: "nav.buy" },
  { href: "/for-rent", label: "nav.rent" },
  { href: "/properties", label: "nav.all" },
  { href: "/list-your-property", label: "nav.list" },
] as const;

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const site = siteSettings();
  const signedIn = !!(await currentCustomerId());
  const pages = await livePages(db);
  return (
    <LanguageProvider lang={siteLanguage()}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-ivory focus:px-4 focus:py-2">
        {t("nav.skip")}
      </a>
      <header className="border-b border-line bg-ivory">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link href="/" aria-label={t("nav.home")}>
            <span className="hidden sm:block"><Logo /></span>
            <span className="sm:hidden"><Logo variant="mark" /></span>
          </Link>
          <nav aria-label="Main" className="flex items-center gap-5 text-sm font-medium sm:gap-8">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className="py-2 text-charcoal hover:text-forest-700">
                {t(n.label)}
              </Link>
            ))}
            <Link href="/account" className="py-2 text-charcoal hover:text-forest-700">{signedIn ? t("nav.account") : t("nav.signIn")}</Link>
          </nav>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="mt-20 bg-forest-900 text-ivory">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:grid-cols-[1.2fr_1fr_1fr] sm:px-8">
          <div>
            <Logo variant="stacked" tone="light" className="items-start text-left" />
            <p className="mt-5 max-w-xs text-sm text-ivory/70">{t("footer.tagline")}</p>
          </div>
          <nav aria-label="Browse" className="text-sm">
            <p className="font-display text-lg text-gold-light">{t("footer.browse")}</p>
            <ul className="mt-3 space-y-2 text-ivory/80">
              {NAV.map((n) => (
                <li key={n.href}>
                  <Link href={n.href} className="hover:text-ivory hover:underline">{t(n.label)}</Link>
                </li>
              ))}
              <li><Link href="/properties?closed=1" className="hover:text-ivory hover:underline">{t("footer.recent")}</Link></li>
              <li><Link href="/how-we-verify" className="hover:text-ivory hover:underline">{t("footer.howWeCheck")}</Link></li>
              {pages.map((p) => (
                <li key={p.slug}><Link href={p.path} className="hover:text-ivory hover:underline">{p.title}</Link></li>
              ))}
            </ul>
          </nav>
          <div className="text-sm">
            <p className="font-display text-lg text-gold-light">{t("footer.talk")}</p>
            <ul className="mt-3 space-y-2 text-ivory/80">
              {site.whatsapp && (
                <li><a className="hover:text-ivory hover:underline" href={whatsappLink(site.whatsapp, t("footer.whatsappText"))}>{t("footer.whatsapp")}</a></li>
              )}
              {site.email && (
                <li><a className="hover:text-ivory hover:underline" href={mailLink(site.email, t("footer.emailSubject"), "")}>{site.email}</a></li>
              )}
              {!site.whatsapp && !site.email && <li>{t("footer.soon")}</li>}
              <li><Link href="/staff/login" className="text-ivory/60 hover:text-ivory hover:underline">{t("footer.staff")}</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-ivory/15">
          <p className="mx-auto max-w-6xl px-5 py-5 text-xs text-ivory/60 sm:px-8">© {new Date().getFullYear()} {site.name}. {t("footer.small")}</p>
        </div>
      </footer>
    </LanguageProvider>
  );
}

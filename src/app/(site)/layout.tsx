import Link from "next/link";
import { Logo } from "@/components/Logo";
import { currentCustomerId } from "@/lib/auth/cookies";
import { db } from "@/db/client";
import { livePages } from "@/lib/content/service";
import { siteSettings, whatsappLink, mailLink } from "@/lib/site";

const NAV = [
  { href: "/for-sale", label: "Buy" },
  { href: "/for-rent", label: "Rent" },
  { href: "/properties", label: "All properties" },
  { href: "/list-your-property", label: "List your property" },
];

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const site = siteSettings();
  const signedIn = !!(await currentCustomerId());
  const pages = await livePages(db);
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-ivory focus:px-4 focus:py-2">
        Skip to main content
      </a>
      <header className="border-b border-line bg-ivory">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link href="/" aria-label="White Glory Estates and Properties, home">
            <span className="hidden sm:block"><Logo /></span>
            <span className="sm:hidden"><Logo variant="mark" /></span>
          </Link>
          <nav aria-label="Main" className="flex items-center gap-5 text-sm font-medium sm:gap-8">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className="py-2 text-charcoal hover:text-forest-700">
                {n.label}
              </Link>
            ))}
            <Link href="/account" className="py-2 text-charcoal hover:text-forest-700">{signedIn ? "My account" : "Sign in"}</Link>
          </nav>
        </div>
      </header>
      <main id="main">{children}</main>
      <footer className="mt-20 bg-forest-900 text-ivory">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:grid-cols-[1.2fr_1fr_1fr] sm:px-8">
          <div>
            <Logo variant="stacked" tone="light" className="items-start text-left" />
            <p className="mt-5 max-w-xs text-sm text-ivory/70">Homes, land and commercial property across Ghana, listed and handled by our own team.</p>
          </div>
          <nav aria-label="Browse" className="text-sm">
            <p className="font-display text-lg text-gold-light">Browse</p>
            <ul className="mt-3 space-y-2 text-ivory/80">
              {NAV.map((n) => (
                <li key={n.href}>
                  <Link href={n.href} className="hover:text-ivory hover:underline">{n.label}</Link>
                </li>
              ))}
              <li><Link href="/properties?closed=1" className="hover:text-ivory hover:underline">Recently sold and let</Link></li>
              <li><Link href="/how-we-verify" className="hover:text-ivory hover:underline">How we check a property</Link></li>
              {pages.map((p) => (
                <li key={p.slug}><Link href={p.path} className="hover:text-ivory hover:underline">{p.title}</Link></li>
              ))}
            </ul>
          </nav>
          <div className="text-sm">
            <p className="font-display text-lg text-gold-light">Talk to us</p>
            <ul className="mt-3 space-y-2 text-ivory/80">
              {site.whatsapp && (
                <li><a className="hover:text-ivory hover:underline" href={whatsappLink(site.whatsapp, "Hello White Glory, I would like to ask about a property.")}>Message us on WhatsApp</a></li>
              )}
              {site.email && (
                <li><a className="hover:text-ivory hover:underline" href={mailLink(site.email, "Property enquiry", "")}>{site.email}</a></li>
              )}
              {!site.whatsapp && !site.email && <li>Contact details are coming soon.</li>}
              <li><Link href="/staff/login" className="text-ivory/60 hover:text-ivory hover:underline">Staff sign in</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-ivory/15">
          <p className="mx-auto max-w-6xl px-5 py-5 text-xs text-ivory/60 sm:px-8">© {new Date().getFullYear()} {site.name}. Prices and availability can change. Photos and details are provided by the owner and our team.</p>
        </div>
      </footer>
    </>
  );
}

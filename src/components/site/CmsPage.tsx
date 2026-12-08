import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/db/client";
import { CMS_PAGES, type PageSlug } from "@/lib/content/constants";
import { publishedPage } from "@/lib/content/service";
import { siteSettings, whatsappLink, mailLink } from "@/lib/site";
import { Prose } from "./Prose";

export async function cmsMetadata(slug: PageSlug): Promise<Metadata> {
  const p = await publishedPage(db, slug);
  if (!p) return { title: "Page not found", robots: { index: false } };
  return { title: p.title, description: p.description || undefined, alternates: { canonical: CMS_PAGES[slug].path } };
}

/** A page staff can edit. It exists for visitors only while a version is live. */
export async function CmsPage({ slug }: { slug: PageSlug }) {
  const p = await publishedPage(db, slug);
  if (!p) notFound();
  const site = siteSettings();
  return (
    <div className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
      <h1 className="text-5xl text-forest-800">{p.title}</h1>
      <div className="mt-5 h-px w-20 bg-gold" aria-hidden="true" />
      <div className="mt-6 text-lg leading-relaxed">
        <Prose body={p.body} />
      </div>
      {slug === "contact" && (site.whatsapp || site.email) && (
        <div className="mt-10 rounded-lg border border-line bg-white p-5">
          <h2 className="text-2xl text-forest-800">Reach us now</h2>
          <ul className="mt-3 space-y-2">
            {site.whatsapp && <li><a className="underline underline-offset-4" href={whatsappLink(site.whatsapp, "Hello White Glory, I would like to ask about a property.")}>Message us on WhatsApp</a></li>}
            {site.email && <li><a className="underline underline-offset-4" href={mailLink(site.email, "Property enquiry", "")}>{site.email}</a></li>}
          </ul>
        </div>
      )}
      {p.kind === "legal" && <p className="mt-12 text-sm text-charcoal-soft">Version {p.versionNo}, live since {p.liveSince.toISOString().slice(0, 10)}.</p>}
    </div>
  );
}

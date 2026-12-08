import type { MetadataRoute } from "next";
import { db } from "@/db/client";
import { sitemapEntries } from "@/lib/property/public";
import { livePages } from "@/lib/content/service";
import { siteSettings } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteSettings().url;
  const rows = await sitemapEntries(db);
  const pages = await livePages(db);
  return [
    { url: `${base}/`, changeFrequency: "daily", priority: 1 },
    { url: `${base}/properties`, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/for-sale`, changeFrequency: "daily", priority: 0.8 },
    { url: `${base}/for-rent`, changeFrequency: "daily", priority: 0.8 },
    { url: `${base}/list-your-property`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/how-we-verify`, changeFrequency: "monthly", priority: 0.5 },
    ...pages.map((p) => ({ url: `${base}${p.path}`, lastModified: p.liveSince, changeFrequency: "monthly" as const, priority: 0.4 })),
    ...rows.map((r) => ({ url: `${base}/properties/${r.slug}`, lastModified: r.updatedAt, changeFrequency: "weekly" as const, priority: 0.7 })),
  ];
}

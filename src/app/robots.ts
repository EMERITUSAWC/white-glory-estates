import type { MetadataRoute } from "next";
import { siteSettings } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  const base = siteSettings().url;
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/staff", "/account"] }],
    sitemap: `${base}/sitemap.xml`,
  };
}

/** The pages staff can edit. The set is fixed in code so nobody can create a page that clashes with a real route. */
export const PAGE_KINDS = ["info", "legal"] as const;
export type PageKind = (typeof PAGE_KINDS)[number];

export const CMS_PAGES = {
  about: { title: "About us", path: "/about", kind: "info" },
  contact: { title: "Contact us", path: "/contact", kind: "info" },
  privacy: { title: "Privacy policy", path: "/privacy", kind: "legal" },
  terms: { title: "Terms of use", path: "/terms", kind: "legal" },
} as const satisfies Record<string, { title: string; path: string; kind: PageKind }>;

export type PageSlug = keyof typeof CMS_PAGES;
export const PAGE_SLUGS = Object.keys(CMS_PAGES) as PageSlug[];
export const isPageSlug = (s: string): s is PageSlug => Object.prototype.hasOwnProperty.call(CMS_PAGES, s);

/** A page cannot go live while its text still holds a marker like [[CONFIRM: ...]]. It means somebody still has to fill something in. */
export const PLACEHOLDER_RE = /\[\[[^\]]*\]\]/;
export const publishActions = ["publish", "unpublish"] as const;

export const LIMITS = { title: 120, description: 300, body: 30000, note: 300 };

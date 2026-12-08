import Link from "next/link";

export function pageHref(base: string, params: Record<string, string>, page: number) {
  const q = new URLSearchParams(params);
  if (page > 1) q.set("page", String(page));
  else q.delete("page");
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

export function Pagination({ base, params, page, pages }: { base: string; params: Record<string, string>; page: number; pages: number }) {
  if (pages <= 1) return null;
  const link = "rounded-md border border-line bg-white px-4 py-2 text-sm font-medium hover:bg-forest-100";
  return (
    <nav aria-label="Pages of results" className="mt-10 flex items-center justify-between gap-4">
      {page > 1 ? <Link rel="prev" href={pageHref(base, params, page - 1)} className={link}>Previous</Link> : <span />}
      <p className="text-sm text-charcoal-soft">Page {page} of {pages}</p>
      {page < pages ? <Link rel="next" href={pageHref(base, params, page + 1)} className={link}>Next</Link> : <span />}
    </nav>
  );
}

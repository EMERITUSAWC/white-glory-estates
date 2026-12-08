import Link from "next/link";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { listAgents, listProperties, type PropertyFilter } from "@/lib/property/service";
import { STATUS_LABELS, isRemovedFromActiveListings, type PropertyStatus } from "@/lib/property/lifecycle";
import { CATEGORIES, REGIONS, formatPrice } from "@/lib/property/constants";
import { btn, field, label } from "@/components/ui";

export const metadata = { title: "Properties", robots: { index: false, follow: false } };

const TABS: { key: string; label: string; filter: PropertyFilter }[] = [
  { key: "active", label: "Active", filter: { status: ["available", "reserved", "under_negotiation"] } },
  { key: "drafts", label: "Drafts and pending", filter: { status: ["draft", "pending_approval"] } },
  { key: "sold", label: "Sold", filter: { archive: "sold" } },
  { key: "rented", label: "Rented", filter: { archive: "rented" } },
  { key: "leased", label: "Leased", filter: { archive: "leased" } },
  { key: "withdrawn", label: "Withdrawn", filter: { archive: "withdrawn" } },
  { key: "other", label: "Expired and archived", filter: { status: ["expired", "archived"] } },
  { key: "all", label: "All", filter: {} },
];

type SP = Record<string, string | undefined>;
const one = (v?: string) => (v && v.trim() ? v.trim() : undefined);

export default async function Properties({ searchParams }: { searchParams: Promise<SP> }) {
  const me = await requireStaff("property.view");
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.tab) ?? TABS[0];
  const archiveTab = ["sold", "rented", "leased", "withdrawn", "other"].includes(tab.key);
  const page = Math.max(Number(sp.page) || 1, 1);
  const filter: PropertyFilter = {
    ...tab.filter,
    q: one(sp.q),
    listingType: one(sp.listingType) as PropertyFilter["listingType"],
    category: one(sp.category) as PropertyFilter["category"],
    region: one(sp.region),
    agentUserId: one(sp.agent),
    dateFrom: one(sp.from),
    dateTo: one(sp.to),
    sort: (one(sp.sort) as PropertyFilter["sort"]) ?? "newest",
    page,
    pageSize: 20,
  };
  const [{ rows, total, pageSize }, agents] = await Promise.all([listProperties(db, me, filter), listAgents(db)]);
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  const qs = (over: SP) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...over })) if (v) p.set(k, v);
    return `/staff/properties?${p}`;
  };

  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-4xl">Properties</h1>
        {me.perms.has("property.create") ? <Link href="/staff/properties/new" className={btn}>Add property</Link> : null}
      </div>

      <nav aria-label="Property lists" className="mt-6 flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map((t) => (
          <Link key={t.key} href={`/staff/properties?tab=${t.key}`} aria-current={t.key === tab.key ? "page" : undefined}
            className={`whitespace-nowrap px-3 py-2 text-sm ${t.key === tab.key ? "border-b-2 border-forest-800 font-medium" : "text-charcoal-soft hover:text-charcoal"}`}>
            {t.label}
          </Link>
        ))}
      </nav>

      <form method="get" className="mt-5 grid gap-3 rounded-lg border border-line bg-ivory p-4 sm:grid-cols-2 lg:grid-cols-4">
        <input type="hidden" name="tab" value={tab.key} />
        <label className={label}>Search<input name="q" defaultValue={sp.q} className={field} placeholder="Title, reference, area" /></label>
        <label className={label}>For
          <select name="listingType" defaultValue={sp.listingType ?? ""} className={field}>
            <option value="">Sale, rent and lease</option><option value="sale">Sale</option><option value="rent">Rent</option><option value="lease">Lease</option>
          </select>
        </label>
        <label className={label}>Category
          <select name="category" defaultValue={sp.category ?? ""} className={field}>
            <option value="">All</option>{CATEGORIES.map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}
          </select>
        </label>
        <label className={label}>Region
          <select name="region" defaultValue={sp.region ?? ""} className={field}>
            <option value="">All</option>{REGIONS.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        <label className={label}>Agent
          <select name="agent" defaultValue={sp.agent ?? ""} className={field}>
            <option value="">All</option>{agents.map((a) => <option key={a.userId} value={a.userId}>{a.name}</option>)}
          </select>
        </label>
        {archiveTab ? (
          <>
            <label className={label}>From<input type="date" name="from" defaultValue={sp.from} className={field} /></label>
            <label className={label}>To<input type="date" name="to" defaultValue={sp.to} className={field} /></label>
          </>
        ) : null}
        <label className={label}>Sort
          <select name="sort" defaultValue={sp.sort ?? "newest"} className={field}>
            <option value="newest">Newest</option><option value="oldest">Oldest</option><option value="price_low">Lowest price</option><option value="price_high">Highest price</option>
          </select>
        </label>
        <div className="flex items-end gap-2">
          <button className={btn}>Apply</button>
          <Link href={`/staff/properties?tab=${tab.key}`} className="px-2 py-2.5 text-sm underline underline-offset-4">Clear</Link>
        </div>
      </form>

      <p className="mt-4 text-sm text-charcoal-soft">{total === 0 ? "No properties match." : `${total} ${total === 1 ? "property" : "properties"}`}</p>

      {rows.length ? (
        <div className="mt-2 overflow-x-auto rounded-lg border border-line bg-ivory">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-line bg-ivory-deep text-xs uppercase tracking-wide text-charcoal-soft">
              <tr><th className="px-4 py-3">Reference</th><th className="px-4 py-3">Property</th><th className="px-4 py-3">Price</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Agent</th><th className="px-4 py-3">{archiveTab ? "Deal date" : "Added"}</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 font-mono text-xs">{r.reference}</td>
                  <td className="px-4 py-3">
                    <Link href={`/staff/properties/${r.id}`} className="font-medium underline-offset-4 hover:underline">{r.title}</Link>
                    <div className="text-xs text-charcoal-soft">{[r.neighbourhood, r.city].filter(Boolean).join(", ") || "No location yet"} · {r.listingType}</div>
                  </td>
                  <td className="px-4 py-3">{r.priceMinor ? formatPrice(r.priceMinor, r.currency) : "Not set"}{r.listingType !== "sale" && r.rentPeriod ? ` / ${r.rentPeriod}` : ""}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs ${isRemovedFromActiveListings(r.status as PropertyStatus) ? "bg-charcoal/10" : "bg-forest-100"}`}>{STATUS_LABELS[r.status as PropertyStatus]}</span>
                    {r.featured ? <span className="ml-1 rounded-full bg-gold-light/60 px-2 py-1 text-xs">Featured</span> : null}
                  </td>
                  <td className="px-4 py-3">{r.agentName ?? "None"}</td>
                  <td className="px-4 py-3">{archiveTab && r.transactionDate ? r.transactionDate : r.createdAt.toISOString().slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {pages > 1 ? (
        <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 ? <Link className="underline underline-offset-4" href={qs({ page: String(page - 1) })}>Previous</Link> : null}
          <span>Page {page} of {pages}</span>
          {page < pages ? <Link className="underline underline-offset-4" href={qs({ page: String(page + 1) })}>Next</Link> : null}
        </nav>
      ) : null}
    </main>
  );
}

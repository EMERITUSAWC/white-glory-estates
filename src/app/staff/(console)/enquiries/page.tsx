import Link from "next/link";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { listEnquiries } from "@/lib/enquiry/service";
import { ENQUIRY_STATUS_LABELS, SOURCE_LABELS, WAITING_HOURS, olderThanHours } from "@/lib/enquiry/constants";
import { btn, field } from "@/components/ui";

export const metadata = { title: "Enquiries", robots: { index: false, follow: false } };

const TABS = [
  { key: "open", label: "Open" },
  { key: "new", label: "New" },
  { key: "mine", label: "Mine" },
  { key: "unassigned", label: "Unassigned" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const when = (d: Date) => d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });

export default async function Enquiries({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  const me = await requireStaff("enquiry.view");
  const { tab: rawTab = "open", q = "" } = await searchParams;
  const tab: Tab = TABS.some((t) => t.key === rawTab) ? (rawTab as Tab) : "open";
  const rows = await listEnquiries(db, me, { tab, q });
  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl">Enquiries</h1>
          <p className="mt-1 text-charcoal-soft">People who asked about a property, on the website, by phone or in person.</p>
        </div>
        {me.perms.has("enquiry.manage") ? <Link href="/staff/enquiries/new" className={btn}>Record a call or visit</Link> : null}
      </div>
      <nav aria-label="Filter" className="mt-6 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/staff/enquiries?tab=${t.key}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
            aria-current={tab === t.key ? "page" : undefined}
            className="rounded-full border border-line px-4 py-1.5 text-sm hover:bg-forest-100 aria-[current=page]:bg-forest-800 aria-[current=page]:text-ivory"
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <form className="mt-4 max-w-md" role="search">
        <input type="hidden" name="tab" value={tab} />
        <label className="sr-only" htmlFor="q">Search by reference, name, phone or property reference</label>
        <input id="q" name="q" defaultValue={q} placeholder="Search by reference, name, phone or property" className={field} />
      </form>
      {rows.length === 0 ? (
        <p className="mt-8 rounded-md border border-line bg-ivory p-6">No enquiries here{q ? " match your search" : " yet"}.</p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-lg border border-line bg-ivory">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-charcoal-soft">
              <tr><th className="px-4 py-3">Reference</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3">Property</th><th className="px-4 py-3">Received</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Handled by</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => {
                const waiting = r.status === "new" && olderThanHours(r.createdAt, WAITING_HOURS);
                return (
                  <tr key={r.id} className="hover:bg-forest-100/50">
                    <td className="px-4 py-3 font-mono"><Link className="underline underline-offset-4" href={`/staff/enquiries/${r.id}`}>{r.reference}</Link></td>
                    <td className="px-4 py-3">{r.name}<span className="block text-xs text-charcoal-soft">{r.phone} · {SOURCE_LABELS[r.source]}</span></td>
                    <td className="px-4 py-3">{r.propertyReference ? <>{r.propertyReference}<span className="block text-xs text-charcoal-soft">{r.propertyTitle}</span></> : <span className="text-charcoal-soft">General</span>}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{when(r.createdAt)}</td>
                    <td className="px-4 py-3">{ENQUIRY_STATUS_LABELS[r.status]}{waiting ? <span className="ml-2 rounded-full border border-gold px-2 py-0.5 text-xs">Waiting over {WAITING_HOURS} hours</span> : null}</td>
                    <td className="px-4 py-3">{r.assigneeName ?? <span className="text-charcoal-soft">Nobody yet</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

import Link from "next/link";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { listSubmissions } from "@/lib/submission/service";
import { RELATIONSHIP_LABELS, SUBMISSION_STATUSES, SUBMISSION_STATUS_LABELS, type SubmissionStatus } from "@/lib/submission/constants";
import { PROPERTY_TYPES } from "@/lib/property/constants";
import { field } from "@/components/ui";

export const metadata = { title: "Owner submissions", robots: { index: false, follow: false } };

const TABS: { key: string; label: string }[] = [
  { key: "open", label: "Open" },
  ...SUBMISSION_STATUSES.map((s) => ({ key: s, label: SUBMISSION_STATUS_LABELS[s] })),
  { key: "all", label: "All" },
];

const when = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Accra" });

export default async function Submissions({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  const me = await requireStaff("submission.view");
  const { tab = "open", q = "" } = await searchParams;
  const status = tab === "all" ? undefined : ((TABS.some((t) => t.key === tab) ? tab : "open") as SubmissionStatus | "open");
  const rows = await listSubmissions(db, me, { status, q });
  const typeLabel = (c: keyof typeof PROPERTY_TYPES, v: string) => PROPERTY_TYPES[c].find((t) => t.value === v)?.label ?? v;
  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <h1 className="text-4xl">Owner submissions</h1>
      <p className="mt-1 text-charcoal-soft">Properties owners have told us about through the public form. Nothing here is on the website.</p>
      <nav aria-label="Filter" className="mt-6 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/staff/submissions?tab=${t.key}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
            aria-current={(tab === t.key || (t.key === "open" && !TABS.some((x) => x.key === tab))) ? "page" : undefined}
            className="rounded-full border border-line px-4 py-1.5 text-sm hover:bg-forest-100 aria-[current=page]:bg-forest-800 aria-[current=page]:text-ivory"
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <form className="mt-4 max-w-md" role="search">
        <input type="hidden" name="tab" value={tab} />
        <label className="sr-only" htmlFor="q">Search by reference, name, phone or city</label>
        <input id="q" name="q" defaultValue={q} placeholder="Search by reference, name, phone or city" className={field} />
      </form>
      {rows.length === 0 ? (
        <p className="mt-8 rounded-md border border-line bg-ivory p-6">No submissions here{q ? " match your search" : " yet"}.</p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-lg border border-line bg-ivory">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-charcoal-soft">
              <tr><th className="px-4 py-3">Reference</th><th className="px-4 py-3">Owner</th><th className="px-4 py-3">Property</th><th className="px-4 py-3">Received</th><th className="px-4 py-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-forest-100/50">
                  <td className="px-4 py-3 font-mono"><Link className="underline underline-offset-4" href={`/staff/submissions/${r.id}`}>{r.reference}</Link></td>
                  <td className="px-4 py-3">{r.ownerName}<span className="block text-xs text-charcoal-soft">{RELATIONSHIP_LABELS[r.relationship]}</span></td>
                  <td className="px-4 py-3">{typeLabel(r.category, r.propertyType)} for {r.listingType}<span className="block text-xs text-charcoal-soft">{r.neighbourhood ? `${r.neighbourhood}, ` : ""}{r.city}</span></td>
                  <td className="px-4 py-3 whitespace-nowrap">{when(r.createdAt)}</td>
                  <td className="px-4 py-3">{SUBMISSION_STATUS_LABELS[r.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

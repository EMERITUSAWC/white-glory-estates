import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { ENQUIRY_STATUS_LABELS, SOURCE_LABELS, type EnquiryStatus, type EnquirySource } from "@/lib/enquiry/constants";
import { MONTH_RE } from "@/lib/finance/constants";
import { currentMonth, pipelineReport } from "@/lib/finance/reports";
import { btn, field } from "@/components/ui";

export const metadata = { title: "Enquiry and listing activity", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const STATUS_WORD: Record<string, string> = { available: "Available", reserved: "Reserved", under_negotiation: "Under negotiation", sold: "Sold", rented: "Rented", leased: "Leased", draft: "Draft", pending_approval: "Waiting approval", withdrawn: "Withdrawn", expired: "Expired", archived: "Archived" };

export default async function Analytics({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const me = await requireStaff();
  if (!me.perms.has("enquiry.view") && !me.perms.has("finance.view")) redirect("/staff/dashboard?denied=1");
  const { month: raw } = await searchParams;
  const month = raw && MONTH_RE.test(raw) ? raw : currentMonth();
  const r = await pipelineReport(db, month);
  const e = r.enquiries;
  const pct = (x: number | null) => (x === null ? "Not enough closed enquiries yet" : `${Math.round(x * 100)}%`);
  const hours = e.medianFirstResponseHours;
  const listingByStatus = new Map<string, number>();
  for (const l of r.listings) listingByStatus.set(l.status, (listingByStatus.get(l.status) ?? 0) + l.n);
  return (
    <main className="mx-auto max-w-5xl px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl">Enquiry and listing activity</h1>
          <p className="mt-1 text-charcoal-soft">{monthName(month)}. This counts only what staff and customers have recorded here. Website visits are not tracked.</p>
        </div>
        <form method="get" className="flex items-end gap-2"><label className="text-sm">Month<input type="month" name="month" defaultValue={month} className={`${field} mt-1`} /></label><button className={btn}>Show</button></form>
      </div>
      {me.perms.has("finance.view") ? <p className="mt-3 text-sm"><Link className="underline underline-offset-4" href="/staff/finance">Finance</Link></p> : null}

      <section className="mt-8" aria-labelledby="enq-h">
        <h2 id="enq-h" className="text-2xl">Enquiries received</h2>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[["Received", String(e.total)], ["Won", String(e.won)], ["Lost", String(e.lost)], ["Win rate (won out of won and lost)", pct(e.winRate)], ["Still new, nobody has replied", String(e.stillNew)], ["Marked spam", String(e.spam)], ["Typical time to first reply", hours === null ? "No replies yet" : hours < 1 ? "Under an hour" : `${hours.toFixed(1)} hours`], ["Replied to", `${e.answered} of ${e.total}`]].map(([k, v]) => (
            <div key={k} className="rounded-lg border border-line bg-white p-4"><dt className="text-sm text-charcoal-soft">{k}</dt><dd className="mt-1 font-display text-2xl">{v}</dd></div>
          ))}
        </dl>
        <div className="mt-5 grid gap-6 sm:grid-cols-2">
          <div><h3 className="text-lg">Where they came from</h3><ul className="mt-2 text-sm">{e.bySource.length === 0 ? <li className="text-charcoal-soft">None this month.</li> : e.bySource.map((s) => <li key={s.k} className="flex justify-between border-b border-line py-1"><span>{SOURCE_LABELS[s.k as EnquirySource] ?? s.k}</span><span>{s.n}</span></li>)}</ul></div>
          <div><h3 className="text-lg">Where they stand now</h3><ul className="mt-2 text-sm">{e.byStatus.length === 0 ? <li className="text-charcoal-soft">None this month.</li> : e.byStatus.map((s) => <li key={s.k} className="flex justify-between border-b border-line py-1"><span>{ENQUIRY_STATUS_LABELS[s.k as EnquiryStatus] ?? s.k}</span><span>{s.n}</span></li>)}</ul></div>
        </div>
      </section>

      <section className="mt-10" aria-labelledby="l-h">
        <h2 id="l-h" className="text-2xl">Listings</h2>
        <p className="mt-1 text-sm text-charcoal-soft">Closed this month: {r.closedInMonth.length === 0 ? "none" : r.closedInMonth.map((c) => `${c.n} ${c.k}`).join(", ")}.</p>
        <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">{[...listingByStatus.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => <li key={k} className="flex justify-between border-b border-line py-1"><span>{STATUS_WORD[k] ?? k}</span><span>{n}</span></li>)}</ul>
        <p className="mt-2 text-xs text-charcoal-soft">Listing counts are as of today, across all months.</p>
      </section>
    </main>
  );
}

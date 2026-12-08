import Link from "next/link";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { MONTH_RE, formatMoney } from "@/lib/finance/constants";
import { listDeals } from "@/lib/finance/service";
import { field, btn } from "@/components/ui";

export const metadata = { title: "Deals and commissions", robots: { index: false, follow: false } };
const FILTERS = [["outstanding", "Commission still owed"], ["settled", "Fully paid"], ["voided", "Voided"], ["all", "All"]] as const;

export default async function Deals({ searchParams }: { searchParams: Promise<{ filter?: string; month?: string }> }) {
  await requireStaff("finance.view");
  const sp = await searchParams;
  const filter = FILTERS.some(([k]) => k === sp.filter) ? (sp.filter as (typeof FILTERS)[number][0]) : "outstanding";
  const month = sp.month && MONTH_RE.test(sp.month) ? sp.month : undefined;
  const rows = await listDeals(db, { filter, month });
  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <Link href="/staff/finance" className="text-sm underline underline-offset-4">Finance</Link>
      <h1 className="mt-3 text-4xl">Deals and commissions</h1>
      <form method="get" className="mt-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">Show<select name="filter" defaultValue={filter} className={`${field} mt-1`}>{FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="text-sm">Month, optional<input type="month" name="month" defaultValue={month} className={`${field} mt-1`} /></label>
        <button className={btn}>Show</button>
      </form>
      {rows.length === 0 ? <p className="mt-6 rounded-md border border-line bg-ivory p-5 text-sm">No deals match.</p> : (
        <div className="mt-6 overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Deals</caption>
            <thead className="bg-ivory-deep text-charcoal-soft"><tr><th className="p-3">Deal</th><th className="p-3">Property</th><th className="p-3">Date</th><th className="p-3">Client</th><th className="p-3">Commission</th><th className="p-3">Received</th><th className="p-3">Owed</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="p-3"><Link className="font-mono underline underline-offset-4" href={`/staff/finance/deals/${r.id}`}>{r.reference}</Link>{r.voided ? <span className="ml-2 rounded-full border border-danger/50 px-2 py-0.5 text-xs text-danger">Voided</span> : null}</td>
                  <td className="p-3">{r.propertyReference} {r.propertyTitle}</td>
                  <td className="p-3">{r.dealDate}</td>
                  <td className="p-3">{r.clientName}</td>
                  <td className="p-3">{formatMoney(r.commissionMinor, r.currency)}</td>
                  <td className="p-3">{formatMoney(r.receivedMinor, r.currency)}</td>
                  <td className="p-3">{r.voided ? "" : formatMoney(r.outstandingMinor, r.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

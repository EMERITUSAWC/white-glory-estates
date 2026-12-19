import Link from "next/link";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { EXPENSE_LABELS, MONTH_RE, formatMoney, type ExpenseCategory } from "@/lib/finance/constants";
import { currentMonth, monthReport } from "@/lib/finance/reports";
import { propertiesNeedingDeal } from "@/lib/finance/service";
import { endingSoonCount } from "@/lib/tenancy/service";
import { ENDING_SOON_DAYS } from "@/lib/tenancy/constants";
import { field, btn } from "@/components/ui";
import { currencyInfo, formatMonth } from "@/lib/locale";

export const metadata = { title: "Finance", robots: { index: false, follow: false } };

const monthName = (m: string) => formatMonth(m);

export default async function Finance({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const me = await requireStaff("finance.view");
  const { month: raw } = await searchParams;
  const month = raw && MONTH_RE.test(raw) ? raw : currentMonth();
  const [report, missing, ending] = await Promise.all([monthReport(db, month), propertiesNeedingDeal(db), endingSoonCount(db, new Date().toISOString().slice(0, 10))]);
  const canManage = me.perms.has("finance.manage");
  const canExport = me.perms.has("report.export");
  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl">Finance</h1>
          <p className="mt-1 text-charcoal-soft">{monthName(month)}. Money is shown per currency and is never converted.</p>
        </div>
        <form className="flex items-end gap-2" method="get">
          <label className="text-sm">Month<input type="month" name="month" defaultValue={month} className={`${field} mt-1`} /></label>
          <button className={btn}>Show</button>
        </form>
      </div>
      <nav className="mt-4 flex flex-wrap gap-4 text-sm" aria-label="Finance">
        <Link className="underline underline-offset-4" href="/staff/finance/deals">Deals and commissions</Link>
        <Link className="underline underline-offset-4" href="/staff/finance/expenses">Expenses</Link>
        <Link className="underline underline-offset-4" href="/staff/finance/tenancies">Tenancies{ending ? ` (${ending} ending within ${ENDING_SOON_DAYS} days)` : ""}</Link>
        <Link className="underline underline-offset-4" href="/staff/analytics">Enquiry and listing activity</Link>
      </nav>

      {report.length === 0 ? (
        <p className="mt-8 rounded-md border border-line bg-ivory p-5 text-sm">Nothing has been recorded for {monthName(month)} yet.</p>
      ) : (
        report.map((c) => (
          <section key={c.currency} className="mt-8" aria-labelledby={`h-${c.currency}`}>
            <h2 id={`h-${c.currency}`} className="text-2xl">{currencyInfo(c.currency).plural}</h2>
            <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Deals closed", String(c.dealsClosed)],
                ["Commission agreed", formatMoney(c.commissionAgreedMinor, c.currency)],
                ["Commission received", formatMoney(c.receivedMinor, c.currency)],
                ["Paid out to staff", formatMoney(c.paidOutMinor, c.currency)],
                ["Expenses", formatMoney(c.expensesMinor, c.currency)],
                ["Left after payouts and expenses", formatMoney(c.netMinor, c.currency)],
                ["Value of deals closed", formatMoney(c.dealValueMinor, c.currency)],
                ["Still owed to us, all months", formatMoney(c.outstandingMinor, c.currency)],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg border border-line bg-white p-4"><dt className="text-sm text-charcoal-soft">{k}</dt><dd className="mt-1 font-display text-2xl">{v}</dd></div>
              ))}
            </dl>
            <p className="mt-2 text-xs text-charcoal-soft">&ldquo;Left after payouts and expenses&rdquo; is cash received this month minus payouts and expenses paid this month. It can be negative. It is not a tax or accounting profit.</p>
            {c.byAgent.length > 0 && (
              <div className="mt-5 overflow-x-auto rounded-lg border border-line bg-white">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Commission by staff member</caption>
                  <thead className="bg-ivory-deep text-charcoal-soft"><tr><th className="p-3">Staff member</th><th className="p-3">Deals this month</th><th className="p-3">Share agreed</th><th className="p-3">Paid this month</th></tr></thead>
                  <tbody>{c.byAgent.map((a) => <tr key={a.name} className="border-t border-line"><td className="p-3">{a.name}</td><td className="p-3">{a.deals}</td><td className="p-3">{formatMoney(a.agreedMinor, c.currency)}</td><td className="p-3">{formatMoney(a.paidMinor, c.currency)}</td></tr>)}</tbody>
                </table>
              </div>
            )}
            {c.expensesByCategory.length > 0 && (
              <ul className="mt-4 grid gap-1 text-sm sm:grid-cols-2">
                {c.expensesByCategory.map((e) => <li key={e.category} className="flex justify-between border-b border-line py-1"><span>{EXPENSE_LABELS[e.category as ExpenseCategory] ?? e.category}</span><span>{formatMoney(e.amountMinor, c.currency)}</span></li>)}
              </ul>
            )}
          </section>
        ))
      )}

      <section className="mt-10" aria-labelledby="need-h">
        <h2 id="need-h" className="text-2xl">Closed properties with no deal recorded</h2>
        {missing.length === 0 ? (
          <p className="mt-2 text-sm text-charcoal-soft">Every sold, rented or leased property has its deal recorded.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
            {missing.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <span><span className="font-mono">{p.reference}</span> {p.title} <span className="text-charcoal-soft">({p.status})</span></span>
                {canManage ? <Link className="underline underline-offset-4" href={`/staff/finance/deals/new?property=${p.id}`}>Record the deal</Link> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {canExport && (
        <section className="mt-10" aria-labelledby="exp-h">
          <h2 id="exp-h" className="text-2xl">Download for {monthName(month)}</h2>
          <p className="mt-1 text-sm text-charcoal-soft">Spreadsheet files (CSV). Each download is written to the audit log.</p>
          <ul className="mt-2 flex flex-wrap gap-4 text-sm">
            {(["deals", "payments", "payouts", "expenses"] as const).map((k) => <li key={k}><a className="underline underline-offset-4" href={`/staff/finance/export?kind=${k}&month=${month}`}>{k === "deals" ? "Deals" : k === "payments" ? "Commission received" : k === "payouts" ? "Payouts to staff" : "Expenses"}</a></li>)}
          </ul>
        </section>
      )}
    </main>
  );
}

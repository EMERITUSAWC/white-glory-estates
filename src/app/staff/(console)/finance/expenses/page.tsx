import Link from "next/link";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { EXPENSE_LABELS, MONTH_RE, formatMoney } from "@/lib/finance/constants";
import { currentMonth } from "@/lib/finance/reports";
import { listExpenses } from "@/lib/finance/service";
import { btn, field } from "@/components/ui";
import { ExpenseForm, VoidForm } from "../FinForms";
import { enabledCurrencies } from "@/lib/locale";

export const metadata = { title: "Expenses", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function Expenses({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const me = await requireStaff("finance.view");
  const { month: raw } = await searchParams;
  const month = raw && MONTH_RE.test(raw) ? raw : currentMonth();
  const rows = await listExpenses(db, month);
  const manage = me.perms.has("finance.manage");
  return (
    <main className="mx-auto max-w-4xl px-6 py-8">
      <Link href="/staff/finance" className="text-sm underline underline-offset-4">Finance</Link>
      <h1 className="mt-3 text-4xl">Expenses</h1>
      <form method="get" className="mt-4 flex items-end gap-2"><label className="text-sm">Month<input type="month" name="month" defaultValue={month} className={`${field} mt-1`} /></label><button className={btn}>Show</button></form>
      {manage && <div className="mt-6 rounded-lg border border-line bg-white p-4"><ExpenseForm today={new Date().toISOString().slice(0, 10)} currencies={enabledCurrencies()} /></div>}
      {rows.length === 0 ? <p className="mt-6 rounded-md border border-line bg-ivory p-5 text-sm">No expenses recorded for this month.</p> : (
        <ul className="mt-6 divide-y divide-line rounded-lg border border-line bg-white">
          {rows.map(({ e, propertyReference }) => (
            <li key={e.id} className="p-3 text-sm">
              <p className={e.voidedAt ? "text-charcoal-soft line-through" : ""}>{e.spentOn} · {EXPENSE_LABELS[e.category]} · {formatMoney(e.amountMinor, e.currency)} · {e.description}{propertyReference ? ` (${propertyReference})` : ""}</p>
              {e.voidedAt ? <p className="text-danger">Voided: {e.voidReason}</p> : manage ? <div className="mt-1"><VoidForm kind="expense" id={e.id} dealId={null} what="expense" /></div> : null}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { bpText, formatMoney } from "@/lib/finance/constants";
import { myCommissions } from "@/lib/finance/service";

export const metadata = { title: "My commissions", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function MyCommissions() {
  const me = await requireStaff();
  const rows = await myCommissions(db, me.userId);
  return (
    <main className="mx-auto max-w-4xl px-6 py-8">
      <h1 className="text-4xl">My commissions</h1>
      <p className="mt-1 text-charcoal-soft">Your own share of each deal. You are paid from commission the agency has actually received.</p>
      {rows.length === 0 ? <p className="mt-6 rounded-md border border-line bg-ivory p-5 text-sm">You have no commission on any deal yet.</p> : (
        <div className="mt-6 overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">My commissions</caption>
            <thead className="bg-ivory-deep text-charcoal-soft"><tr><th className="p-3">Deal</th><th className="p-3">Property</th><th className="p-3">Date</th><th className="p-3">My share</th><th className="p-3">Agreed</th><th className="p-3">Earned so far</th><th className="p-3">Paid to me</th><th className="p-3">Still to come to me</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.reference} className="border-t border-line">
                  <td className="p-3 font-mono">{r.reference}</td><td className="p-3">{r.propertyReference} {r.propertyTitle}</td><td className="p-3">{r.dealDate}</td>
                  <td className="p-3">{bpText(r.shareBp)}</td><td className="p-3">{formatMoney(r.agreedMinor, r.currency)}</td><td className="p-3">{formatMoney(r.receivedMinor, r.currency)}</td>
                  <td className="p-3">{formatMoney(r.paidMinor, r.currency)}</td><td className="p-3">{formatMoney(r.owedMinor, r.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { PAYMENT_METHOD_LABELS, bpText, formatMoney } from "@/lib/finance/constants";
import { dealDetail } from "@/lib/finance/service";
import { PaymentForm, PayoutForm, VoidForm } from "../../FinForms";

export const metadata = { title: "Deal", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff("finance.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await dealDetail(db, id);
  if (!d) notFound();
  const { deal } = d;
  const cur = deal.currency;
  const m = (n: number) => formatMoney(n, cur);
  const manage = me.perms.has("finance.manage") && !deal.voidedAt;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <main className="mx-auto max-w-4xl px-6 py-8">
      <Link href="/staff/finance/deals" className="text-sm underline underline-offset-4">All deals</Link>
      <h1 className="mt-3 text-4xl"><span className="font-mono">{deal.reference}</span>{deal.voidedAt ? <span className="ml-3 rounded-full border border-danger/50 px-3 py-1 align-middle text-sm text-danger">Voided</span> : null}</h1>
      <p className="mt-1"><Link className="underline underline-offset-4" href={`/staff/properties/${deal.propertyId}`}>{d.propertyReference} {d.propertyTitle}</Link> · {deal.kind === "sale" ? "Sale" : deal.kind === "rent" ? "Rental" : "Lease"} · {deal.dealDate}</p>
      <p className="mt-2 text-sm"><a className="underline underline-offset-4" href={`/staff/finance/deals/${deal.id}/invoice`}>Download the invoice (PDF)</a></p>
      {deal.voidedAt ? <p role="status" className="mt-3 rounded-md border border-danger/40 bg-white p-3 text-sm">Voided on {deal.voidedAt.toISOString().slice(0, 10)}. Reason: {deal.voidReason}</p> : null}

      <dl className="mt-6 grid gap-3 sm:grid-cols-4">
        {[["Client", deal.clientName], [deal.kind === "sale" ? "Sale price" : "Rent agreed", m(deal.valueMinor)], ["Commission", `${m(deal.commissionMinor)}${deal.basis === "percent" ? ` (${bpText(deal.rateBp!)})` : " (fixed)"}`], ["Still owed", m(d.outstandingMinor)]].map(([k, v]) => (
          <div key={k} className="rounded-lg border border-line bg-white p-4"><dt className="text-sm text-charcoal-soft">{k}</dt><dd className="mt-1 font-medium">{v}</dd></div>
        ))}
      </dl>
      {deal.notes ? <p className="mt-3 text-sm">{deal.notes}</p> : null}

      <section className="mt-8" aria-labelledby="sp-h">
        <h2 id="sp-h" className="text-2xl">Who shares the commission</h2>
        <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Shares</caption>
            <thead className="bg-ivory-deep text-charcoal-soft"><tr><th className="p-3">Name</th><th className="p-3">Share</th><th className="p-3">Agreed</th><th className="p-3">Earned so far</th><th className="p-3">Paid out</th><th className="p-3">Owed to them</th></tr></thead>
            <tbody>{d.splits.map((s) => <tr key={s.userId} className="border-t border-line"><td className="p-3">{s.name}</td><td className="p-3">{bpText(s.shareBp)}</td><td className="p-3">{m(s.agreedMinor)}</td><td className="p-3">{m(s.entitledMinor)}</td><td className="p-3">{m(s.paidMinor)}</td><td className="p-3">{m(s.owedMinor)}</td></tr>)}</tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-charcoal-soft">Staff are paid only from commission the agency has actually received. Shares are rounded down to the pesewa.</p>
      </section>

      <section className="mt-8" aria-labelledby="pay-h">
        <h2 id="pay-h" className="text-2xl">Commission received</h2>
        {d.payments.length === 0 ? <p className="mt-2 text-sm text-charcoal-soft">Nothing received yet.</p> : (
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
            {d.payments.map((p) => (
              <li key={p.id} className="p-3 text-sm">
                <p className={p.voidedAt ? "text-charcoal-soft line-through" : ""}>{m(p.amountMinor)} on {p.receivedOn} by {PAYMENT_METHOD_LABELS[p.method]}{p.reference ? `, ${p.reference}` : ""}</p>
                <p className="mt-1"><a className="underline underline-offset-4" href={`/staff/finance/payments/${p.id}/receipt`}>Receipt {p.receiptNumber} (PDF)</a></p>
                {p.voidedAt ? <p className="text-danger">Voided: {p.voidReason}</p> : manage ? <div className="mt-1"><VoidForm kind="payment" id={p.id} dealId={deal.id} what="payment" /></div> : null}
              </li>
            ))}
          </ul>
        )}
        {manage && d.outstandingMinor > 0 ? <div className="mt-4 rounded-lg border border-line bg-white p-4"><PaymentForm dealId={deal.id} today={today} /></div> : null}
      </section>

      <section className="mt-8" aria-labelledby="out-h">
        <h2 id="out-h" className="text-2xl">Paid out to staff</h2>
        {d.payouts.length === 0 ? <p className="mt-2 text-sm text-charcoal-soft">Nothing paid out yet.</p> : (
          <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-white">
            {d.payouts.map((p) => (
              <li key={p.id} className="p-3 text-sm">
                <p className={p.voidedAt ? "text-charcoal-soft line-through" : ""}>{m(p.amountMinor)} to {p.name} on {p.paidOn} by {PAYMENT_METHOD_LABELS[p.method]}{p.reference ? `, ${p.reference}` : ""}</p>
                {p.voidedAt ? <p className="text-danger">Voided: {p.voidReason}</p> : manage ? <div className="mt-1"><VoidForm kind="payout" id={p.id} dealId={deal.id} what="payout" /></div> : null}
              </li>
            ))}
          </ul>
        )}
        {manage && d.splits.some((s) => s.owedMinor > 0) ? <div className="mt-4 rounded-lg border border-line bg-white p-4"><PayoutForm dealId={deal.id} today={today} people={d.splits.filter((s) => s.owedMinor > 0).map((s) => ({ userId: s.userId, name: s.name }))} /></div> : null}
      </section>

      {manage && d.receivedMinor === 0 && d.paidOutMinor === 0 ? <section className="mt-10"><VoidForm kind="deal" id={deal.id} dealId={deal.id} what="this deal" /></section> : null}
    </main>
  );
}

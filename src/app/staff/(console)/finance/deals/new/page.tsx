import Link from "next/link";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { properties } from "@/db/schema";
import { requireStaff } from "@/lib/auth/staff";
import { propertiesNeedingDeal, staffForSplit } from "@/lib/finance/service";
import { DealForm } from "../../FinForms";

export const metadata = { title: "Record a deal", robots: { index: false, follow: false } };

export default async function NewDeal({ searchParams }: { searchParams: Promise<{ property?: string }> }) {
  await requireStaff("finance.manage");
  const { property } = await searchParams;
  const waiting = await propertiesNeedingDeal(db);
  const p = waiting.find((x) => x.id === property);
  if (!p) {
    return (
      <main className="mx-auto max-w-2xl px-6 py-8">
        <Link href="/staff/finance" className="text-sm underline underline-offset-4">Finance</Link>
        <h1 className="mt-3 text-4xl">Record a deal</h1>
        {waiting.length === 0 ? <p className="mt-4 rounded-md border border-line bg-ivory p-5 text-sm">There is no sold, rented or leased property waiting for a deal. Mark the property as sold, rented or leased first.</p> : (
          <>
            <p className="mt-2 text-charcoal-soft">Choose the property.</p>
            <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-white">
              {waiting.map((x) => <li key={x.id} className="p-3 text-sm"><Link className="underline underline-offset-4" href={`/staff/finance/deals/new?property=${x.id}`}><span className="font-mono">{x.reference}</span> {x.title}</Link> <span className="text-charcoal-soft">({x.status})</span></li>)}
            </ul>
          </>
        )}
      </main>
    );
  }
  const [row] = await db.select({ listingType: properties.listingType }).from(properties).where(eq(properties.id, p.id));
  const staff = await staffForSplit(db);
  return (
    <main className="mx-auto max-w-3xl px-6 py-8">
      <Link href="/staff/finance" className="text-sm underline underline-offset-4">Finance</Link>
      <h1 className="mt-3 text-4xl">Record a deal</h1>
      <p className="mt-1 text-charcoal-soft"><span className="font-mono">{p.reference}</span> {p.title}</p>
      <DealForm property={{ id: p.id, reference: p.reference, title: p.title }} staff={staff} defaultAgent={p.agentUserId} defaultDate={p.transactionDate ?? new Date().toISOString().slice(0, 10)} defaultValue={p.priceMinor ? String(p.priceMinor / 100) : ""} currency={p.currency} kindWord={row.listingType} />
    </main>
  );
}

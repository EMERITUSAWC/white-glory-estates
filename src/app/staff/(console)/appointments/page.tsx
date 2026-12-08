import Link from "next/link";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { listAppointments } from "@/lib/enquiry/service";
import { APPOINTMENT_LABELS } from "@/lib/enquiry/constants";

export const metadata = { title: "Viewings", robots: { index: false, follow: false } };

const TABS = [
  { key: "upcoming", label: "Upcoming" },
  { key: "mine", label: "Mine" },
  { key: "past", label: "Past" },
] as const;
type Scope = (typeof TABS)[number]["key"];

const when = (d: Date) => d.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });

export default async function Appointments({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = await requireStaff("enquiry.view");
  const { tab: raw = "upcoming" } = await searchParams;
  const tab: Scope = TABS.some((t) => t.key === raw) ? (raw as Scope) : "upcoming";
  const rows = await listAppointments(db, me, { scope: tab });
  return (
    <main className="mx-auto max-w-6xl px-6 py-8">
      <h1 className="text-4xl">Viewings</h1>
      <p className="mt-1 text-charcoal-soft">Property viewings booked for customers. Times are Accra time.</p>
      <nav aria-label="Filter" className="mt-6 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link key={t.key} href={`/staff/appointments?tab=${t.key}`} aria-current={tab === t.key ? "page" : undefined} className="rounded-full border border-line px-4 py-1.5 text-sm hover:bg-forest-100 aria-[current=page]:bg-forest-800 aria-[current=page]:text-ivory">
            {t.label}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className="mt-8 rounded-md border border-line bg-ivory p-6">No viewings here. Book one from an enquiry.</p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-lg border border-line bg-ivory">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-charcoal-soft">
              <tr><th className="px-4 py-3">When</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3">Property</th><th className="px-4 py-3">Taken by</th><th className="px-4 py-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-forest-100/50">
                  <td className="px-4 py-3 whitespace-nowrap">{when(r.scheduledAt)}<span className="block text-xs text-charcoal-soft">{r.durationMinutes} minutes</span></td>
                  <td className="px-4 py-3"><Link className="underline underline-offset-4" href={`/staff/enquiries/${r.enquiryId}`}>{r.customer}</Link><span className="block font-mono text-xs text-charcoal-soft">{r.enquiryReference}</span></td>
                  <td className="px-4 py-3">{r.propertyReference}<span className="block text-xs text-charcoal-soft">{r.propertyTitle}</span></td>
                  <td className="px-4 py-3">{r.agentName ?? "Former employee"}</td>
                  <td className="px-4 py-3">{APPOINTMENT_LABELS[r.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

import Link from "next/link";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { formatMoney } from "@/lib/finance/constants";
import { enabledCurrencies, formatCalendarDate, localeSettings } from "@/lib/locale";
import { ENDING_SOON_DAYS, TENANCY_STATUS_LABELS } from "@/lib/tenancy/constants";
import { addDays, daysBetween, lettableProperties, listTenancies } from "@/lib/tenancy/service";
import { EndForm, NewTenancyForm, RenewForm } from "./TenancyForms";

export const metadata = { title: "Tenancies", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const FILTERS = [["ending", `Ending within ${ENDING_SOON_DAYS} days`], ["active", "All active"], ["closed", "Ended or renewed"]] as const;
const PER: Record<string, string> = { month: "a month", quarter: "a quarter", year: "a year" };

/** Today in the agency's own time zone, as YYYY-MM-DD. */
function todayHere(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: localeSettings().timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export default async function Tenancies({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const me = await requireStaff("finance.view");
  const { show } = await searchParams;
  const filter = FILTERS.some(([k]) => k === show) ? (show as (typeof FILTERS)[number][0]) : "ending";
  const today = todayHere();
  const [rows, props] = await Promise.all([listTenancies(db, me, { filter, today }), lettableProperties(db)]);
  const manage = me.perms.has("finance.manage");
  return (
    <main className="mx-auto max-w-5xl px-6 py-8">
      <Link href="/staff/finance" className="text-sm underline underline-offset-4">Finance</Link>
      <h1 className="mt-3 text-4xl">Tenancies</h1>
      <p className="mt-1 text-charcoal-soft">Who is renting what, until when. Tenancies ending soon are listed first, so there is time to renew or find the next tenant.</p>
      <nav className="mt-4 flex flex-wrap gap-4 text-sm" aria-label="Show">
        {FILTERS.map(([k, word]) => (
          <Link key={k} href={`/staff/finance/tenancies?show=${k}`} aria-current={k === filter ? "page" : undefined} className={k === filter ? "font-medium underline underline-offset-4" : "underline-offset-4 hover:underline"}>{word}</Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="mt-6 rounded-md border border-line bg-ivory p-5 text-sm">{filter === "ending" ? `No tenancy ends in the next ${ENDING_SOON_DAYS} days.` : "Nothing to show here yet."}</p>
      ) : (
        <ul className="mt-6 divide-y divide-line rounded-lg border border-line bg-white">
          {rows.map((t) => (
            <li key={t.id} className="p-4 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium"><span className="font-mono">{t.reference}</span> · {t.tenantName} · <Link className="underline underline-offset-4" href={`/staff/properties/${t.propertyId}`}>{t.propertyReference} {t.propertyTitle}</Link></p>
                {t.status === "active" ? (
                  <span className={t.daysLeft < 0 ? "text-danger" : t.endingSoon ? "font-medium text-danger" : "text-charcoal-soft"}>
                    {t.daysLeft < 0 ? `Ended ${-t.daysLeft} days ago and not yet closed` : t.daysLeft === 0 ? "Ends today" : `${t.daysLeft} days left`}
                  </span>
                ) : (
                  <span className="text-charcoal-soft">{TENANCY_STATUS_LABELS[t.status]}{t.endReason && t.status === "ended" ? `: ${t.endReason}` : ""}</span>
                )}
              </div>
              <p className="mt-1 text-charcoal-soft">
                {formatCalendarDate(t.startDate, "short")} to {formatCalendarDate(t.endDate, "short")} · {formatMoney(t.rentMinor, t.currency)} {PER[t.rentPeriod]}
                {t.advanceMonths ? ` · ${t.advanceMonths} months paid up front` : ""}
                {t.tenantPhone ? ` · ${t.tenantPhone}` : ""}
              </p>
              {manage && t.status === "active" ? (
                <div className="mt-3 flex flex-wrap gap-6">
                  <RenewForm id={t.id} suggestedEnd={addDays(t.endDate, daysBetween(t.startDate, t.endDate) + 1)} currentRent={String(t.rentMinor / 100)} />
                  <EndForm id={t.id} today={today} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {manage ? (
        <section className="mt-10" aria-labelledby="new-h">
          <h2 id="new-h" className="text-2xl">Record a tenancy</h2>
          <div className="mt-3 rounded-lg border border-line bg-white p-4">
            <NewTenancyForm properties={props} currencies={enabledCurrencies()} today={today} />
          </div>
        </section>
      ) : null}
    </main>
  );
}

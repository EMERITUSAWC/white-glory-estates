import Link from "next/link";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { enquiryCounts } from "@/lib/enquiry/service";
import { WAITING_HOURS } from "@/lib/enquiry/constants";
import { t } from "@/lib/i18n";

export function generateMetadata() {
  return { title: t("staff.dash.title"), robots: { index: false, follow: false } };
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const row = await requireStaff();
  const { denied } = await searchParams;
  const perms = [...row.perms].sort();
  const counts = row.perms.has("enquiry.view") ? await enquiryCounts(db, row) : null;
  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      {denied ? <p role="alert" className="mb-6 rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">{t("staff.dash.denied")}</p> : null}
      <h1 className="text-4xl">{t("staff.dash.welcome", { name: row.name })}</h1>
      <p className="mt-1 text-charcoal-soft">{row.dept === row.role ? row.role : `${row.dept} · ${row.role}`} · {row.email}</p>
      {counts ? (
        <section className="mt-8" aria-labelledby="enq-h">
          <h2 id="enq-h" className="text-2xl">{t("staff.dash.enquiries")}</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              [t("staff.dash.new"), counts.newCount, "/staff/enquiries?tab=new"],
              [t("staff.dash.waiting", { hours: WAITING_HOURS }), counts.waiting, "/staff/enquiries?tab=new"],
              [t("staff.dash.unassigned"), counts.unassigned, "/staff/enquiries?tab=unassigned"],
              [t("staff.dash.mine"), counts.mine, "/staff/enquiries?tab=mine"],
              [t("staff.dash.viewingsToday"), counts.viewingsToday, "/staff/appointments"],
            ].map(([k, n, href]) => (
              <Link key={String(k)} href={String(href)} className="rounded-md border border-line bg-ivory p-3 hover:bg-forest-100">
                <dd className="font-display text-3xl">{n}</dd>
                <dt className="text-sm text-charcoal-soft">{k}</dt>
              </Link>
            ))}
          </dl>
        </section>
      ) : null}
      <h2 className="mt-10 text-2xl">{t("staff.dash.canDo")}</h2>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {perms.map((p) => (
          <li key={p} className="rounded-md border border-line bg-ivory px-3 py-2 text-sm">{p}</li>
        ))}
      </ul>
    </main>
  );
}

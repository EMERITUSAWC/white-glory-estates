import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { currentCustomerId } from "@/lib/auth/cookies";
import { getStorage } from "@/lib/storage";
import { cardsByIds } from "@/lib/property/public";
import { getProfile, myEnquiries, savedIds } from "@/lib/customer/service";
import { APPOINTMENT_LABELS } from "@/lib/enquiry/constants";
import { PropertyCard } from "@/components/site/PropertyCard";
import { signOutAction } from "./actions";
import { SaveButton } from "@/components/site/SaveButton";
import { formatDate } from "@/lib/locale";
import { channelLive } from "@/lib/notify/providers";
import { ConfirmEmailNotice } from "./AccountForms";

export const metadata = { title: "My account", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const when = (d: Date) => formatDate(d, "weekdayYearTime");
const day = (d: Date) => formatDate(d, "short");

export default async function Account() {
  const id = await currentCustomerId();
  if (!id) redirect("/account/login?next=/account");
  const me = await getProfile(db, id);
  if (!me) redirect("/account/login");
  const ids = await savedIds(db, id);
  const cards = await cardsByIds(db, getStorage(), ids);
  const gone = ids.length - cards.length;
  const sent = await myEnquiries(db, id);
  return (
    <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl">Hello, {me.name}</h1>
          <p className="mt-1 text-charcoal-soft">{me.email}</p>
        </div>
        <div className="flex gap-4 text-sm">
          <Link href="/account/settings" className="underline underline-offset-4">Settings</Link>
          <form action={signOutAction}><button className="underline underline-offset-4">Sign out</button></form>
        </div>
      </div>
      {!me.emailVerifiedAt && channelLive("email") ? <ConfirmEmailNotice email={me.email} /> : null}

      <section className="mt-10" aria-labelledby="enq-h">
        <h2 id="enq-h" className="text-3xl">My enquiries</h2>
        {sent.length === 0 ? (
          <p className="mt-3 rounded-md border border-line bg-ivory p-5 text-sm">Enquiries you send while signed in appear here. <Link className="underline underline-offset-4" href="/properties">Browse properties</Link>.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {sent.map((e) => (
              <li key={e.reference} className="rounded-lg border border-line bg-white p-4 text-sm">
                <p className="font-medium">
                  {e.property ? (e.property.slug ? <Link className="underline underline-offset-4" href={`/properties/${e.property.slug}`}>{e.property.title}</Link> : e.property.title || e.property.reference) : "General enquiry"}
                  <span className="ml-2 rounded-full border border-forest-700/40 px-2 py-0.5 text-xs font-normal">{e.label}</span>
                </p>
                <p className="mt-1 text-charcoal-soft">Reference <span className="font-mono">{e.reference}</span> · sent {day(e.sentAt)}</p>
                {e.viewings.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {e.viewings.map((v, i) => <li key={i}>Viewing: {when(v.at)} · {v.minutes} minutes · {APPOINTMENT_LABELS[v.status]}</li>)}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-12" aria-labelledby="saved-h">
        <h2 id="saved-h" className="text-3xl">Saved properties</h2>
        {cards.length === 0 ? (
          <p className="mt-3 rounded-md border border-line bg-ivory p-5 text-sm">Nothing saved yet. Use &ldquo;Save property&rdquo; on a property page.</p>
        ) : (
          <ul className="mt-4 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((c) => (
              <li key={c.slug}>
                <PropertyCard p={c} />
                <div className="mt-2"><SaveButton reference={c.reference} back="/account" saved /></div>
              </li>
            ))}
          </ul>
        )}
        {gone > 0 ? <p className="mt-4 text-sm text-charcoal-soft">{gone} saved {gone === 1 ? "property is" : "properties are"} no longer on the website.</p> : null}
      </section>
    </div>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { employees, properties } from "@/db/schema";
import { eq } from "drizzle-orm";
import { requireStaff } from "@/lib/auth/staff";
import { getSubmission } from "@/lib/submission/service";
import { RELATIONSHIP_LABELS, SUBMISSION_FLOW, SUBMISSION_STATUS_LABELS } from "@/lib/submission/constants";
import { PROPERTY_TYPES, formatPrice } from "@/lib/property/constants";
import { SubmissionActions } from "./SubmissionActions";

export const metadata = { title: "Owner submission", robots: { index: false, follow: false } };

const when = (d: Date) => d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });

export default async function SubmissionPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff("submission.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const s = await getSubmission(db, me, id);
  if (!s) notFound();
  const actorIds = [...new Set(s.events.map((e) => e.actorUserId).filter((x): x is string => !!x))];
  const names = new Map((actorIds.length ? await db.select({ id: employees.userId, name: employees.fullName }).from(employees).where(inArray(employees.userId, actorIds)) : []).map((r) => [r.id, r.name]));
  const [prop] = s.convertedPropertyId ? await db.select({ id: properties.id, reference: properties.reference, title: properties.title }).from(properties).where(eq(properties.id, s.convertedPropertyId)) : [];
  const moves = SUBMISSION_FLOW[s.status].filter((m) => me.perms.has(m === "accepted" || m === "declined" ? "submission.approve" : "submission.review"));
  const typeLabel = PROPERTY_TYPES[s.category].find((t) => t.value === s.propertyType)?.label ?? s.propertyType;
  const rows: [string, string][] = [
    ["Owner", s.ownerName],
    ["Phone", s.ownerPhone],
    ["Email", s.ownerEmail ?? "Not given"],
    ["Connection", RELATIONSHIP_LABELS[s.relationship]],
    ["Wants to", s.listingType === "sale" ? "Sell" : s.listingType === "rent" ? "Rent out" : "Lease"],
    ["Property", `${typeLabel} (${s.category})`],
    ["Place", [s.neighbourhood, s.city, s.region].filter(Boolean).join(", ")],
    ["Price in mind", s.expectedPriceMinor ? `${formatPrice(s.expectedPriceMinor, s.currency)}${s.rentPeriod ? ` per ${s.rentPeriod}` : ""}` : "Not given"],
    ["Agreed to keep details", `${when(s.consentAt)} (wording ${s.consentVersion})`],
  ];
  return (
    <main className="mx-auto grid max-w-6xl gap-10 px-6 py-8 lg:grid-cols-[1fr_22rem]">
      <div>
        <Link href="/staff/submissions" className="text-sm underline underline-offset-4">All submissions</Link>
        <p className="mt-4 font-mono text-xs text-charcoal-soft">{s.reference}</p>
        <h1 className="text-4xl">{s.ownerName}</h1>
        <p className="mt-2 text-charcoal-soft">{SUBMISSION_STATUS_LABELS[s.status]} · received {when(s.createdAt)}</p>
        {prop ? (
          <p className="mt-3 rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">
            Became draft property <Link className="underline underline-offset-4" href={me.perms.has("property.view") ? `/staff/properties/${prop.id}` : "#"}>{prop.reference}, {prop.title}</Link>.
          </p>
        ) : null}
        <dl className="mt-6 divide-y divide-line rounded-lg border border-line bg-ivory px-5">
          {rows.map(([k, v]) => (
            <div key={k} className="grid gap-1 py-3 text-sm sm:grid-cols-[11rem_1fr]"><dt className="text-charcoal-soft">{k}</dt><dd className="font-medium">{v}</dd></div>
          ))}
        </dl>
        {s.description ? (
          <section className="mt-6"><h2 className="text-2xl">In the owner&rsquo;s words</h2><p className="mt-2 max-w-prose whitespace-pre-line">{s.description}</p></section>
        ) : null}
        {s.status === "declined" && s.declineReason ? <p className="mt-6 rounded-md border border-line bg-ivory px-4 py-3 text-sm"><span className="font-medium">Reason for declining:</span> {s.declineReason}</p> : null}

        <section className="mt-10" aria-labelledby="hist-h">
          <h2 id="hist-h" className="text-2xl">History</h2>
          <ol className="mt-3 space-y-3 border-l-2 border-gold pl-4">
            {[...s.events].reverse().map((e) => (
              <li key={e.id} className="text-sm">
                <p className="font-medium">
                  {e.kind === "note" ? "Note" : e.kind === "created" ? "Received" : e.kind === "converted" ? "Accepted, draft property created" : `${SUBMISSION_STATUS_LABELS[e.fromStatus!]} to ${SUBMISSION_STATUS_LABELS[e.toStatus!]}`}
                  <span className="font-normal text-charcoal-soft"> · {when(e.at)}{e.actorUserId ? ` · ${names.get(e.actorUserId) ?? "former employee"}` : ""}</span>
                </p>
                {e.note ? <p className="mt-0.5 whitespace-pre-line text-charcoal-soft">{e.note}</p> : null}
              </li>
            ))}
          </ol>
        </section>
      </div>
      <div><SubmissionActions id={s.id} moves={moves} canReview={me.perms.has("submission.review")} /></div>
    </main>
  );
}

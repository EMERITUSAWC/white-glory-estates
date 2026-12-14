import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db/client";
import { requireStaff } from "@/lib/auth/staff";
import { listAgents } from "@/lib/property/service";
import { getEnquiry } from "@/lib/enquiry/service";
import { APPOINTMENT_LABELS, CONTACT_LABELS, ENQUIRY_FLOW, ENQUIRY_STATUS_LABELS, OPEN_ENQUIRY_STATUSES, SOURCE_LABELS, WAITING_HOURS, hasStarted, olderThanHours } from "@/lib/enquiry/constants";
import { isClosedDeal, isPubliclyVisible } from "@/lib/property/lifecycle";
import { whatsappLink } from "@/lib/site";
import { EnquiryActions, ViewingButtons } from "./EnquiryActions";
import { formatDate } from "@/lib/locale";
import { notificationsFor } from "@/lib/notify/outbox";
import { MESSAGE_STATUS_LABELS, TEMPLATE_LABELS, CHANNEL_LABELS } from "@/lib/notify/labels";

export const metadata = { title: "Enquiry", robots: { index: false, follow: false } };

const when = (d: Date) => formatDate(d, "shortTime");

export default async function EnquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff("enquiry.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const e = await getEnquiry(db, me, id);
  if (!e) notFound();
  const people = await listAgents(db);
  const messages = await notificationsFor(db, "enquiry", e.id);
  const open = OPEN_ENQUIRY_STATUSES.includes(e.status);
  const canManage = me.perms.has("enquiry.manage");
  const moves = canManage ? ENQUIRY_FLOW[e.status] : [];
  const prop = e.property;
  let bookNote: string | null = null;
  if (!open) bookNote = "This enquiry is closed. Move it back to an open step to book a viewing.";
  else if (!prop) bookNote = "This enquiry is not about a property, so there is nothing to view.";
  else if (!isPubliclyVisible(prop.status) || isClosedDeal(prop.status)) bookNote = `${prop.reference} is ${prop.status.replace("_", " ")}, so it cannot be viewed.`;
  const waiting = e.status === "new" && olderThanHours(e.createdAt, WAITING_HOURS);
  const digits = e.phone.replace(/\D/g, "");
  const rows: [string, React.ReactNode][] = [
    ["Name", e.name],
    ["Phone", <a key="p" className="underline underline-offset-4" href={`tel:${e.phone}`}>{e.phone}</a>],
    ["WhatsApp", <a key="w" className="underline underline-offset-4" rel="noopener" href={whatsappLink(digits, `Hello ${e.name}, this is White Glory Estates about your enquiry ${e.reference}.`)}>Open a chat</a>],
    ["Email", e.email ? <a key="e" className="underline underline-offset-4" href={`mailto:${e.email}`}>{e.email}</a> : "Not given"],
    ["Prefers", CONTACT_LABELS[e.preferredContact]],
    ["Came in by", SOURCE_LABELS[e.source]],
    ["Agreed to keep details", e.consentAt ? `${when(e.consentAt)} (wording ${e.consentVersion})` : "Recorded by staff, no online agreement"],
  ];
  return (
    <main className="mx-auto grid max-w-6xl gap-10 px-6 py-8 lg:grid-cols-[1fr_22rem]">
      <div>
        <Link href="/staff/enquiries" className="text-sm underline underline-offset-4">All enquiries</Link>
        <p className="mt-4 font-mono text-xs text-charcoal-soft">{e.reference}</p>
        <h1 className="text-4xl">{e.name}</h1>
        <p className="mt-2 text-charcoal-soft">{ENQUIRY_STATUS_LABELS[e.status]} · received {when(e.createdAt)}{e.firstResponseAt ? "" : " · not answered yet"}</p>
        {waiting ? <p role="status" className="mt-3 rounded-md border border-gold bg-white px-4 py-3 text-sm">Nobody has answered this for more than {WAITING_HOURS} hours.</p> : null}
        {prop ? (
          <p className="mt-3 rounded-md border border-line bg-ivory px-4 py-3 text-sm">
            About <Link className="underline underline-offset-4" href={me.perms.has("property.view") ? `/staff/properties/${prop.id}` : "#"}>{prop.reference}, {prop.title}</Link> ({prop.status.replace("_", " ")})
          </p>
        ) : <p className="mt-3 rounded-md border border-line bg-ivory px-4 py-3 text-sm">Not about one particular property.</p>}
        <dl className="mt-6 divide-y divide-line rounded-lg border border-line bg-ivory px-5">
          {rows.map(([k, v]) => (
            <div key={k} className="grid gap-1 py-3 text-sm sm:grid-cols-[11rem_1fr]"><dt className="text-charcoal-soft">{k}</dt><dd className="font-medium">{v}</dd></div>
          ))}
        </dl>
        {e.message ? <section className="mt-6"><h2 className="text-2xl">Their message</h2><p className="mt-2 max-w-prose whitespace-pre-line">{e.message}</p></section> : null}
        {e.status === "lost" && e.lostReason ? <p className="mt-6 rounded-md border border-line bg-ivory px-4 py-3 text-sm"><span className="font-medium">Reason closed as lost:</span> {e.lostReason}</p> : null}

        <section className="mt-10" aria-labelledby="view-h">
          <h2 id="view-h" className="text-2xl">Viewings</h2>
          {e.appointments.length === 0 ? <p className="mt-2 text-sm text-charcoal-soft">No viewing booked.</p> : (
            <ul className="mt-3 space-y-3">
              {e.appointments.map((a) => (
                <li key={a.id} className="rounded-md border border-line bg-ivory p-4 text-sm">
                  <p className="font-medium">{when(a.scheduledAt)} · {a.durationMinutes} minutes · {APPOINTMENT_LABELS[a.status]}</p>
                  <p className="text-charcoal-soft">Taken by {a.agentName ?? "a former employee"}{a.note ? ` · ${a.note}` : ""}{a.cancelReason ? ` · Cancelled: ${a.cancelReason}` : ""}</p>
                  {a.status === "scheduled" && me.perms.has("appointment.manage") ? <ViewingButtons appointmentId={a.id} enquiryId={e.id} started={hasStarted(a.scheduledAt)} /> : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-10" aria-labelledby="msg-h">
          <h2 id="msg-h" className="text-2xl">Messages</h2>
          {messages.length === 0 ? <p className="mt-2 text-sm text-charcoal-soft">No messages sent about this enquiry.</p> : (
            <ul className="mt-3 space-y-2 text-sm">
              {messages.map((m) => (
                <li key={m.id} className="rounded-md border border-line bg-ivory px-4 py-2">
                  <span className="font-medium">{TEMPLATE_LABELS[m.template] ?? m.template}</span>
                  <span className="text-charcoal-soft"> · {CHANNEL_LABELS[m.channel]} · {MESSAGE_STATUS_LABELS[m.status]}{m.sentAt ? ` ${when(m.sentAt)}` : ` · queued ${when(m.createdAt)}`}{m.status === "failed" && m.lastError ? ` (${m.lastError})` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-10" aria-labelledby="hist-h">
          <h2 id="hist-h" className="text-2xl">History</h2>
          <ol className="mt-3 space-y-3 border-l-2 border-gold pl-4">
            {[...e.events].reverse().map((ev) => (
              <li key={ev.id} className="text-sm">
                <p className="font-medium">
                  {ev.kind === "note" ? "Note" : ev.kind === "created" ? "Received" : ev.kind === "repeat" ? "Asked again" : ev.kind === "assigned" ? "Assigned" : ev.kind === "appointment" ? "Viewing" : `${ENQUIRY_STATUS_LABELS[ev.from!]} to ${ENQUIRY_STATUS_LABELS[ev.to!]}`}
                  <span className="font-normal text-charcoal-soft"> · {when(ev.at)}{ev.actor ? ` · ${ev.actor}` : ""}</span>
                </p>
                {ev.note ? <p className="mt-0.5 whitespace-pre-line text-charcoal-soft">{ev.note}</p> : null}
              </li>
            ))}
          </ol>
        </section>
      </div>
      <div>
        <EnquiryActions
          id={e.id}
          moves={moves}
          people={people}
          assignedTo={e.assignedTo}
          can={{ manage: canManage, assign: me.perms.has("enquiry.assign"), appointment: me.perms.has("appointment.manage") }}
          canBook={bookNote === null}
          bookNote={bookNote}
          defaultAgent={e.assignedTo ?? me.userId}
        />
      </div>
    </main>
  );
}

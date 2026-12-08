"use client";

import { useActionState } from "react";
import { btn, btnQuiet, field, label } from "@/components/ui";
import { ENQUIRY_STATUS_LABELS, type EnquiryStatus } from "@/lib/enquiry/constants";
import { addNoteAction, appointmentAction, assignAction, changeStatusAction, scheduleAction, type EnqState } from "../actions";

const msg = (s: EnqState) =>
  s?.error ? <p role="alert" className="rounded-md border border-danger/40 bg-white px-4 py-3 text-sm text-danger">{s.error}</p> : s?.ok ? <p role="status" className="rounded-md border border-forest-700/30 bg-forest-100 px-4 py-3 text-sm">{s.ok}</p> : null;

type Person = { userId: string; name: string };

export function EnquiryActions(p: {
  id: string;
  moves: EnquiryStatus[];
  people: Person[];
  assignedTo: string | null;
  can: { manage: boolean; assign: boolean; appointment: boolean };
  canBook: boolean;
  bookNote: string | null;
  defaultAgent: string;
}) {
  const [noteState, noteRun, notePending] = useActionState(addNoteAction.bind(null, p.id), undefined);
  const [moveState, moveRun, movePending] = useActionState(changeStatusAction.bind(null, p.id), undefined);
  const [assignState, assignRun, assignPending] = useActionState(assignAction.bind(null, p.id), undefined);
  const [bookState, bookRun, bookPending] = useActionState(scheduleAction.bind(null, p.id), undefined);
  const bv = bookState?.values ?? {};
  const moves = p.moves.filter((m) => m !== "viewing_booked");
  return (
    <div className="space-y-8">
      {p.can.manage && moves.length > 0 && (
        <section className="rounded-lg border border-line bg-ivory p-5" aria-labelledby="move-h">
          <h2 id="move-h" className="text-2xl">Next step</h2>
          <form action={moveRun} key={moveState?.value ?? moveState?.ok ?? "m"} className="mt-3 space-y-3">
            {msg(moveState)}
            <label className={label}>Move this enquiry to
              <select name="to" className={field} defaultValue="">
                <option value="" disabled>Choose</option>
                {moves.map((m) => <option key={m} value={m}>{ENQUIRY_STATUS_LABELS[m]}</option>)}
              </select>
            </label>
            <label className={label}>Note for the record, optional
              <textarea name="note" rows={2} className={field} defaultValue={moveState?.value} />
            </label>
            {moves.includes("lost") && (
              <label className={label}>Reason, needed only when closing as lost
                <input name="reason" className={field} placeholder="For example: bought elsewhere" />
              </label>
            )}
            <button disabled={movePending} className={btn}>{movePending ? "Saving" : "Save"}</button>
          </form>
        </section>
      )}

      {p.can.appointment && (
        <section className="rounded-lg border border-line bg-ivory p-5" aria-labelledby="book-h">
          <h2 id="book-h" className="text-2xl">Book a viewing</h2>
          {p.canBook ? (
            <form action={bookRun} key={bookState?.ok ?? JSON.stringify(bv)} className="mt-3 space-y-3">
              {msg(bookState)}
              <label className={label}>Date and time (Accra)
                <input type="datetime-local" name="when" defaultValue={bv.when} className={field} required />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className={label}>Length
                  <select name="duration" defaultValue={bv.duration || "45"} className={field}>
                    {[30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}
                  </select>
                </label>
                <label className={label}>Taken by
                  <select name="agent" defaultValue={bv.agent || p.defaultAgent} className={field}>
                    {p.people.map((a) => <option key={a.userId} value={a.userId}>{a.name}</option>)}
                  </select>
                </label>
              </div>
              <label className={label}>Note, optional
                <input name="note" defaultValue={bv.note} className={field} placeholder="Where to meet. Please do not write gate codes." maxLength={500} />
              </label>
              <button disabled={bookPending} className={btn}>{bookPending ? "Booking" : "Book viewing"}</button>
            </form>
          ) : (
            <p className="mt-2 text-sm text-charcoal-soft">{p.bookNote}</p>
          )}
        </section>
      )}

      {p.can.assign && (
        <section className="rounded-lg border border-line bg-ivory p-5" aria-labelledby="assign-h">
          <h2 id="assign-h" className="text-2xl">Who is handling it</h2>
          <form action={assignRun} key={assignState?.ok ?? "a"} className="mt-3 space-y-3">
            {msg(assignState)}
            <label className="sr-only" htmlFor="assignee">Assign to</label>
            <select id="assignee" name="userId" defaultValue={p.assignedTo ?? ""} className={field}>
              <option value="">Nobody yet</option>
              {p.people.map((a) => <option key={a.userId} value={a.userId}>{a.name}</option>)}
            </select>
            <button disabled={assignPending} className={btnQuiet}>{assignPending ? "Saving" : "Save"}</button>
          </form>
        </section>
      )}

      {p.can.manage && (
        <section className="rounded-lg border border-line bg-ivory p-5" aria-labelledby="note-h">
          <h2 id="note-h" className="text-2xl">Add a note</h2>
          <form action={noteRun} key={noteState?.ok ?? noteState?.value ?? "n"} className="mt-3 space-y-3">
            {msg(noteState)}
            <label className="sr-only" htmlFor="note-text">Note</label>
            <textarea id="note-text" name="note" rows={3} className={field} defaultValue={noteState?.value} placeholder="What was said, what was agreed. Customers never see notes." />
            <button disabled={notePending} className={btnQuiet}>{notePending ? "Saving" : "Add note"}</button>
          </form>
        </section>
      )}
    </div>
  );
}

/** Done, missed and cancel buttons for one viewing in the list. */
export function ViewingButtons({ appointmentId, enquiryId, started }: { appointmentId: string; enquiryId: string; started: boolean }) {
  const [doneState, doneRun, donePending] = useActionState(appointmentAction.bind(null, appointmentId, enquiryId, "completed"), undefined);
  const [missState, missRun, missPending] = useActionState(appointmentAction.bind(null, appointmentId, enquiryId, "no_show"), undefined);
  const [cancelState, cancelRun, cancelPending] = useActionState(appointmentAction.bind(null, appointmentId, enquiryId, "cancelled"), undefined);
  const err = doneState?.error || missState?.error || cancelState?.error;
  return (
    <div className="mt-2 space-y-2">
      {err ? <p role="alert" className="text-sm text-danger">{err}</p> : null}
      <div className="flex flex-wrap gap-2">
        {started && (
          <>
            <form action={doneRun}><button disabled={donePending} className={btnQuiet}>Mark done</button></form>
            <form action={missRun}><button disabled={missPending} className={btnQuiet}>Customer did not come</button></form>
          </>
        )}
        <form action={cancelRun} className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`why-${appointmentId}`}>Reason for cancelling</label>
          <input id={`why-${appointmentId}`} name="reason" placeholder="Reason for cancelling" className="rounded-md border border-line bg-white px-3 py-2 text-sm" />
          <button disabled={cancelPending} className={btnQuiet}>Cancel viewing</button>
        </form>
      </div>
    </div>
  );
}
